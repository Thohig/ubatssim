/**
 * Glue between orders, autopilot and the simulation. One call to `step()`
 * advances the whole system by one fixed time step:
 *   drain order queue → update setpoints/manual commands → autopilot →
 *   write plant commands → sim.step() → the crew's trim assistant and safety net
 */
import type { Simulation } from '../sim/simulation';
import { DT } from '../sim/simulation';
import { pressureAt } from '../sim/environment';
import { Autopilot, type AutopilotInput } from './autopilot';
import { CREW_SYSTEMS, EXPERT_TEXT, LOCK_TEXT, MANOEUVRE_SYSTEMS, isAxis, type CrewDuties, type CrewLocks, type CrewSystem } from './crew';
import { OrderQueue } from './orderQueue';
import { acknowledgement, type Order, type OrderSource } from './orders';
import { BRIDGE_FREEBOARD, ORDERS, type Kinematics, type OrderRule } from './orderRegistry';
import { CHARGE_STOP, PlantWatch } from './plantWatch';
import { CONN, Conn } from './conn';
import { TrimAssist } from './trimAssist';
import { Radar } from './radar';
import { Ascent } from './ascent';
import { HOVER } from './hover';
import { Sonar } from './sonar';
import { World } from '../sim/world';
import { LIMITS } from './parser';
import { T } from '../i18n/mark';

const DEG = Math.PI / 180;
/** Depth targets from this depth [m] need flooded main ballast. */
const DIVE_TARGET_DEPTH = CONN.diveTargetDepth;
/**
 * Deeper than this [m] the crew blows the forward main ballast first and the
 * after tanks `STAGED_BLOW_DELAY` seconds later. Blown together, the after
 * tanks (shallower once the bow dips) emptied faster, and with the hull's
 * lift ahead of the centre the boat pitched bow down to 40–60° and came up
 * stern first. Forward first gives the bow-up angle of a real blow.
 */
export const STAGED_BLOW_DEPTH = 20;
/** Closing ships (`watchCollision`): closest approach [m] beyond half the ship's length, within [s], and margin under its keel [m]. */
const COLLISION = { cpa: 60, time: 90, clearance: 5 };
const STAGED_BLOW_DELAY = 15;
/**
 * The delay is shorter nearer the surface [s per m of depth, at least `STAGED_BLOW_DELAY_MIN`]: there
 * the air expands fast, and 15 s from 50 m in the Baltic emptied the forward tanks while the after ones
 * were still 84 % full (the bow came up 31–36°; now 11°). Shutting the forward blow when the bow was high
 * did not help: the air already in the tank expands on.
 */
const STAGED_BLOW_DELAY_PER_M = 0.075;
const STAGED_BLOW_DELAY_MIN = 3;
/**
 * A normal ascent to the surface: deeper than this [m] the boat comes up on the
 * planes with the main ballast flooded, and the crew blows it only here (a blow
 * from depth is an emergency blow, the order "ytläge").
 */
export const SURFACE_BLOW_DEPTH = 15;
/**
 * Awash: a boat that stays shallower than this [m] for `AWASH_TIME` s with way on and the planes
 * (or the depth target) for diving, the main ballast mostly flooded and its vents shut, has air left
 * in the tanks. The player handling the ballast is reminded (every `AWASH_HINT_EVERY` s).
 */
const AWASH_DEPTH = 5;
/**
 * Stopped under water with the surface as the depth target and the main ballast flooded, for this long [s], no
 * deeper than `SURFACE_BLOW_DEPTH`: the crew blows the main ballast (`watchStoppedBelow`). The crew's 4 knots
 * for the planes are not there with land ahead, and it does not hover towards the surface: stopped by "land
 * förut" after a dive near a shore, the boat sank slowly from 8 to 18 m with the target 0 m.
 */
const STOPPED_BLOW_TIME = 20;
/** …and not rising faster than this by itself [m/s] (light from hovering up: it comes up without the air). */
const STOPPED_BLOW_RISE = 0.03;
const AWASH_TIME = 60;
const AWASH_HINT_EVERY = 120;
/** Seconds without a new "Grundstötning!" line after one. */
const GROUNDING_LOG_QUIET = 20;
/** Surface hold applies above this CO depth [m] (a surfaced boat floats at ~1.8 m). */
const SURFACE_HOLD_DEPTH = CONN.surfaceHoldDepth;
const KNOT = 1852 / 3600;
/** Stopp backs full until the speed through the water is below this [m/s] (~1 knot). */
/**
 * An emergency blow is spent when the bottles hold less than this times the sea pressure at the boat
 * (the air hardly flows into the tanks any longer) and the boat rises slower than `BLOW_SPENT_RISE` [m/s]:
 * a boat the expanding air already lifts goes on up. The crew then goes up on the planes instead.
 */
const BLOW_SPENT_RATIO = 1.15;
const BLOW_SPENT_RISE = 0.3;
/**
 * …and is not lighter than this [kg]: a boat the air in the tanks already carries goes up by itself, however
 * slowly it rises just then. Turning hard at 12 knots with the bow going down, a boat 35 % blown was declared
 * spent, and the crew then drove it 32° bow down at 200 rpm while the air lifted it at 3.6 m/s.
 */
const BLOW_SPENT_LIGHT = 2000;
/** Speed [knots] the crew runs for the planes when the air does not suffice for an emergency blow. */
const BLOW_SPENT_SPEED = 8;
/** The crew starts the diesels below this state of charge (and stops them at `CHARGE_STOP`, plantWatch.ts). */
const CHARGE_START = 0.95;

export type LogKind = 'ack' | 'error' | 'info';

export interface LogEntry {
  /** Simulation time [s]. */
  t: number;
  text: string;
  kind: LogKind;
  source?: OrderSource;
  /** A collision's energy [J] (the control room shakes by it); on the first touch's line (`STRUCK`) about what the closing motion holds. */
  energy?: number;
}

/**
 * The log line at the first touch of a blow against a ship or another boat (`WorldEvent` 'struck'); its `energy` is
 * about the kinetic energy in the closing motion. "Kollision med …!" follows when the blow's energy is counted.
 */
export const STRUCK = T`Smäll mot skrovet!`;

/** Formats simulation time as [hh:mm:ss]. */
export function formatSimTime(t: number): string {
  const s = Math.floor(t);
  const hh = String(Math.floor(s / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export interface AutopilotState {
  depth: boolean;
  heading: boolean;
  speed: boolean;
}


/** Logged when a manual order takes a system over from the crew. */
const TAKEN_OVER: Partial<Record<CrewSystem, string>> = {
  ballast: T`Du sköter ballasten och bryggan nu.`,
  charging: T`Du sköter laddningen nu: starta och stoppa dieslarna själv.`,
  trim: T`Trimassistenten avlöst. Du sköter trimmet nu.`,
};

/** Logged when an ordinary order shifts the speed: [to the crew, to the player]. */
export const SPEED_DUTY: [string, string] = [
  T`Besättningen sköter farten nu: maskinen följer telegrafen.`,
  T`Du sköter farten nu: du styr propellervarvet. Telegrafen lämnar farten till besättningen.`,
];

export class Controller {
  readonly queue = new OrderQueue();
  readonly autopilot = new Autopilot();
  readonly assist: TrimAssist = new TrimAssist(this);
  /** The passive and the active sonar. */
  readonly sonar: Sonar = new Sonar(this);
  /** The radar on the radar mast. */
  readonly radar: Radar = new Radar(this);
  /** Coming up from the deep in steps: rise, level off and listen, go up (ascent.ts). */
  readonly ascent: Ascent = new Ascent(this);
  /** The officer of the watch: turns speed, course and depth into planes, rudder and shaft (conn.ts). */
  readonly conn: Conn = new Conn(this);
  /** Logs what the plant does on its own (plantWatch.ts). */
  readonly plant: PlantWatch = new PlantWatch(this);
  /** Lines logged right after the current order's acknowledgement. */
  /** @internal For the order registry (orderRegistry.ts). */
  afterAck: string[] = [];
  readonly log: LogEntry[] = [];
  private listeners: ((e: LogEntry) => void)[] = [];

  /** Setpoints in operator units: m, degrees, knots. */
  setpoints = { depth: 0, heading: 0, speed: 0 };
  ap: AutopilotState = { depth: false, heading: false, speed: false };
  /** Manual commands in operator units: degrees and rpm. */
  manual = { rudder: 0, planes: 0, rpm: 0 };
  /** @internal For the order registry (orderRegistry.ts). */
  rpsCmd = 0;
  /** The pitch smoothed over `rpsSlewStopPitchTau` [rad]: only for the choice of the shaft's rate in a stop. */
  private pitchMean = 0;

  /**
   * The submarine and the other vessels. With a world of its own (the demo, the scenarios, the tests) `step()`
   * advances all of it; in a shared world (`SharedWorld`) the world steps between every boat's `beforeStep` and `afterStep`.
   */
  readonly world: World;
  /** True when the controller made its world and steps it itself (`step()`). */
  readonly ownsWorld: boolean;
  /** The vessel the submarine has collided with, if any (stays set). */
  collidedWith: string | null = null;

  constructor(
    readonly sim: Simulation,
    world?: World,
  ) {
    this.ownsWorld = !world;
    this.world = world ?? new World(sim);
    this.world.addSub(sim);
    const tel = sim.telemetry();
    this.setpoints = { depth: Math.round(tel.depth), heading: Math.round(tel.heading / DEG) % 360, speed: 0 };
    this.manual.rpm = (sim.commands.rps * 60);
    this.rpsCmd = sim.commands.rps;
    this.bridgeManned = sim.bodyPointDepth(sim.cfg.bridge.deck) < -BRIDGE_FREEBOARD;
  }

  /** Why an order cannot be carried out now, or null. */
  private refusal(o: Order, source: OrderSource): string | null {
    const rule = ORDERS[o.kind] as OrderRule<Order>;
    if (source !== 'assist') {
      for (const [s, crew] of Object.entries(rule.effects?.(o, this) ?? {}) as [CrewSystem, boolean][]) {
        const lock = this.options.locks[s];
        if (lock !== undefined && lock !== crew) return LOCK_TEXT[s][lock ? 0 : 1];
        if (!crew && !this.options.expert && MANOEUVRE_SYSTEMS.includes(s)) return EXPERT_TEXT;
      }
    }
    return rule.refuse?.(this, o) ?? null;
  }

  onLog(fn: (e: LogEntry) => void): void {
    this.listeners.push(fn);
  }

  addLog(text: string, kind: LogKind, source?: OrderSource, energy?: number): void {
    const e: LogEntry = { t: this.sim.t, text, kind, source };
    if (energy !== undefined) e.energy = energy;
    this.log.push(e);
    if (this.log.length > 500) this.log.shift();
    for (const fn of this.listeners) fn(e);
  }

  /**
   * Who handles ballast, trim and the safety net (true = the crew), and the
   * scenario's locks. Depth, heading and speed are the `ap` flags. A new
   * Controller has the player handling everything (as tests expect); a game
   * starts with `crewTakesAll()`.
   */
  options: {
    crew: { ballast: boolean; trim: boolean; charging: boolean; safetyNet: boolean };
    locks: CrewLocks;
    /**
     * Expert mode: the player may take the manoeuvre (`MANOEUVRE_SYSTEMS`: planes, rudder, shaft, ballast,
     * trim, safety net) over by hand. Without it the crew always manoeuvres and the player gives only speed,
     * course and depth; orders that would take it over are refused. A new Controller is in expert mode (as
     * tests expect); a game follows the player's setting (`GameSession`).
     */
    expert: boolean;
  } = {
    crew: { ballast: false, trim: false, charging: false, safetyNet: false },
    locks: {},
    expert: true,
  };

  /** True if the crew handles the system now. */
  duty(s: CrewSystem): boolean {
    return isAxis(s) ? this.ap[s] : this.options.crew[s];
  }

  duties(): CrewDuties {
    return Object.fromEntries(CREW_SYSTEMS.map((s) => [s, this.duty(s)])) as CrewDuties;
  }

  /**
   * The duties once the queued orders have been carried out (for menus shown
   * while the game is paused and the queue waits).
   */
  pendingDuties(): CrewDuties {
    const d = this.duties();
    for (const { order, source } of this.queue.peek()) {
      if (source === 'assist') continue;
      const rule = ORDERS[order.kind] as OrderRule<Order>;
      Object.assign(d, rule.effects?.(order, this) ?? {});
    }
    return d;
  }

  /** Hands every system to the crew at once (respecting the locks): how every game starts. */
  crewTakesAll(): void {
    for (const s of CREW_SYSTEMS) this.setDuty(s, this.options.locks[s] ?? true);
    // Lines for an order's acknowledgement: there is none here, and they would follow the first order given.
    this.afterAck.length = 0;
  }

  /** Switches a system without a jump in the commands (an autopilot axis takes over or hands over as "autopilot på/av"). */
  /** @internal For the order registry (orderRegistry.ts). */
  setDuty(s: CrewSystem, crew: boolean): void {
    if (isAxis(s)) ORDERS.autopilot.apply(this, { kind: 'autopilot', axis: s, on: crew }, this.sim.kinematics());
    else this.options.crew[s] = crew;
  }

  /**
   * Someone is on the open bridge. The boat must not dive with the bridge
   * manned: a player handling the ballast is refused, the crew clears
   * the bridge itself. Starts manned when the bridge is above the water.
   */
  bridgeManned: boolean;

  /** Seconds the periscope head has been above the water without a break (0 when housed or under). */
  periscopeExposure = 0;

  /** The last reported bearing: where the boat was and whether anything could be seen. */
  lastBearing: {
    bearing: number;
    t: number;
    position: [number, number];
    lookout: boolean;
    /** True bearings [deg] to the other vessels at that moment, by vessel id. */
    contacts: Record<string, number>;
  } | null = null;

  /** Main ballast vents shut automatically once the tanks are full (after "dyk"). */
  /** @internal For the order registry (orderRegistry.ts). */
  shutVentsWhenFull = false;
  /** @internal Simulation time at which the after main ballast is blown (a staged blow), or null. */
  aftBlowAt: number | null = null;

  submit(order: Order, source: OrderSource): void {
    this.queue.push(order, source);
  }

  /** One time step with a world of its own: `beforeStep`, the world, `afterStep`. */
  step(): void {
    if (!this.ownsWorld) throw new Error('Controller.step: the shared world steps the boats (SharedWorld.step)');
    this.beforeStep();
    this.world.step();
    this.afterStep();
  }

  /** Before the world steps: the orders in the queue, the manoeuvre and the actuators. */
  beforeStep(): void {
    for (const queued of this.queue.drain()) {
      const { source } = queued;
      // A number that is not a number would poison the whole simulation (setDepth NaN grounded it at once).
      if (Object.values(queued.order).some((v) => typeof v === 'number' && !Number.isFinite(v))) {
        this.addLog(T`Ogiltig order: värdet är inte ett tal.`, 'error', source);
        continue;
      }
      const order = normalizeOrder(queued.order);
      const refused = this.refusal(order, source);
      if (refused) {
        this.addLog(refused, 'error', source);
        continue;
      }
      const crewSpeed = this.ap.speed;
      this.apply(order);
      this.addLog(acknowledgement(order), 'ack', source);
      for (const line of this.afterAck.splice(0)) this.addLog(line, 'info');
      // The telegraph hands the speed to the crew and the shaft orders take it: said, as it is easy to miss.
      if (source !== 'assist' && order.kind !== 'crew' && this.ap.speed !== crewSpeed) this.addLog(SPEED_DUTY[this.ap.speed ? 0 : 1], 'info');
      if (source !== 'assist') {
        this.applyEffects(order);
        this.conn.onPlayerOrder(order.kind);
      }
    }
    const sim = this.sim;
    this.ascent.update();
    this.watchBlowing();
    // On the surface with the bridge manned the low-pressure blower keeps the main ballast dry.
    sim.commands.lpBlower = this.bridgeManned;
    const tel = sim.kinematics();
    const input: AutopilotInput = {
      depth: tel.depth,
      depthRate: tel.depthRate,
      pitch: tel.pitch,
      pitchRate: tel.q,
      heading: tel.heading,
      yawRate: tel.r,
      speed: tel.u,
      sway: tel.v,
    };

    this.conn.steer(tel, input);
    this.conn.watchDepthStall(tel, this.lastGroundedAt);
    this.conn.watchSinking(tel, this.lastGroundedAt);
    this.conn.watchSeaLift();
    this.watchAwash(tel);
    this.watchAscent(tel);
    this.watchStoppedBelow(tel);
    const target = this.conn.drive(tel, input);
    // A stop from headway reverses the shaft faster than other speed changes (`rpsSlewStop`), but not with the bow
    // well up (`rpsSlewStopPitch`) close over the bottom (`rpsSlewStopKeel`), where the screw going astern drives
    // the boat down onto it. The pitch of a climb, not of a wave: smoothed over `rpsSlewStopPitchTau`.
    const tuning = this.autopilot.tuning;
    this.pitchMean += (tel.pitch - this.pitchMean) * (DT / tuning.rpsSlewStopPitchTau);
    const stopping = this.conn.crashStopping && tel.u > 0 && target < this.rpsCmd;
    const reversing = stopping && !(this.pitchMean > tuning.rpsSlewStopPitch && sim.leastUnderKeel() < tuning.rpsSlewStopKeel);
    const slew = (reversing ? tuning.rpsSlewStop : tuning.rpsSlew) * DT;
    this.rpsCmd += Math.max(-slew, Math.min(slew, target - this.rpsCmd));
    sim.commands.rps = this.rpsCmd;

    // The crew charges whenever the diesels can get air and the battery needs it (with hysteresis).
    if (this.options.crew.charging) {
      const soc = sim.systems.electrics.soc;
      if (soc < CHARGE_START) sim.commands.diesel = true;
      else if (soc >= CHARGE_STOP) sim.commands.diesel = false;
    }

    if (this.aftBlowAt !== null && sim.t >= this.aftBlowAt) {
      this.aftBlowAt = null;
      sim.setBlow(true, this.mainBallastIds(false));
      this.addLog(T`Huvudballasten akter blåses.`, 'info');
    }
  }

  /** After the world has stepped: the plant, the world's events, the sonar, the radar and the safety net. */
  afterStep(): void {
    const sim = this.sim;
    this.plant.update();
    this.watchWorld();
    this.sonar.update();
    this.radar.update(DT);

    if (this.shutVentsWhenFull) {
      // Air can stay trapped at the top of a tank at the surface; it vents once the boat is under way down.
      const fills = sim.tankDefs.flatMap((d, i) => (d.kind === 'mainBallast' ? [sim.tanks[i]!.water / d.volume] : []));
      const least = Math.min(...fills);
      if (least > 0.999 || (least > 0.98 && sim.y[2]! > 15)) {
        sim.setVents(false);
        this.shutVentsWhenFull = false;
        this.addLog(T`Huvudballasten är full. Ventilerna stängda.`, 'info');
      }
    }
    if (this.bridgeManned && sim.bodyPointDepth(sim.cfg.bridge.deck) > sim.cfg.bridge.coaming) {
      this.bridgeManned = false;
      this.addLog(T`Vatten över bryggan! Bryggan är utrymd.`, 'error');
    }
    const headUp = sim.actuators.periscope > 0.99 && sim.bodyPointDepth(sim.periscopeHead()) < 0;
    this.periscopeExposure = headUp ? this.periscopeExposure + DT : 0;
    if (this.options.crew.trim || this.options.crew.safetyNet) this.assist.step();

    const grounded = sim.groundContacts > 0;
    const seawayHeld = this.conn.seawayHeld;
    if (grounded) this.lastGroundedAt = sim.t;
    // A boat scraping along the bottom touches again and again: one line, then quiet for a while.
    if (grounded && !this.grounded && sim.t - this.lastGroundingLog >= GROUNDING_LOG_QUIET) {
      this.lastGroundingLog = sim.t;
      this.addLog(T`Grundstötning! Fart ${(Math.abs(sim.y[7]!) / KNOT).toFixed(1).replace('.', ',')} knop.`, 'error');
      // The crew stops the engine instead of driving on into the land.
      // Whatever drives the shaft: an ordered speed ahead or astern, or the crew's own over an ordered Stopp
      // (a boost for the planes, the ascent's rise), which dragged the boat 900 m along the bottom at 6 knots.
      // … or the 4 knots it keeps in a seaway (`Conn.seawayHeld`, which ends with `lastGroundedAt`).
      if (this.ap.speed && (this.setpoints.speed !== 0 || this.conn.depthBoost || this.ascent.active || seawayHeld)) {
        this.conn.onGrounding();
        this.addLog(T`Stopp i maskin efter grundstötningen.`, 'info');
        this.submit({ kind: 'setSpeed', knots: 0 }, 'assist');
      }
    }
    this.grounded = grounded;
  }

  private grounded = false;
  private lastGroundingLog = -Infinity;
  /** @internal When the boat last touched the ground [s]. */
  lastGroundedAt = -Infinity;

  /** The speed target when the boat caught a trawl, to go back to once free (the crew backing out). */
  private speedBeforeSnag: number | null = null;

  /** Vessels warned of as closing (`watchCollision`), until they are clear again. */
  private closingWarned = new Set<string>();
  private collisionCheckAt = 0;

  /**
   * A ship on a course to pass within `COLLISION.cpa` m in the next `COLLISION.time` s while the sail reaches
   * above its keel: the officer of the watch says so, with the depth that clears it (Fartyget: the ship ran
   * the boat down at 13 m without a word). Once a second; again only after it has drawn clear.
   */
  private watchCollision(): void {
    const sim = this.sim;
    if (sim.t < this.collisionCheckAt) return;
    this.collisionCheckAt = sim.t + 1;
    const k = sim.kinematics();
    const vn = k.u * Math.cos(k.heading);
    const ve = k.u * Math.sin(k.heading);
    const sailTop = sim.y[2]! + sim.cfg.hull.sail.position[2] - sim.cfg.hull.sail.height / 2;
    for (const v of this.world.vessels) {
      if (v.state.sinking) continue;
      const id = v.def.id;
      const dn = v.state.north - sim.y[0]!;
      const de = v.state.east - sim.y[1]!;
      const rn = v.state.speed * Math.cos(v.state.heading) - vn;
      const re = v.state.speed * Math.sin(v.state.heading) - ve;
      const rv2 = rn * rn + re * re;
      const tc = rv2 > 1e-6 ? Math.max(0, -(dn * rn + de * re) / rv2) : 0;
      const cpa = Math.hypot(dn + rn * tc, de + re * tc);
      const close = cpa < COLLISION.cpa + v.def.length / 2 && tc < COLLISION.time && sailTop < v.def.draft + COLLISION.clearance;
      if (close && !this.closingWarned.has(id)) {
        this.closingWarned.add(id);
        const range = Math.round(Math.hypot(dn, de) / 10) * 10;
        const bearing = String(Math.round(((Math.atan2(de, dn) / DEG) % 360 + 360) % 360)).padStart(3, '0');
        const clear = Math.ceil(v.def.draft + COLLISION.clearance - (sim.cfg.hull.sail.position[2] - sim.cfg.hull.sail.height / 2));
        // A ship lying still (the depot ship) does not come near: we do.
        this.addLog(
          v.state.speed < 0.3
            ? T`Varning: vi går nära ${v.def.name}, som ligger still, ${range} m i ${bearing}°. Gå djupare än ${clear} m eller gir undan.`
            : T`Varning: ${v.def.name} kommer nära, ${range} m i ${bearing}°. Gå djupare än ${clear} m eller gir undan.`,
          'error',
        );
      } else if (!close && this.closingWarned.has(id) && (tc <= 0 || cpa > 2 * COLLISION.cpa + v.def.length)) {
        this.closingWarned.delete(id);
      }
    }
  }

  /** Ships sinking, the trawls and closing ships, for the log. */
  private watchWorld(): void {
    this.watchCollision();
    for (const e of this.world.drainEvents(this.sim)) {
      if (e.kind === 'sunk') this.addLog(T`${`${e.vessel[0]!.toUpperCase()}${e.vessel.slice(1)}`} har sjunkit.`, 'info');
      else if (e.kind === 'snagged') {
        this.addLog(T`Vi har fastnat i trålen efter ${e.vessel}! Back i 12 s för att komma loss.`, 'error');        // The crew backs out of it when it handles the speed.
        if (this.ap.speed) {
          this.speedBeforeSnag = this.setpoints.speed;
          this.addLog(T`Maskin back för att komma loss.`, 'info');
          this.submit({ kind: 'setSpeed', knots: -3 }, 'assist');
        }
      } else if (e.kind === 'struck') {
        // The first touch of a blow, told in the same step (the sound and a first shake follow the line); the line
        // with the blow's energy comes when it is counted. Not an alarm of its own: it is not read out.
        this.addLog(STRUCK, 'info', undefined, e.energy);
      } else if (e.kind === 'collision') {
        // One line per blow, and what it did.
        this.collidedWith ??= e.vessel;
        this.addLog(T`Kollision med ${e.vessel}!`, 'error', undefined, e.energy);
        if (e.hole === 0) this.addLog(T`Skrovet höll. Ingen läcka.`, 'info');
        const v = this.world.vessels.find((x) => x.def.id === e.vesselId);
        const name = `${e.vessel[0]!.toUpperCase()}${e.vessel.slice(1)}`;
        if (e.sinks) this.addLog(T`${name} tar in vatten och sjunker.`, 'info');
        else if (v?.stop) this.addLog(T`${name} backar och stannar.`, 'info');
      } else if (e.kind === 'subCollision') {
        this.collidedWith ??= e.name;
        this.addLog(T`Kollision med ${e.name}!`, 'error', undefined, e.energy);
        if (e.hole === 0) this.addLog(T`Skrovet höll. Ingen läcka.`, 'info');
      } else if (e.kind === 'freed') {
        this.addLog(T`Trålen har släppt. Vi är loss.`, 'info');
        if (this.speedBeforeSnag !== null && this.ap.speed && this.setpoints.speed === -3) this.submit({ kind: 'setSpeed', knots: Math.max(0, this.speedBeforeSnag) }, 'assist');
        this.speedBeforeSnag = null;
      }
    }
  }

  /** Applies an order (already checked by `refusal`). */
  private apply(o: Order): void {
    const rule = ORDERS[o.kind] as OrderRule<Order>;
    rule.apply(this, o, this.sim.kinematics());
  }

  /** Switches ballast, trim and safety net as a player's order implies (the axes switch in `apply`). */
  private applyEffects(o: Order): void {
    if (o.kind === 'crew') return;
    const rule = ORDERS[o.kind] as OrderRule<Order>;
    for (const [s, crew] of Object.entries(rule.effects?.(o, this) ?? {}) as [CrewSystem, boolean][]) {
      if (isAxis(s) || this.options.crew[s] === crew) continue;
      this.options.crew[s] = crew;
      const text = TAKEN_OVER[s];
      if (!crew && text) this.addLog(text, 'info');
    }
  }

  /** Flooding with the bridge manned: the crew clears the bridge; a player handling the ballast is refused. */
  /** @internal For the order registry (orderRegistry.ts). */
  refuseDiveWithBridgeManned(): string | null {
    if (!this.bridgeManned) return null;
    if (this.options.crew.ballast) {
      this.bridgeManned = false;
      this.addLog(T`Klart bryggan. Bryggan är utrymd inför dykningen.`, 'info');
      return null;
    }
    return T`Bryggan är bemannad. Tryck Klart bryggan i panelen Ballast (eller skriv "klart bryggan") innan ubåten dyker.`;
  }

  /** True while the crew changes or holds the depth without speed, with the compensating tank (hover.ts). */

  /** An emergency blow ends on the surface. */
  private watchBlowing(): void {
    const sim = this.sim;
    const depth = sim.y[2]!;
    if (this.blowCommitted && depth < SURFACE_HOLD_DEPTH) this.blowCommitted = false;
    if (
      this.blowCommitted &&
      sim.air.bottlePV / sim.cfg.air.bottleVolume < BLOW_SPENT_RATIO * pressureAt(depth, sim.water) &&
      sim.kinematics().depthRate > -BLOW_SPENT_RISE &&
      sim.telemetry().netBuoyancy < BLOW_SPENT_LIGHT * 9.81
    ) {
      this.blowSpent(depth);
    }
  }

  /**
   * The air does not suffice to blow at this depth (an earlier blow emptied the bottles): the emergency
   * blow is called off, so that depth orders work again, and the crew goes up on the planes with way on
   * (the ascent, which blows at 15 m with the air that is left). Without the depth on the crew, the
   * player is told.
   */
  private blowSpent(depth: number): void {
    const sim = this.sim;
    this.blowCommitted = false;
    this.aftBlowAt = null;
    sim.setBlow(false);
    const bar = Math.round(sim.air.bottlePV / sim.cfg.air.bottleVolume / 1e5);
    const head = T`Tryckluften räcker inte för att blåsa på ${Math.round(depth)} m (${bar} bar).`;
    if (!this.ap.depth) {
      this.addLog(T`${head} Gå upp på djuprodren med fart.`, 'error');
      return;
    }
    this.addLog(T`${head} Besättningen går upp på djuprodren.`, 'error', 'assist');
    if (this.ap.speed && this.setpoints.speed < BLOW_SPENT_SPEED) this.submit({ kind: 'setSpeed', knots: BLOW_SPENT_SPEED }, 'assist');
    this.submit({ kind: 'setDepth', depth: 0 }, 'assist');
  }

  /** The speed the crew runs for a while instead of the ordered one, and why (conn.ts), or null. */
  crewSpeed(): { knots: number; reason: string } | null {
    return this.conn.crewSpeed();
  }

  /** The depth the depth autopilot steers for now [m] (conn.ts). */
  get depthGoal(): number {
    return this.conn.depthGoal;
  }

  get hovering(): boolean {
    return this.conn.hovering;
  }

  /** True while the depth autopilot holds the boat on the surface (conn.ts; "→ yta" on the instruments). */
  get surfaceHold(): boolean {
    return this.conn.surfaceHold;
  }

  /** The engine runs at least 4 knots for the planes (conn.ts). */
  get depthBoost(): boolean {
    return this.conn.depthBoost;
  }

  /** True while a normal ascent to the surface waits to blow the main ballast at 15 m. */
  get blowingOnRise(): boolean {
    return this.blowOnRise;
  }

  /** Main ballast (mostly) empty, with vents and blows shut: the boat floats on the surface. */
  /** @internal For conn.ts. */
  mainBallastEmpty(): boolean {
    const sim = this.sim;
    return sim.tankDefs.every((d, i) => {
      const s = sim.tanks[i]!;
      return d.kind !== 'mainBallast' || (s.water / d.volume <= 0.5 && !s.ventOpen && !s.blowOpen);
    });
  }

  /** @internal Air in the main ballast that stays there: blowing, or not full with the vents shut (not a dive). */
  mainBallastHoldsAir(): boolean {
    const sim = this.sim;
    const main = sim.tankDefs.map((d, i) => ({ d, s: sim.tanks[i]! })).filter((x) => x.d.kind === 'mainBallast');
    return main.some((x) => x.s.blowOpen) || (main.some((x) => x.s.water / x.d.volume <= 0.98) && main.every((x) => !x.s.ventOpen));
  }

  /** @internal Main ballast flooded (over 98 %), not blowing: the boat dives on its planes and compensation. */
  mainBallastFull(): boolean {
    const sim = this.sim;
    return sim.tankDefs.every((d, i) => d.kind !== 'mainBallast' || (sim.tanks[i]!.water / d.volume > 0.98 && !sim.tanks[i]!.blowOpen));
  }

  /** Sim time of the last "the main ballast is empty" reminder (player handling the ballast). */
  private lastBallastHint = -Infinity;
  /** A shallow target was set below `SURFACE_BLOW_DEPTH`: blow (or remind) once the boat is up there. */
  private blowOnRise = false;

  /** The normal ascent: once the boat has come up to `SURFACE_BLOW_DEPTH` on the planes, the main ballast is blown. */
  private watchAscent(k: Kinematics): void {
    if (this.blowOnRise) {
      if (!this.ap.depth || this.setpoints.depth >= DIVE_TARGET_DEPTH) this.blowOnRise = false;
      else if (k.depth <= SURFACE_BLOW_DEPTH) this.checkBallastForSurface();
    }
  }
  /** Seconds the boat has lain stopped under water although it should be on the surface (see `STOPPED_BLOW_TIME`). */
  private stoppedBelow = 0;

  /** See `STOPPED_BLOW_TIME`. */
  private watchStoppedBelow(k: Kinematics): void {
    const sim = this.sim;
    const flooded = sim.tankDefs.every((d, i) => {
      const s = sim.tanks[i]!;
      return d.kind !== 'mainBallast' || (s.water / d.volume > 0.5 && !s.blowOpen && !s.ventOpen);
    });
    const waiting =
      this.ap.depth && this.ap.speed && this.setpoints.depth < DIVE_TARGET_DEPTH && flooded && !this.blowCommitted && !this.ascent.active &&
      k.depth <= SURFACE_BLOW_DEPTH && k.depthRate > -STOPPED_BLOW_RISE && Math.abs(k.u) < HOVER.startSpeed && this.conn.runSpeed() === 0;
    this.stoppedBelow = waiting ? this.stoppedBelow + DT : 0;
    if (this.stoppedBelow < STOPPED_BLOW_TIME) return;
    this.stoppedBelow = 0;
    if (this.options.crew.ballast) {
      this.blowOnRise = false;
      this.blowMainBallast();
      this.addLog(T`Ingen fart att stiga på: huvudballasten blåses för ytläge.`, 'info');
    } else if (sim.t - this.lastBallastHint > AWASH_HINT_EVERY) {
      this.lastBallastHint = sim.t;
      this.addLog(T`Huvudballasten är full, så ubåten kommer inte upp i ytläge. Tryck Blås i panelen Ballast.`, 'error');
    }
  }

  /** Seconds the boat has hung awash although it should dive (see `AWASH_DEPTH`). */
  private awash = 0;
  private lastAwashHint = -Infinity;

  /** Reminds a player handling the ballast that air left in the main ballast keeps the boat awash. */
  private watchAwash(k: Kinematics): void {
    const sim = this.sim;
    const wantsDown = this.ap.depth ? this.setpoints.depth >= DIVE_TARGET_DEPTH : this.manual.planes > 0;
    const trapped = sim.tankDefs.every((d, i) => {
      const s = sim.tanks[i]!;
      return d.kind !== 'mainBallast' || (s.water / d.volume > 0.8 && !s.ventOpen && !s.blowOpen);
    });
    const stuck = !this.options.crew.ballast && wantsDown && trapped && k.depth < AWASH_DEPTH && k.u > 1 && Math.abs(k.depthRate) < 0.05;
    this.awash = stuck ? this.awash + DT : 0;
    if (this.awash >= AWASH_TIME && sim.t - this.lastAwashHint >= AWASH_HINT_EVERY) {
      this.lastAwashHint = sim.t;
      this.addLog(T`Ubåten ligger kvar i ytan: luft i huvudballasten. Tryck Fyll igen i panelen Ballast och stäng vid 100 %, eller mer djuproder.`, 'error');
    }
  }

  /**
   * A depth target below the surface while the main ballast is empty cannot
   * be reached: the boat has ~200 t of reserve buoyancy and the planes give
   * a few tonnes. The crew starts the dive (as "dyk" does); a player handling
   * the ballast is reminded.
   */
  /** @internal For the order registry (orderRegistry.ts). */
  checkBallastForDepth(): void {
    const sim = this.sim;
    if (this.setpoints.depth < DIVE_TARGET_DEPTH) {
      this.checkBallastForSurface();
      return;
    }
    if (!this.mainBallastEmpty()) {
      this.ventForDepth();
      return;
    }
    if (this.options.crew.ballast) {
      if (this.bridgeManned) {
        this.bridgeManned = false;
        this.addLog(T`Klart bryggan. Bryggan är utrymd inför dykningen.`, 'info');
      }
      sim.setVents(true);
      this.shutVentsWhenFull = true;
      this.aftBlowAt = null;
      this.addLog(T`Huvudballasten fylls för dykning.`, 'info');
      this.conn.onDive();
    } else if (sim.t - this.lastBallastHint > 10) {
      this.lastBallastHint = sim.t;
      this.addLog(T`Huvudballasten är tom, så ubåten kan inte dyka. Tryck Dyk, eller Klart bryggan och Fyll i panelen Ballast.`, 'error');
    }
  }

  /**
   * A target under water while there is air in the main ballast from a
   * shallow blow (Yta at 15 m, ytläge): the crew stops the blow and opens the
   * vents, as for a dive. After an emergency blow from the deep the order is
   * refused instead (`refuseUnderBlow`): that goes to the surface.
   */
  private ventForDepth(): void {
    const sim = this.sim;
    const air = sim.tankDefs.some((d, i) => {
      const s = sim.tanks[i]!;
      return d.kind === 'mainBallast' && (s.blowOpen || (s.water / d.volume < 0.98 && !s.ventOpen));
    });
    // An emergency blow goes on to the surface (depth orders are refused under it).
    if (!air || this.blowCommitted) return;
    if (this.options.crew.ballast) {
      // Only the crew's own blow is stopped: the player's staged Blås (aft after the forward) is the player's.
      this.blowOnRise = false;
      this.aftBlowAt = null;
      sim.setBlow(false);
      sim.setVents(true);
      this.shutVentsWhenFull = true;
      // The depth loops' integrals belong to the rise towards the surface, not to the new depth: with the free
      // surface the pitch integral kept the boat near the surface for minutes. As in the Swift port (milestone 9).
      this.resetDepthLoops();
      this.afterAck.push(T`Blåsningen stoppas. Huvudballasten ventileras och fylls igen.`);
    } else if (sim.t - this.lastBallastHint > 10) {
      this.lastBallastHint = sim.t;
      this.addLog(T`Luft i huvudballasten: stoppa blåsningen och ventilera i panelen Ballast, annars stiger ubåten.`, 'error');
    }
  }

  /**
   * An emergency blow (from deeper than `STAGED_BLOW_DEPTH`) is carried
   * through to the surface: the reason for it is usually still there, and a
   * boat rising fast with expanding air cannot be caught with the vents.
   */
  blowCommitted = false;

  /** @internal For the order registry: a dive or depth order refused while an emergency blow goes to the surface. */
  refuseUnderBlow(depth: number): string | null {
    return this.blowCommitted && depth >= DIVE_TARGET_DEPTH ? T`Nödblåsning pågår, ubåten går till ytan. Dyk igen därifrån.` : null;
  }

  /**
   * The mirror image: a target near the surface with flooded main ballast.
   * The boat is then neutral and the planes can only bring it up awash.
   * The crew blows the tanks (as "ytläge" does); a player handling the
   * ballast is reminded. From deeper than `SURFACE_BLOW_DEPTH` the boat first
   * comes up on the planes (`watchAscent`).
   */
  private checkBallastForSurface(): void {
    const sim = this.sim;
    const flooded = sim.tankDefs.some((d, i) => {
      const s = sim.tanks[i]!;
      return d.kind === 'mainBallast' && s.water / d.volume > 0.5 && !s.blowOpen;
    });
    if (!flooded || sim.tanks.some((t) => t.blowOpen)) {
      this.blowOnRise = false;
      return;
    }
    if (sim.kinematics().depth > SURFACE_BLOW_DEPTH) {
      if (!this.blowOnRise && this.options.crew.ballast) {
        this.afterAck.push(T`Stigning till ytan på djuprodren. Huvudballasten blåses på ${SURFACE_BLOW_DEPTH} m.`);
      }
      this.blowOnRise = true;
      return;
    }
    this.blowOnRise = false;
    if (this.options.crew.ballast) {
      this.addLog(this.blowMainBallast() ? T`Huvudballasten blåses för ytläge, för först.` : T`Huvudballasten blåses för ytläge.`, 'info');
    } else if (sim.t - this.lastBallastHint > 10) {
      this.lastBallastHint = sim.t;
      this.addLog(T`Huvudballasten är full, så ubåten kommer inte upp i ytläge. Tryck Blås i panelen Ballast.`, 'error');
    }
  }

  /** Ids of the forward (or after) main ballast tanks. */
  private mainBallastIds(forward: boolean): string[] {
    return this.sim.tankDefs.filter((d) => d.kind === 'mainBallast' && d.position[0] > 0 === forward).map((d) => d.id);
  }

  /**
   * @internal Blows the main ballast as a crew does: near the surface all
   * tanks at once, from depth the forward tanks first and the after tanks
   * `STAGED_BLOW_DELAY` s later (see `STAGED_BLOW_DEPTH`). Returns true for a
   * staged blow.
   */
  /** Seconds between the forward and the after blow from this depth [m]. */
  stagedBlowDelay(depth: number): number {
    return Math.max(STAGED_BLOW_DELAY_MIN, Math.min(STAGED_BLOW_DELAY, STAGED_BLOW_DELAY_PER_M * depth));
  }

  blowMainBallast(): boolean {
    const sim = this.sim;
    this.shutVentsWhenFull = false;
    if (sim.kinematics().depth > STAGED_BLOW_DEPTH) {
      sim.setBlow(true, this.mainBallastIds(true));
      this.aftBlowAt = sim.t + this.stagedBlowDelay(sim.y[2]!);
      this.blowCommitted = true;
      this.ascent.cancel();
      return true;
    }
    sim.setBlow(true);
    this.aftBlowAt = null;
    return false;
  }

  /** @internal For the order registry (orderRegistry.ts). */
  resetDepthLoops(): void {
    this.autopilot.depthPid.reset();
    this.autopilot.pitchPid.reset();
  }
}

/**
 * Courses and bearings to 0–359°, and depth, speed and shaft speed to the parser's limits, before the acknowledgement:
 * "Kurs -10, ja", "Kurs 360, ja" and "Djup -5, ja" were taken as given.
 */
export function normalizeOrder(o: Order): Order {
  if (o.kind === 'setHeading') return { ...o, heading: ((o.heading % 360) + 360) % 360 };
  if (o.kind === 'setDepth') return { ...o, depth: Math.max(0, Math.min(LIMITS.maxDepth, o.depth)) };
  // The server takes any finite number: "Fart 500000 knop, ja" was acknowledged and shown.
  if (o.kind === 'setSpeed') return { ...o, knots: Math.max(LIMITS.minSpeed, Math.min(LIMITS.maxSpeed, o.knots)) };
  if (o.kind === 'setRpm') return { ...o, rpm: Math.max(-LIMITS.maxRpmAstern, Math.min(LIMITS.maxRpm, o.rpm)) };
  if (o.kind === 'reportBearing') return { ...o, bearing: ((o.bearing % 360) + 360) % 360 };
  return o;
}
