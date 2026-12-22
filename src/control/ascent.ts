/**
 * Coming up from the deep, as a crew does it (the crew handles depth and
 * speed). A target shallower than `LEVEL_DEPTH` (periscope depth, or the
 * surface) ordered from deeper than `LEVEL_DEPTH` + 5 m goes in steps:
 *
 *  - rise:   at least `RISE_SPEED` (8 knots) on the planes, at most
 *            `RISE_PITCH` bow up, to `LEVEL_DEPTH` (35 m: below the keels of
 *            the largest ships, ~20 m);
 *  - listen: level off there at `LISTEN_SPEED` and turn `LISTEN_TURN` off the
 *            course for `LISTEN_TIME`, so the sonar hears astern too
 *            (clearing the baffles);
 *  - hold:   a strong contact (a ship close by): stay at `LEVEL_DEPTH` and
 *            say so; a new depth order goes on up;
 *  - final:  the last part at `finalSpeed` (6 knots),
 *            then the player's speed again.
 *            For the surface the main ballast is blown at 15 m as before.
 *
 * Main ballast is not used to rise: speed and planes are. A new speed ahead
 * (above hovering, below full ahead) keeps the steps: it is a floor while
 * rising and the player's speed once up. Stopp, astern, full ahead, the
 * player taking over depth or speed, or a deeper target end it; a new depth
 * order during the listening goes straight up without it.
 * Deterministic: simulation time and telemetry only.
 */
import { DT } from '../sim/simulation';
import type { Controller } from './controller';
import type { SonarContact } from './sonar';
import { TELEGRAPH } from './crew';
import { HOVER } from './hover';
import { T } from '../i18n/mark';

const DEG = Math.PI / 180;
const KNOT = 1852 / 3600;
const FULL_AHEAD = TELEGRAPH[TELEGRAPH.length - 1]!.knots;
const kn = (v: number) => v.toString().replace('.', ',');

export const ASCENT = {
  levelDepth: 35,
  /** Starts only from deeper than this (else the boat simply goes up). */
  startBelow: 40,
  riseSpeed: 8,
  listenSpeed: 4,
  /**
   * The last part up [knots]. At 4 knots 35 → 13 m took four minutes (0,09 m/s);
   * 6 is the crew's limit near periscope depth anyway (`CONN.periscopeSpeed`).
   */
  finalSpeed: 6,
  risePitch: 10 * DEG,
  listenTurn: 60,
  listenTime: 60,
  /** Within this of the levelling depth [m] the listening starts. */
  levelled: 2,
  /** A contact this strong [dB of signal excess]… */
  closeExcess: 25,
  /**
   * …and nearer than this [m] is close: the crew holds at the levelling depth. The excess alone said
   * nothing of the range (a freighter 12 km off gave 35 dB), and every ascent in free play waited at
   * 35 m for good. The range stands for the sonar operator's estimate from the signal and the class.
   */
  closeRange: 3000,
  /** While holding, the crew listens again this often [s] and goes on up once nothing is close. */
  holdRecheck: 30,
  /** The final part is done when the depth has been within 1 m of the target this long [s]. */
  settle: 20,
} as const;

/** Logged when a shallow target is ordered deep down without way on and the player handling the speed. */
export const STILL_HINT = T`Du sköter farten, och utan fart lyfter djuprodren inte ubåten. Tryck på telegrafen, så tar besättningen farten, och ge djupmålet igen: då stiger den i ${ASCENT.riseSpeed} knop.`;

/** Logged when the ascent is cut short. */
export const CANCELLED = T`Stigningen avbruten.`;

/** Logged when the motor loses its power during the ascent. */
export const NO_POWER = T`Ingen ström till motorn: stigningen avbruten. Besättningen svävar upp med kompenseringen.`;
/** The same when the player has the trim: the crew does not pump, so nothing brings the boat up by itself. */
export const NO_POWER_HAND = T`Ingen ström till motorn: stigningen avbruten. Du sköter trimmet: pumpa ut i panelen Trim, eller blås huvudballasten, så stiger ubåten.`;

export type AscentPhase ='rise' | 'listen' | 'hold' | 'final';

export class Ascent {
  phase: AscentPhase | null = null;
  /** The depth target it is going for [m] (the player's). */
  private target = 0;
  private listenUntil = 0;
  private listenHeading = 0;
  private nextCheck = 0;
  private settled = 0;

  constructor(private readonly ctrl: Controller) {}

  get active(): boolean {
    return this.phase !== null;
  }

  /** The depth the autopilot steers for now [m]. */
  depthGoal(setpoint: number): number {
    return this.phase === 'rise' || this.phase === 'listen' || this.phase === 'hold' ? ASCENT.levelDepth : setpoint;
  }

  /** The heading the autopilot steers for [deg], or null for the player's. */
  headingGoal(): number | null {
    return this.phase === 'listen' && this.ctrl.ap.heading ? this.listenHeading : null;
  }

  /** The speed the crew runs at [knots] (at least the player's while rising), or null for the player's. */
  speedGoal(setpoint: number): number | null {
    if (this.phase === 'rise') return Math.max(setpoint, ASCENT.riseSpeed);
    if (this.phase === 'final') return this.finalKnots();
    if (this.phase) return ASCENT.listenSpeed;
    return null;
  }

  /** The speed of the last part up [knots]. */
  private finalKnots(): number {
    return ASCENT.finalSpeed;
  }

  /** Largest bow-up angle for the depth autopilot [rad], or null for its own. */
  maxPitch(): number | null {
    return this.phase === 'rise' ? ASCENT.risePitch : null;
  }

  /** A depth order has been applied (the crew handles the depth now). */
  onDepthOrder(): void {
    const c = this.ctrl;
    const target = c.setpoints.depth;
    if (!c.ap.speed || target >= ASCENT.levelDepth) {
      this.end(false);
      // The player handles the speed and the boat has little way on deep down: say at once why it does not
      // come up (a boat the crew hovers says so itself, hover.ts).
      if (!c.ap.speed && target < ASCENT.levelDepth && !c.assist.hover.wanted()) {
        const k = c.sim.kinematics();
        if (k.depth > ASCENT.startBelow && k.u < ASCENT.listenSpeed * KNOT) c.afterAck.push(STILL_HINT);
      }
      return;
    }
    // Already on the way: a new shallow target during the listening (or the hold) goes straight up.
    if (this.phase === 'listen' || this.phase === 'hold') {
      this.target = target;
      this.go(false);
      return;
    }
    if (this.phase) {
      this.target = target;
      return;
    }
    // An emergency blow from the deep is already on its way up: no levelling off or listening on top of it.
    if (c.blowCommitted) return;
    // Full ahead is an order to go now (it cuts an ascent short too): straight up, without the steps.
    if (c.setpoints.speed >= FULL_AHEAD) return;
    // A standing astern order: the ascent runs ahead, and a speed order astern cuts it short (`onSpeedOrder`).
    // Starting it anyway drove the boat 900 m ahead against the telegraph. (Stopp still starts it.)
    if (c.setpoints.speed < 0) return;
    // Nothing to drive the boat with (an empty battery): the crew hovers up instead (hover.ts).
    if (this.noDrive()) return;
    const depth = c.sim.kinematics().depth;
    if (depth <= ASCENT.startBelow) return;
    this.target = target;
    this.phase = 'rise';
    c.afterAck.push(T`Stigning i ${this.speedGoal(c.setpoints.speed)!} knop. Besättningen planar ut på ${ASCENT.levelDepth} m och lyssnar innan den går upp.`);
  }

  /**
   * A speed order from the player. Ahead, faster than hovering and slower than full ahead, the ascent goes
   * on (`speedGoal` takes the new speed as the floor while rising, and it is the engine's once up), said in
   * the log. Stopp, astern or full ahead (an order to go now) cut it short.
   */
  onSpeedOrder(): void {
    if (!this.phase) return;
    const c = this.ctrl;
    const v = c.setpoints.speed;
    if (v <= HOVER.maxOrderedSpeed || v >= FULL_AHEAD) {
      this.end(false);
      return;
    }
    const where = this.target < 5 ? T`uppe` : T`på målet`;
    c.afterAck.push(T`Stigningen fortsätter i ${kn(this.speedGoal(v)!)} knop. Maskinen går till ${kn(v)} knop ${where}.`);
  }

  /** Cuts the ascent short without a word (the main ballast blown: the blow says so). */
  cancel(): void {
    this.end(false, true);
  }

  onHeadingOrder(): void {
    // The turn is the listening's own: a new course cuts it short, and the boat goes on up.
    if (this.phase === 'listen') this.go(false);
  }

  /** Call once per step. */
  update(): void {
    const c = this.ctrl;
    if (!this.phase) return;
    if (!c.ap.depth || !c.ap.speed || c.setpoints.depth >= ASCENT.levelDepth) {
      this.end(false);
      return;
    }
    // The battery has run flat on the way: the rise never reached the levelling depth, and the ascent kept
    // the crew from hovering up (hover.ts), so the boat hung where the way went off.
    if (this.noDrive()) {
      this.end(false, true);
      c.addLog(c.options.crew.trim ? NO_POWER : NO_POWER_HAND, 'error');
      return;
    }
    // Every depth order keeps the target (Ytläge, the player's Blås, the arrow keys): with a stale one the
    // final part never ended, and the crew held 6 knots on the new depth.
    this.target = c.setpoints.depth;
    const sim = c.sim;
    const k = sim.kinematics();
    if (this.phase === 'rise' && k.depth <= ASCENT.levelDepth + ASCENT.levelled) {
      this.phase = 'listen';
      this.listenUntil = sim.t + ASCENT.listenTime;
      this.listenHeading = (Math.round(k.heading / DEG) + ASCENT.listenTurn) % 360;
      c.addLog(T`Planar ut på ${ASCENT.levelDepth} m i ${ASCENT.listenSpeed} knop och lyssnar runt.`, 'info');
      return;
    }
    if (this.phase === 'hold' && sim.t >= this.nextCheck) {
      this.nextCheck = sim.t + ASCENT.holdRecheck;
      if (!this.near().length) {
        this.phase = 'final';
        this.settled = 0;
        c.addLog(T`Sonar: ingen kontakt nära längre. Går upp ${this.target < 5 ? T`till ytan` : T`till ${this.target} m`} i ${this.finalKnots()} knop.`, 'info');
      }
      return;
    }
    if (this.phase === 'listen' && sim.t >= this.listenUntil) {
      const near = this.near();
      if (near.length) {
        this.phase = 'hold';
        this.nextCheck = sim.t + ASCENT.holdRecheck;
        const b = near.map((x) => T`${x.label} i ${String(Math.round(x.bearing) % 360).padStart(3, '0')}°`).join(', ');
        c.addLog(T`Sonar: stark kontakt ${b}. Besättningen stannar på ${ASCENT.levelDepth} m tills den har passerat. Ge en djuporder för att gå upp ändå.`, 'error');
        return;
      }
      this.go(true);
      return;
    }
    if (this.phase === 'final') {
      const surface = this.target < 5;
      const there = surface ? k.depth < 4 && !sim.tanks.some((t) => t.blowOpen) : Math.abs(k.depth - this.target) < 1;
      this.settled = there ? this.settled + DT : 0;
      if (this.settled >= (surface ? 5 : ASCENT.settle)) this.end(true);
    }
  }

  /** The motor has (almost) no power: an empty battery and no diesels, or the motor room flooded. */
  private noDrive(): boolean {
    return this.ctrl.sim.systems.electrics.powerLimit < HOVER.noDrivePower;
  }

  /** The ships and other boats heard close by (not whales or fish). */
  private near(): SonarContact[] {
    const c = this.ctrl;
    const [n, e] = [c.sim.y[0]!, c.sim.y[1]!];
    return c.sonar.contacts.filter((x) => {
      if (x.bio || x.excess <= ASCENT.closeExcess) return false;
      const v = c.world.vessels.find((w) => w.def.id === x.vesselId);
      if (v) return !v.state.sinking && Math.hypot(v.state.north - n, v.state.east - e) < ASCENT.closeRange;
      const sub = c.world.subContacts(c.sim).find((w) => w.id === x.vesselId);
      return sub !== undefined && sub.range < ASCENT.closeRange;
    });
  }

  /** On up to the target. */
  private go(listened: boolean): void {
    this.phase = 'final';
    this.settled = 0;
    const where = this.target < 5 ? T`till ytan` : T`till ${this.target} m`;
    this.ctrl.addLog(listened ? T`Inga kontakter nära. Går upp ${where} i ${this.finalKnots()} knop.` : T`Går upp ${where} i ${this.finalKnots()} knop.`, 'info');
  }

  /**
   * Ends it; `done` = arrived (the engine goes back to the player's speed, said in the log). Cut short, the
   * log says so, so that a boat that stops coming up does not look stuck (`quiet`: something else says it).
   */
  private end(done: boolean, quiet = false): void {
    if (!this.phase) return;
    const c = this.ctrl;
    this.phase = null;
    if (!done && !quiet) c.addLog(CANCELLED, 'info');
    if (done && c.ap.speed && c.setpoints.speed !== this.finalKnots()) {
      c.addLog(T`Maskinen går tillbaka till ${kn(c.setpoints.speed)} knop.`, 'info');
    }
  }
}
