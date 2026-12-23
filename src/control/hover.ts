/**
 * Hovering: the crew changes and holds the depth without speed, with the
 * compensating tank alone. At (almost) no speed the planes do nothing; a
 * boat a few hundred kilograms heavy sinks slowly (500 kg ≈ 0,13 m/s, the
 * cross-flow drag of the hull is large) and one as light rises.
 *
 * Two loops, evaluated once a second by the trim assistant (trimAssist.ts):
 *  - outer: the depth error gives a wanted vertical speed, at most
 *    `maxRate` and smaller over the last metres;
 *  - inner: the wanted speed gives the wanted heaviness (drag ∝ w·|w|, plus a
 *    correction for the speed error, plus its integral), and the difference
 *    from the present net buoyancy is pumped in or out. The integral is the
 *    force the net buoyancy does not show: in a rough sea the waves lift a
 *    boat near the surface (~65 kg at 13 m, Hs 3 m), and without it the boat
 *    hung 1,5 m above the target, as heavy as the speed term asked for.
 * The pump moves only 6 l/s, so the boat must be made neutral well before
 * the target: the outer loop asks for less speed in time and the inner loop
 * pumps out while the boat still sinks. The water's layers (denser below
 * a thermocline) and the hull's compression (heavier deeper) change the
 * buoyancy on the way; both loops work on the measured net buoyancy and
 * vertical speed, so they need no model of them.
 *
 * Orders are ordinary `compensate` orders from 'assist' (acknowledged in
 * the log), few and large: a new one only when the wanted amount differs
 * from the one under way. Deterministic: simulation time and telemetry only.
 */
import { ENVIRONMENT } from '../sim/config/environment';
import type { Controller } from './controller';
import { T } from '../i18n/mark';

const KNOT = 1852 / 3600;
/** The crew's speed for the planes [knots] (`CONN.planesSpeed`; conn.ts imports this file). */
const CONN_PLANES_SPEED = 4;

export const HOVER = {
  /** The crew hovers when the speed order is at most this [knots]… */
  maxOrderedSpeed: 1,
  /** …and the speed through the water is below this [m/s] (stops above `endSpeed`). */
  startSpeed: 0.8,
  endSpeed: 1.0,
  /** Only fully submerged, below this depth [m], with the target below it too. */
  minDepth: 8,
  /** …but once it hovers it goes on up to this depth [m], or a boat that overshot 8 m was left to float up. */
  endDepth: 5,
  /** Wanted vertical speed: depth error / `rateTime` [s], at most `maxRate` [m/s]. */
  // 100 s and 700 kg overshot a short change by 7 m (13 → 30 m): the pump could not take the heaviness
  // back before the target. Measured over 13 → 20, 30, 60 m and 50 → 60 m (the halocline): within 1 m.
  rateTime: 120,
  maxRate: 0.12,
  /** Heaviness [kg] for a steady vertical speed w [m/s]: `drag`·w·|w| (measured: 500 kg ≈ 0,13 m/s, 700 kg ≈ 0,17 m/s). */
  drag: 3.3e4,
  /** Extra heaviness [kg] per m/s of vertical speed short of the wanted one. */
  rateGain: 6000,
  /** …and its integral [kg per m/s, per s]: 0,015 m/s short adds 100 kg in a minute… */
  rateIntegral: 110,
  /**
   * …within this of the target [m], and while the boat hangs (the vertical speed, averaged over
   * `steadyTau` [s] against the heave, below `steadyRate` [m/s]): on the way the pump is the limit,
   * and an integral that ran then overshot the target by 2–13 m.
   */
  integralZone: 3,
  steadyTau: 20,
  steadyRate: 0.02,
  /** Farther off than `integralZone` the integral decays with this time constant [s]. */
  biasDecay: 60,
  /** Most heaviness or lightness the crew pumps for [kg]. */
  maxHeavy: 500,
  /**
   * …and lightness [kg], and the rate up [m/s]: going up the boat is stopped by pumping in, which the sea
   * pressure helps, so it may rise faster than it sinks. 200 → 100 m stopped took ~17 minutes at 0,12 m/s;
   * the same rates down overshot 60 m by 15 m.
   */
  maxLight: 1000,
  /**
   * …but no lighter than this [kg] towards a target shallower than `nearSurface` [m]: stopped at 78 m on the way
   * to 13 m the boat came up too light for the pump to stop, past 13 m to 5 m.
   */
  maxLightShallow: 500,
  nearSurface: 20,
  maxRateUp: 0.2,
  rateTimeUp: 150,
  /** A new order only when the wanted amount differs by more than this [l] from the one under way… */
  orderDeadband: 90,
  /** …and at least this long [s] after the last one. */
  orderInterval: 15,
  /** "Neutral på X m" once the depth has been within `reached` [m] for `settle` [s]. */
  reached: 0.5,
  settle: 30,
  /** A new target is said when it differs this much [m] from the last one said, or that long ago [s]. */
  sayChange: 5,
  sayEvery: 60,
  /**
   * The crew does not hover where the waves' suction (`Simulation.seaSuction`) is larger than this [kg]: it
   * swings as much within a minute or so, faster than the compensating pump keeps up (6 l/s), and the boat
   * wandered ±3 m and broke the surface at periscope depth in a rough sea. There the crew keeps way on instead
   * (`CONN.seawaySpeed`). 1 t (the Swift port, milestone 9) allowed hovering at periscope depth in a moderate
   * sea (0,3 t): on most courses the boat came up with the sail out, on others it sank to 24 m. APPROX.
   */
  maxSuction: 200,
  /** Below this motor power [W] the boat cannot be driven (an empty battery): the crew hovers whatever the speed order. */
  noDrivePower: 1000,
} as const;

export class Hover {
  /** True while the crew hovers (the depth autopilot then holds the planes at zero). */
  active = false;
  private lastOrder = -Infinity;
  /** Heaviness [kg] for a vertical force the net buoyancy does not show (the integral of the speed error). */
  private bias = 0;
  /** Vertical speed averaged over `steadyTau` [m/s]. */
  private wMean = 0;
  private settledFor = 0;
  /** The depth target the crew last said it hovers for, and whether it has said it is there. */
  private target: number | null = null;
  private arrived = false;
  /** The target last said in the log, and when. */
  private said: number | null = null;
  private saidAt = -Infinity;

  constructor(private readonly ctrl: Controller) {}

  /**
   * Whether the crew should hover now: it handles depth and trim, the boat is
   * submerged and has no speed, and either the crew holds the speed at (almost)
   * nothing, or the player handles the speed and has stopped, or there is no
   * power to drive the boat. A crew handling the speed comes up to the
   * surface with speed instead (controller.ts); a stopped player's boat hovers
   * up to `minDepth` and the crew says how to go on.
   */
  wanted(): boolean {
    const c = this.ctrl;
    if (!c.options.crew.trim || !c.ap.depth || c.surfaceHold || c.ascent.active) return false;
    if (c.conn.seawayHeld) return false;
    const noDrive = c.sim.systems.electrics.powerLimit < HOVER.noDrivePower;
    if (c.ap.speed && !noDrive) {
      if (c.setpoints.speed > HOVER.maxOrderedSpeed || c.setpoints.speed < 0) return false;
      // …but with a target shallower than it hovers to and land ahead there is no speed for the planes (conn.ts):
      // it hovers up to `minDepth`, where with the surface as the target the main ballast is blown (controller.ts,
      // `watchStoppedBelow`).
      if (c.setpoints.depth < HOVER.minDepth && !this.shallowWithoutWay()) return false;
    }
    const t = c.sim.telemetry();
    if (t.grounded || t.submergedFraction < 0.999 || t.depth < (this.active ? HOVER.endDepth : HOVER.minDepth)) return false;
    if (!t.tanks.every((x) => x.kind !== 'mainBallast' || (x.fill > 0.98 && !x.blowOpen))) return false;
    return Math.abs(t.u) < (this.active ? HOVER.endSpeed : HOVER.startSpeed);
  }

  /**
   * The target is shallower than the crew hovers to, but land ahead keeps it from running the engine up for the
   * planes. The surface, and a target the safety net has limited to between that and `minDepth`: stopped for land
   * with the depth limited to 7 m, the boat was left to sink, 20 m in five minutes and on to the bottom.
   */
  private shallowWithoutWay(): boolean {
    const c = this.ctrl;
    return c.setpoints.depth < HOVER.minDepth && c.options.crew.safetyNet && c.sim.y[2]! > HOVER.minDepth && c.assist.landAheadAt(CONN_PLANES_SPEED);
  }

  /**
   * The crew is stopping to hover: it would hover once the way is off (`wanted` but for the speed through
   * the water). Cheap, for every step (conn.ts): no telemetry.
   */
  coming(): boolean {
    const c = this.ctrl;
    if (this.active || !c.options.crew.trim || !c.ap.depth || c.surfaceHold || c.ascent.active || c.depthBoost || c.conn.seawayHeld) return false;
    const stopped = c.ap.speed
      ? c.setpoints.speed >= 0 && c.setpoints.speed <= HOVER.maxOrderedSpeed && c.setpoints.depth >= HOVER.minDepth
      : Math.abs(c.manual.rpm) < 1;
    if (!stopped) return false;
    const sim = c.sim;
    if (sim.y[2]! < HOVER.minDepth) return false;
    return sim.tankDefs.every((d, i) => d.kind !== 'mainBallast' || (sim.tanks[i]!.water / d.volume > 0.98 && !sim.tanks[i]!.blowOpen));
  }

  /**
   * The vertical speed wanted [m/s, positive down] for a depth error `err` [m] at `depth` [m]: the error
   * over `rateTime`, at most `maxRate`. Going down the boat is stopped by pumping out, against the sea
   * pressure: slower deep, so it slows down earlier there (the pump's factor). Going up it is stopped by
   * pumping in, which the sea pressure helps: the same factor there halved the rate from 200 m for nothing
   * (200 → 100 m stopped took ~15 minutes).
   */
  private wantedRate(err: number, depth: number): number {
    const P = this.ctrl.sim.cfg.pumps;
    const factor = err > 0 ? Math.max(P.compOutMin, 1 - Math.max(0, depth) / P.compDepthScale) : 1;
    return Math.max(-HOVER.maxRateUp, Math.min(HOVER.maxRate, (err * factor) / (err > 0 ? HOVER.rateTime : HOVER.rateTimeUp)));
  }

  /** Call once a second while the crew handles the trim; returns whether it hovers (and so compensates itself). */
  update(dt: number): boolean {
    const c = this.ctrl;
    const sim = c.sim;
    const want = this.wanted();
    if (want !== this.active) {
      this.active = want;
      this.settledFor = 0;
      this.lastOrder = -Infinity;
      this.target = null;
      // `said` stays: hovering that stops and starts again (the way coming and going) said the same target each time.
      this.bias = 0;
      this.wMean = 0;
    }
    if (!this.active) return false;

    const t = sim.telemetry();
    const k = sim.kinematics();
    // Hovering goes no higher than `minDepth`: the rest of the way needs speed or the main ballast.
    const goal = Math.max(c.setpoints.depth, HOVER.minDepth);
    const err = goal - k.depth; // positive: go down
    // A new target: said once, unless the boat is already there (stopped where it was).
    if (goal !== this.target) {
      this.target = goal;
      this.arrived = Math.abs(err) <= 1;
      // A target the safety net moves a metre at a time (drifting towards a shore) is said once, not each metre.
      const news = this.said === null || Math.abs(goal - this.said) >= HOVER.sayChange || sim.t - this.saidAt >= HOVER.sayEvery;
      if (!this.arrived && news) {
        this.said = goal;
        this.saidAt = sim.t;
        c.addLog(T`Ingen fart: besättningen svävar mot ${this.target} m med kompenseringen.`, 'info', 'assist');
        if (!c.ap.speed && err < -20) c.addLog(T`Ingen fart: djuprodren biter inte. Ge fart framåt för att stiga fortare, eller Nödblåsning.`, 'info', 'assist');
      }
    }
    const w = k.depthRate; // positive: sinking
    // Deep down the pump empties the tank slower against the sea pressure (config pumps): the
    // boat is stopped from sinking by pumping out, so it slows down earlier on the way down.
    const wWanted = this.wantedRate(err, k.depth);
    this.wMean += (w - this.wMean) * Math.min(1, dt / HOVER.steadyTau);
    if (Math.abs(err) < HOVER.integralZone && Math.abs(this.wMean) < HOVER.steadyRate) {
      this.bias = Math.max(-HOVER.maxHeavy, Math.min(HOVER.maxHeavy, this.bias + HOVER.rateIntegral * (wWanted - this.wMean) * dt));
    } else if (this.bias !== 0 && Math.abs(err) >= HOVER.integralZone) {
      // Outside the zone what was learnt is forgotten: a bias wound up by a passing force (a leak pulling the
      // boat down by the target: 188 kg light) stayed for good, and the boat hung 3,5 m above the target,
      // where the speed terms balanced it and the integral could never unwind.
      this.bias *= Math.exp(-dt / HOVER.biasDecay);
    }
    const heavyWanted = Math.max(
      -(goal < HOVER.nearSurface ? HOVER.maxLightShallow : HOVER.maxLight),
      Math.min(HOVER.maxHeavy, HOVER.drag * wWanted * Math.abs(wWanted) + HOVER.rateGain * (wWanted - w) + this.bias),
    );
    const heavy = -t.netBuoyancy / ENVIRONMENT.g;
    // Compensating water has surface density: kg → litres.
    const litresPerKg = 1000 / sim.water.rhoSurface;
    // No more than the compensating tank holds or has room for.
    const comp = sim.tankDefs.findIndex((d) => d.kind === 'compensating');
    const water = comp >= 0 ? sim.tanks[comp]!.water * 1000 : Infinity;
    const room = comp >= 0 ? sim.tankDefs[comp]!.volume * 1000 - water : Infinity;
    const wantedLitres = Math.max(-water, Math.min(room, (heavyWanted - heavy) * litresPerKg));
    const pending = sim.compRemaining * 1000;
    if (Math.abs(wantedLitres - pending) > HOVER.orderDeadband && sim.t - this.lastOrder >= HOVER.orderInterval) {
      const litres = Math.round(wantedLitres / 10) * 10;
      if (litres !== 0) {
        c.submit({ kind: 'compensate', litres }, 'assist');
        this.lastOrder = sim.t;
      }
    }

    // Said once when the boat hangs still at the target.
    this.settledFor = Math.abs(err) < HOVER.reached && Math.abs(w) < 0.02 ? this.settledFor + dt : 0;
    if (this.settledFor >= HOVER.settle && !this.arrived) {
      this.arrived = true;
      c.addLog(T`Svävar på ${this.target} m.`, 'info', 'assist');
    }
    return true;
  }
}

/** Speed [m/s] below which the planes cannot hold the boat (for hints). */
export const HOVER_SPEED = HOVER.maxOrderedSpeed * KNOT;
