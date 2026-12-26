/**
 * The crew's trim assistant and safety net (crew.ts): each runs while the
 * crew handles the trim or the safety net.
 *
 * The assistant does what the crew could do and no more: it issues ordinary
 * orders (source 'assist') through the controller's queue, so every action
 * is acknowledged in the log and limited by the real pump rates and air
 * supply. It uses only simulation time and telemetry, so it is deterministic.
 *
 *  - Compensation: while submerged with full main ballast, the filtered net
 *    buoyancy is pumped away in portions of at most 200 l.
 *  - Hovering (hover.ts): with no speed the crew changes and holds the depth
 *    with the compensating tank instead (and compensates no other way).
 *  - Trim: a persistent stern-plane angle while the depth autopilot holds
 *    depth means a pitch-moment imbalance; water is moved between the trim
 *    tanks to remove it.
 *  - Safety net (unless a scenario turns it off): emergency blow near crush
 *    depth, a shallow-water limit on the depth setpoint and a keel warning.
 */
import { ENVIRONMENT } from '../sim/config/environment';
import { DT } from '../sim/simulation';
import type { Controller } from './controller';
import { T } from '../i18n/mark';
import { MAX_DIVE_DEPTH, MAX_DIVE_TEXT } from './crew';
import { HOVER, Hover } from './hover';

const DEG = Math.PI / 180;

export const ASSIST = {
  /** Share of the expected change in heaviness pumped ahead of a depth change (the rest is measured). */
  anticipateFraction: 0.8,
  /** Smaller expected changes than this are left to the measured compensation [kg]. */
  anticipateMinKg: 150,
  /** Largest compensation ahead of a depth change [l]. */
  anticipateMaxLitres: 2000,
  /** See `compensateOnTheWay`: at least this speed [m/s], this far from the target [m], this often [s]. */
  onTheWaySpeed: 1.5,
  onTheWayLeft: 20,
  onTheWayInterval: 30,
  /**
   * …and this far from it [m] while the safety net takes the target up over rising ground (`climbing`): there the
   * target is only ever 10–20 m above the boat, a few metres at a time, although the climb is a large one.
   */
  onTheWayClimb: 5,
  /** …and a new order only when it differs this much [l] from the one under way. */
  onTheWayDeadband: 90,
  /** Time between evaluations [s]. */
  interval: 1,
  /** Net buoyancy filter time constant [s]. */
  filterTau: 10,
  /** Compensation dead band [kg]. */
  deadbandKg: 50,
  /** Largest single compensation or trim order [l]. */
  maxPortionLitres: 200,
  /**
   * Largest compensation order [l] when the boat is more than `largeErrorKg` off: tonnes of error
   * (under the halocline, after a dive with air left) took many minutes in 200 l portions.
   */
  largePortionLitres: 500,
  largeErrorKg: 1000,
  /** Wait after a pump stops before the next order [s]. */
  settleTime: 10,
  /** Only compensate below this depth, fully submerged [m]. */
  minDepth: 8,
  /**
   * Only compensate when the depth is steady: vertical speed below this
   * [m/s] for `steadyTime` [s]. While the boat changes depth the air left in
   * the main ballast and the hull compress, so the net buoyancy is still
   * moving. A boat that hangs still short of its target (too light or too
   * heavy for the planes) counts as steady: that is when it needs water.
   */
  steadyRate: 0.15,
  steadyTime: 15,
  /** Averaging window for the stern-plane angle [s]. */
  trimWindow: 20,
  /**
   * The plane angle is sampled for the trim only while the boat holds its
   * depth: within this distance of the target [m] and slower than this
   * vertical speed [m/s]. While the depth swings, the planes follow the
   * swing, not the trim, and water moved for it made the swing larger
   * (±2 m at periscope depth after a climb).
   */
  trimDepthBand: 1,
  trimSteadyRate: 0.05,
  /**
   * No trimming while the crew runs the engine up for the planes
   * (`Controller.depthBoost`), nor for this long [s] after it starts or
   * ends: the plane angle then comes from the speed, not from the trim, and
   * water moved for it sets the boat swinging at periscope depth.
   */
  boostQuiet: 120,
  /** Mean stern-plane angle that triggers a trim transfer [rad]. */
  trimDeadband: 1.5 * DEG,
  /** Fraction of the estimated trim transfer that is ordered (avoids overshoot). */
  trimGain: 0.5,
  /** Crush depth [m] (as in the "Nödblåsning" scenario). */
  crushDepth: 300,
  /** Emergency blow when deeper than this fraction of crush depth. */
  blowFraction: 0.85,
  /** …or when sinking faster than this [m/s] below `sinkDepth` [m]. */
  sinkRate: 2,
  sinkDepth: 250,
  /** Re-arm the emergency blow above this depth [m]. */
  blowRearmDepth: 180,
  /** Least water under the keel the depth autopilot may aim for [m]. */
  keelMargin: 10,
  /**
   * The sea bed check looks this far ahead [m] (astern when the boat backs), in steps of
   * `lookAheadStep`, and further at speed: as far as the boat goes in `lookAheadTime` s. With a fixed
   * 150 m a boat at 8 knots met a steep shore with the limit only 29 m above the bottom, and grounded.
   */
  lookAhead: 150,
  lookAheadTime: 60,
  lookAheadStep: 50,
  /**
   * Rising ground ahead is dangerous when the boat must climb faster than this [m/s] to keep
   * `keelMargin` (about what the planes manage at 4 knots). The crew then slows to `shoalSpeed`
   * knots if it handles the speed and goes faster.
   */
  climbRate: 0.12,
  shoalSpeed: 4,
  /** The safety net gives a limited depth target back once the limit has been this much deeper [m]… */
  restoreMargin: 5,
  /** …for this long [s] (over an uneven bottom it limited and gave back every second). */
  restoreTime: 20,
  /**
   * Ground ahead that no depth passes (less than `surfaceKeel` under a surfaced keel: a shore, a fjord's
   * side) within the stopping distance plus a margin: `wallTime`·u + `wallMargin` [m] (measured with full
   * astern: 55 m from 4 knots, 257 m from 12, 462 m from 19; the margin is the bow ahead of the centre and
   * the look-ahead's step). The crew stops (full astern) instead of
   * slowing to `shoalSpeed`, and the depth limit stops before it: limited to the shore it went to the
   * surface (the main ballast blown, the sail out) while the boat ran on into the side of a fjord at 5 knots.
   */
  wallTime: 50,
  wallMargin: 80,
  /**
   * The stopping distance the crew stops for land by ≈ `wallTime`·(u − `stopOffset`) [m]; with `bowAhead` [m] for
   * the bow. It was the measured stop while the shaft reversed slowly (55, 147, 256 and 461 m from 4, 8, 12 and 19
   * knots) and is kept as the margin now that the stop is shorter.
   */
  stopOffset: 1,
  bowAhead: 60,
  /**
   * Where the boat comes to lie after a stop: the measured stopping distance ≈ `stopTime`·(u − `stopFrom`) [m]
   * (32, 93, 170 and 313 m from 4, 8, 12 and 19 knots; the line gives 31, 105, 179 and 309).
   */
  stopTime: 36,
  stopFrom: 1.2,
  /**
   * A boat with (almost) no way through the water drifting with the current: the ground along its drift
   * over the ground, `driftTime` s of it (at least `driftLook` m), is checked for less than `keelMargin`
   * under the keel. Stopped in a sound the boat drifted onto the rocks at 0.2 knots and nobody said a word.
   */
  driftSpeed: 1,
  /** Under this speed [m/s] off the depth target by more than `slowBand` [m] the compensation aims for some weight (`slowDepthBias`). */
  slowSpeed: 1.9,
  slowBand: 1,
  slowKgPerM: 150,
  slowMaxKg: 450,
  /**
   * Around the planes' reversal speed (`AUTOPILOT_TUNING.slowPlanes`), from `fineFrom` to `fineTo` [m/s] and fading
   * in and out over `fineFade` [m/s], the weight carries the depth inside `slowBand` too: `slowKgPerM` per metre of
   * the error as it will be `fineLead` s on, at most what the bias is at `slowBand`, and compensated to within
   * `fineDeadbandKg`. There 10° of planes give less than 1 cm/s, and the boat lay 0.6–1 m off its depth for good.
   * The depth to come and the speed are smoothed over `fineSmooth` s, and the dead band is `fineHeaveKg` wider per
   * metre the heave takes the depth to come from its smoothed value: read as they are in a seaway, the pump went
   * in and out every 15 s.
   */
  fineFrom: 1.25,
  fineTo: 1.65,
  fineFade: 0.1,
  fineLead: 20,
  fineSmooth: 20,
  fineHeaveKg: 40,
  fineDeadbandKg: 15,
  driftTime: 120,
  driftLook: 50,
  driftStep: 10,
  /** The crew goes ahead or astern away from the drift at this speed [knots] if it handles the speed and has it stopped. */
  driftStem: 2,
  /**
   * …until the ground it was drifting onto is `driftFree` times the watch's own look away along that drift
   * (`groundAlong`; the look is `driftTime` s of the drift, `driftLook` m at least), so that it lies clear for
   * about `driftTime` s once stopped; `driftAwayMost` s at most, if it has come further from the ground by then
   * (if not, see `watchDrift`). Then it stops again (re-armed at once: it drifts back, it goes again). It used
   * to go for 60 s whatever that gave, and say that the boat was clear. Measured against a set of 0,2, 0,4 and
   * 0,6 m/s onto a shore the boat is clear after 100, 130 and 225 s.
   * `driftAway` [s] is the run the choice of the way to go reckons with (`escapeClear`).
   */
  driftAway: 60,
  driftFree: 2,
  driftAwayMost: 240,
  /** …only where the way it goes is clear this far beyond the distance [m], on a path this far to each side of the centre line [m]. */
  driftClear: 40,
  driftSide: 8,
  /** …and at least this far clear [m] (the crew stops again before ground, checking every second). */
  driftMinClear: 30,
  /** The depth that clears the ground it drifts onto stays the limit this long after it was last seen [s]. */
  driftHold: 120,
  /**
   * The track over the ground of that escape (`escapeClear`): the boat gathers and loses way at about this
   * [m/s²] (measured from rest, ahead and astern, at `driftStem` knots: 0,03), is looked at every `escapeStep` s,
   * and must lie clear for `escapeLie` s after it has stopped again (the time it takes to get way on once more).
   */
  escapeAccel: 0.03,
  /** …and stopped again from `driftStem` knots it glides on this far [m]: ahead (measured 12–13 m) and astern (23–25 m). */
  escapeGlide: [13, 25],
  escapeStep: 5,
  escapeLie: 60,
  /** With neither way clear the crew looks again after this [s]. */
  driftRetry: 10,
  /** …and stops when less than this is clear ahead of it [m] (it glides on). */
  driftStop: 30,
  /**
   * After a grounding on its way off the crew tries again, this many attempts in a row at most, and not after an
   * attempt that had the time to make its way back against the set and still left the boat nearer the ground it
   * drifts onto (`driftProgress`). The distance to that ground is measured every `driftFine` m along the drift.
   * From rest at `driftStem` knots the boat is first set nearer and is back where it started after about
   * `driftBack` s per m/s of set (measured astern on the surface: 28, 52 and 85 s against 0,2, 0,4 and 0,6 m/s;
   * ahead 23, 41 and 66 s; submerged 31, 58 and 94 s astern).
   */
  driftTries: 3,
  driftFine: 2,
  driftBack: 140, // APPROX
  /** The crew turns away from it this much [deg], to the side with the deeper water (`turnAway`). */
  wallTurn: 60,
  /** …but not to a side where the stern, swinging the other way, has ground within this beyond the hull [m]. */
  sternSwing: 15,
  /**
   * …nor to a side where the sector the leading end sweeps on the way to its stop has ground: looked for
   * along lines this far apart [deg], at points this far apart [m], out to the stopping distance.
   */
  sweepRay: 5,
  sweepStep: 10,
  /** Stopped for land below this speed [m/s] before the turn is done, the crew puts the rudder midships. */
  wallTurnSpeed: 0.3,
  /** Turning more than `turnFrom` [deg] to an ordered course, the crew looks along it too, and every `turnRay` [deg] on the way (`turnsToLand`). */
  turnFrom: 15,
  turnRay: 30,
  /**
   * At the shoal speed or slower (piloting on the surface, backing, from rest): land dead ahead within the short
   * stopping distance (`wallTime`·(u − `stopOffset`) + `bowAhead`, for `aheadCreep` knots at least: 87 m; 113 m
   * at 4 knots) along the track, which is the way the boat goes, bent by its turn as it is now (no tighter than `aheadRadius` m), on
   * the centre line and `aheadSide` and twice `aheadSide` m to each side of it, every `aheadStep` m. The crew stops, and does not go
   * that way from rest (`watchLandClose`, `landHolds`). Land to the sides is not land ahead: a sound is still
   * piloted at 4 knots. Before, the crew only warned ("grunt förut") and ran aground at 4 knots, where from
   * 8 knots it stopped.
   */
  aheadSide: 7,
  aheadStep: 10,
  aheadRadius: 100,
  /**
   * Land farther off than the stopping distance for `aheadCreep` knots (87 m) but within the one for the shoal
   * speed (113 m): the crew goes that way at `aheadSlow` knots at most, and stops at the nearer distance. Refused
   * within the whole 113 m from rest, a boat lying across a sound 200 m wide (65 m of water off the bow and off
   * the stern) could go neither ahead nor astern, and without the expert mode the player could not move it at all.
   */
  aheadCreep: 3,
  aheadSlow: 2,
  /** The track ahead is followed over the ground: the current sets the boat for as long as it takes at half its speed, this [m/s] at least. */
  setPace: 1,
  /** …and a stop the current would set onto ground is avoided by stopping early only with land on the track within this [m]. */
  setLook: 250,
  /** Seconds without danger before the shoal warning re-arms (and the crew's speed limit for it ends). */
  shoalRearm: 30,
  /** On the surface: ground ahead with less than this under the keel [m] is dangerous. */
  surfaceKeel: 3,
  /** Keel warning below this [m], re-armed above `keelRearm` [m]. */
  keelWarn: 10,
  keelRearm: 15,
  /**
   * A dive from the surface to a stop (hovering at the target): the boat is trimmed heavy for a dive with
   * way on (`initialFill`), and stopped the planes cannot catch it. While the main ballast floods, the crew
   * pumps out what would be too heavy at the target, less `diveHeavy` [kg] so that the boat still sinks to
   * where the hovering takes over (`HOVER.minDepth`). Smaller amounts than `diveMinKg` are left to it.
   */
  diveHeavy: 250,
  diveMinKg: 100,
  /**
   * From this significant wave height [m] the boat keeps that heaviness until it hovers (`divingToStop`):
   * the waves lift a boat near the surface. In a calm sea it sank 2 m past the target with it.
   */
  diveHeavySea: 2,
  /**
   * Near the surface in a seaway the waves suck the boat upwards (`Simulation.seaSuction`), which the net
   * buoyancy does not show. The crew sees it as a depth that stays too shallow and planes that stand at dive, and
   * takes in water for it, slowly: `seaKgPerM` kg/s per metre of depth error and `seaKgPerRad` kg/s per radian of
   * plane angle, both averaged over `seaTau` s, at most `seaMost` times the suction computed for the target. How
   * much is needed depends on the course (0–2 t in a rough sea at 13 m), so the computed suction is only the
   * ceiling. Where the suction at the target is less than `seaFrom` kg none of this runs.
   */
  seaFrom: 100,
  seaTau: 30,
  seaKgPerM: 1.5,
  seaKgPerRad: 5,
  seaLead: 60,
  /** Too deep the weight comes off this many times faster: deeper down the suction is smaller, and the boat sinks on. */
  seaDown: 2,
  seaMost: 1.2,
  /** A new order when the wanted weight differs this much [kg], at least this long after the last [s]. */
  seaDeadband: 120,
  seaInterval: 15,
} as const;

const KNOT = 1852 / 3600;

/** CO depth of a surfaced boat [m] (it floats at ~1,8 m). */
const SURFACED_DEPTH = 1.8;

/** Shallower depth limits [m] are not logged: the boat is on the surface there anyway. */
const DIVE_LIMIT_NOTICE = 5;

const STEPS_PER_EVAL = Math.round(ASSIST.interval / DT);

export class TrimAssist {
  private tick = 0;
  private netFiltered: number | null = null;
  private compIdleSince = 0;
  private unsteadySince = 0;
  private trimIdleSince = 0;
  private planesSum = 0;
  private planesSamples = 0;
  private blowArmed = true;
  private keelArmed = true;
  private shoalArmed = true;
  private wallArmed = true;
  private driftArmed = true;
  private driftSince = -Infinity;
  /** Neither ahead nor astern was clear: looks again at `driftRetryAt` [s]. */
  private driftBlocked = false;
  /** The deepest that clears the ground the boat drifts onto [m], and when it was last seen. */
  private driftClears = { limit: Infinity, at: -Infinity };
  private driftRetryAt = 0;
  /** The speed the drift watch ordered and when; `late` once `ASSIST.driftAwayMost` s have passed without getting clear. */
  private driftOrder: { knots: number; at: number; lastCheck: number; late: boolean } | null = null;
  /** The attempts in a row to work the boat off that ended in a grounding, and whether the crew has given up (`watchDrift`). */
  private driftTries = 0;
  private driftSpent = false;
  /** When the crew itself last ended an attempt (the time was up, or ground the way it went). */
  private driftStopAt = -Infinity;
  /**
   * The last attempt: the drift over the ground when it started (course [rad] and speed [m/s]), how far off the
   * ground was along it [m], and, once it has ended in a grounding, for how long it ran [s].
   */
  private driftAttempt: { cog: number; set: number; look: number; ground: number; at: number; ran: number } | null = null;
  private wallSince = -Infinity;
  /** Land dead ahead and astern within the short stopping distance at the last look (`watchLandClose`). */
  private landClose = { ahead: false, astern: false, aheadFar: false, asternFar: false };
  private landArmed = true;
  /**
   * Land ahead for the way the crew keeps in a seaway (`Conn.seawayHeld`, the shoal speed): within the stopping
   * distance for it at the last look, or the crew stopped for it or works the boat off it. Only with the safety net.
   */
  seawayLand = false;
  /** …and it is not land but water too shallow to lie submerged in (`tooShallowAhead`). */
  seawayShoal = false;
  /** The land of that look was ground the current sets a stopped boat onto (`setsOnto`), ahead and astern. */
  private landBySet: [boolean, boolean] = [false, false];
  private landSince = -Infinity;
  /** The course the crew turned to for land ahead (`watchWall`), until it is reached or changed. */
  private wallTurnTo: number | null = null;
  private shoalSince = -Infinity;
  private limiting = false;
  /**
   * The depth target the safety net limited (the player's), and the setpoint it last wrote: once the
   * water is deeper again the boat goes back to it. Before, the limited setpoint stayed: 150 m ordered
   * over the shelf edge was 133 m for good, over 1 000 m of water. A new depth order forgets it.
   */
  private limitedFrom: number | null = null;
  private limitedTo = 0;
  /** When the target was last given back and "måste upp" last said, and whether the limit now in force went unsaid (`wallStopping`). */
  private restoredAt = -Infinity;
  private upSaidAt = -Infinity;
  private limitUnsaid = false;
  /** When `compensateOnTheWay` last looked. */
  private onTheWayAt = -Infinity;
  private deeperSince: number | null = null;
  private lastBoost = false;
  private boostChangedAt = -Infinity;
  /** The compensation for this dive from the surface has been ordered (`watchDive`). */
  private divePrepared = false;
  /** That dive is on its way to the hovering (`divingToStop`). */
  private diveToStop = false;

  /** Extra weight [kg] against the waves' suction (`ASSIST.seaFrom`), with the averages it follows. */
  private seaHeavy = 0;
  private seaErr = 0;
  private seaOn = false;
  private seaPlanes = 0;
  private seaOrderAt = -Infinity;

  /** How far the boat lies above its depth target near the surface in a seaway, averaged over `ASSIST.seaTau` [m]; else 0. */
  get seaError(): number {
    return this.seaActive ? this.seaErr : 0;
  }

  /** Whether the crew compensates against the seaway: the depth is then judged on average (`seaError`). */
  get seaActive(): boolean {
    return this.ctrl.options.crew.trim && this.seaOn;
  }

  /** Depth without speed: the compensating tank instead of the planes. */
  readonly hover: Hover;
  private shoal = false;
  private wall = false;
  /**
   * Ground rises ahead faster than the boat can climb (the last safety-net check): the crew brakes astern.
   * Only while the crew has the safety net: handed to the player during a warning, it stayed true for good.
   */
  get shoalDanger(): boolean {
    // Cleared, not only hidden: handed back, a stale warning would count until the next check.
    if (!this.ctrl.options.crew.safetyNet) this.shoal = false;
    return this.shoal;
  }
  set shoalDanger(v: boolean) {
    this.shoal = v;
  }
  /** A shore ahead within the stopping distance (`ASSIST.wallTime`): the crew stops. Only with the safety net, as `shoalDanger`. */
  get wallAhead(): boolean {
    if (!this.ctrl.options.crew.safetyNet) this.wall = false;
    return this.wall;
  }
  set wallAhead(v: boolean) {
    this.wall = v;
  }

  constructor(private readonly ctrl: Controller) {
    this.hover = new Hover(ctrl);
  }

  /** Call once per simulation step, after `sim.step()`. */
  step(): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    // The boat is lost: nobody trims or hovers a collapsed hull (it ordered 786 m³ out of a 5 m³ tank).
    if (sim.systems.flooding.collapsed) return;
    // Pump timers and the stern-plane average are sampled every step (cheap).
    if (sim.compRemaining !== 0) this.compIdleSince = sim.t;
    if (sim.trimRemaining !== 0) this.trimIdleSince = sim.t;
    const k = sim.kinematics();
    const steady = Math.abs(k.depthRate) < ASSIST.steadyRate;
    if (!steady) this.unsteadySince = sim.t;
    if (ctrl.depthBoost !== this.lastBoost) {
      this.lastBoost = ctrl.depthBoost;
      this.boostChangedAt = sim.t;
    }
    const boostQuiet = ctrl.depthBoost || sim.t - this.boostChangedAt < ASSIST.boostQuiet;
    if (!boostQuiet && ctrl.ap.depth && Math.abs(k.depth - ctrl.setpoints.depth) < ASSIST.trimDepthBand && Math.abs(k.depthRate) < ASSIST.trimSteadyRate && k.u > 2 && k.depth > ASSIST.minDepth) {
      this.planesSum += sim.actuators.sternPlanes;
      this.planesSamples++;
    } else {
      this.planesSum = 0;
      this.planesSamples = 0;
    }

    if (!ctrl.options.crew.safetyNet) {
      this.shoal = this.wall = false;
      this.landClose = { ahead: false, astern: false, aheadFar: false, asternFar: false };
      this.seawayLand = this.seawayShoal = false;
    }
    if (this.tick++ % STEPS_PER_EVAL !== 0) return;
    // Where the boat will be `fineLead` s on, smoothed over `fineSmooth` s (the rate is taken further ahead by
    // as much as the smoothing lags, so a steady drift reads the same). Only `fineDepthBias` reads it.
    const coming = k.depth + (ASSIST.fineLead + ASSIST.fineSmooth) * k.depthRate;
    this.fineComing = this.fineComing === null ? coming : this.fineComing + (coming - this.fineComing) * (ASSIST.interval / ASSIST.fineSmooth);
    this.fineHeave += (Math.abs(coming - this.fineComing) - this.fineHeave) * (ASSIST.interval / ASSIST.fineSmooth);
    this.fineSpeed = this.fineSpeed === null ? k.u : this.fineSpeed + (k.u - this.fineSpeed) * (ASSIST.interval / ASSIST.fineSmooth);
    if (ctrl.options.crew.safetyNet) this.safetyNet(k.depth, k.depthRate);
    // What the player pumped by hand is not in the filtered weight: it starts afresh when the crew has the trim again.
    if (!ctrl.options.crew.trim) this.netFiltered = null;
    if (ctrl.options.crew.trim) {
      this.watchDive(k.depth);
      if (this.hover.update(ASSIST.interval)) {
        this.netFiltered = null;
        this.seaHeavy = 0;
      } else if (this.compensateSea(k.depth)) this.netFiltered = null;
      // On the way down to a stop in a heavy sea the boat keeps the heaviness `watchDive` left until the hovering
      // takes over (the planes carry it while there is way on): trimmed neutral, it rose 2 m when the way came
      // off, faster than the pump could make it heavy again.
      // Held at way in the seaway instead (`Conn.seawayHeld`) it never hovers: the ordinary compensation keeps
      // that heaviness, or nothing was compensated again (a leak, another depth) until a speed was ordered.
      else if (this.divingToStop()) {
        if (ctrl.conn.seawayHeld) this.compensate(-ASSIST.diveHeavy);
        else this.netFiltered = null;
      }
      else if (this.compensateOnTheWay()) this.netFiltered = null;
      else this.compensate();
      this.trim(k.u);
    } else if (this.hover.active) {
      this.hover.update(ASSIST.interval); // the player took the trim over: it stops
    }
  }

  /**
   * Deepest depth setpoint that keeps `keelMargin` under the keel here and
   * ahead [m], and never deeper than `MAX_DIVE_DEPTH`. "Ahead" is where the boat is going: astern when it backs.
   */
  depthLimit(): number {
    return this.passable(this.limitsAhead()).reduce((m, x) => Math.min(m, x.limit), MAX_DIVE_DEPTH);
  }

  /**
   * The crew is turning to an ordered course, faster than the shoal speed, and that course, or one the bow
   * passes on the way round (every `turnRay` degrees), runs into land within the stopping distance from here
   * (`wallWithin`): the look-ahead follows the bow, and saw a canyon's wall only when the bow had come round,
   * at 7,5 knots and 140 m. Counts as shoal ahead (`watchShoal`): the crew slows down.
   */
  private turnsToLand(): boolean {
    const { ap, setpoints, sim } = this.ctrl;
    if (!ap.heading) return false;
    const k = sim.kinematics();
    const turn = ((((setpoints.heading * DEG - k.heading) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    if (Math.abs(turn) < ASSIST.turnFrom * DEG) return false;
    const u = Math.abs(k.u);
    if (u <= (ASSIST.shoalSpeed + 1) * KNOT) return false;
    const reach = ASSIST.wallTime * u + ASSIST.wallMargin;
    const rays = Math.ceil(Math.abs(turn) / (ASSIST.turnRay * DEG));
    for (let i = 1; i <= rays; i++) {
      if (this.wallWithin(this.limitsAhead(reach, (turn * i) / rays), u, reach)) return true;
    }
    return false;
  }

  /** The depth limit (see `depthLimit`) at each distance [m] ahead, from here to the look-ahead. */
  private limitsAhead(atLeast = 0, off = 0, way = 0): { distance: number; limit: number; seabed: number; wall: boolean }[] {
    const sim = this.ctrl.sim;
    const k = sim.kinematics();
    const n = sim.y[0]!;
    const e = sim.y[1]!;
    // `way`: ahead (1) or astern (−1) whatever way the boat has on now (`landAheadAt`).
    const dir = way !== 0 ? way : k.u < -0.2 ? -1 : 1;
    const range = Math.max(ASSIST.lookAhead, Math.abs(k.u) * ASSIST.lookAheadTime, atLeast);
    const out: { distance: number; limit: number; seabed: number; wall: boolean }[] = [];
    const shore = this.shoreDepth();
    for (let d = 0; d <= range + 1e-9; d += ASSIST.lookAheadStep) {
      // `off` [rad]: along another course than the present one (`turnsToLand`).
      const course = off === 0 ? k.heading : k.heading + off;
      const seabed = sim.ground(n + dir * d * Math.cos(course), e + dir * d * Math.sin(course));
      out.push({ distance: d, limit: Math.max(0, Math.floor(seabed - sim.cfg.hull.radius - ASSIST.keelMargin)), seabed, wall: d > 0 && seabed < shore });
    }
    return out;
  }

  /**
   * Ground rising ahead faster than the boat can climb (`climbRate`) at this speed, or on the surface
   * ground ahead with less than `surfaceKeel` under the keel: warns, and the crew slows to `shoalSpeed`
   * if it handles the speed. While the danger lasts (and `shoalRearm` s after) the crew keeps under
   * `shoalSpeed` whatever speed is ordered (`shoalAhead`, conn.ts), full ahead too: a new order used to
   * drive on into the ground.
   */
  private watchShoal(limits: { distance: number; limit: number; seabed: number; wall: boolean }[], depth: number): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    const u = Math.abs(sim.kinematics().u);
    const keel = depth + sim.cfg.hull.radius;
    const ahead =
      u > 1 &&
      (depth >= ASSIST.minDepth
        ? limits.some((x) => x.distance > 0 && depth - x.limit > ASSIST.climbRate * (x.distance / u))
        : limits.some((x) => x.distance > 0 && x.seabed - keel < ASSIST.surfaceKeel));
    const danger = ahead || this.turnsToLand();
    this.shoalDanger = danger;
    if (!danger) {
      if (sim.t - this.shoalSince > ASSIST.shoalRearm) this.shoalArmed = true;
      return;
    }
    this.shoalSince = sim.t;
    if (!this.shoalArmed) return;
    this.shoalArmed = false;
    const slow = ctrl.ap.speed && ctrl.setpoints.speed > ASSIST.shoalSpeed;
    const surface = depth < ASSIST.minDepth;
    // The crew's own speed (a boost for the planes or a depth change) is kept under the shoal speed by the
    // conn (`shoalAhead`): telling the player to slow down then was advice for something they do not handle.
    const what = slow
      ? T`Besättningen saktar in till ${ASSIST.shoalSpeed} knop.${surface ? T` Gir undan.` : ''}`
      : ctrl.ap.speed
        ? T`Besättningen håller farten under ${ASSIST.shoalSpeed} knop.${surface ? T` Gir undan.` : T` Gir undan eller gå upp.`}`
        : surface
          ? T`Sakta in och gir undan.`
          : T`Sakta in eller gå upp.`;
    ctrl.addLog(ahead ? T`Varning: grunt förut! ${what}` : T`Varning: land på den nya kursen! ${what}`, 'error', 'assist');
    if (slow) ctrl.submit({ kind: 'setSpeed', knots: ASSIST.shoalSpeed }, 'assist');
  }

  /**
   * Land ahead, or the crew still at its stop for it: the bow swings past the shore after a second or two of the
   * turn, and the boat runs on for a minute. With the way off (1 m/s) the whole look-ahead counts again.
   */
  private get wallStopping(): boolean {
    const { ap, setpoints, sim } = this.ctrl;
    return this.wallAhead || (sim.t - this.wallSince <= ASSIST.shoalRearm && ap.speed && setpoints.speed === 0 && Math.abs(sim.kinematics().u) > 1);
  }

  /**
   * The part of the look-ahead the boat will pass: up to the shore (no depth passes it, the crew stops
   * instead, `watchWall`), and while it stops for one, only its stopping distance (the ledge at the foot
   * of a fjord's side took the depth target to the surface although the boat stopped short of it).
   */
  private passable<T extends { distance: number; wall: boolean }>(all: T[]): T[] {
    const wallAt = all.findIndex((x) => x.wall);
    const before = wallAt < 0 ? all : all.slice(0, wallAt);
    if (!this.wallStopping) return before;
    const reach = ASSIST.wallTime * Math.abs(this.ctrl.sim.kinematics().u) + ASSIST.wallMargin;
    return before.filter((x) => x.distance <= reach);
  }

  /** Sea bed depth [m] that not even a surfaced boat passes (`ASSIST.surfaceKeel` under its keel). */
  private shoreDepth(): number {
    const sim = this.ctrl.sim;
    return SURFACED_DEPTH + sim.cfg.hull.radius + ASSIST.surfaceKeel;
  }

  /**
   * A shore ahead within the stopping distance (see `ASSIST.wallTime`): warns, and the crew stops with
   * full astern if it handles the speed. Once per approach (re-armed `shoalRearm` s after it is gone).
   */
  private watchWall(limits: { distance: number; limit: number; wall: boolean }[]): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    const u = Math.abs(sim.kinematics().u);
    const reach = ASSIST.wallTime * u + ASSIST.wallMargin;
    // Submerged and faster than the shoal speed: slowing to 4 knots is not enough there. On the surface
    // and slowly (piloting through a sound, where the shore is often ahead before a turn) the shoal watch's
    // slowing down does.
    this.wallAhead = u > 1 && this.wallWithin(limits, u, reach);
    // Stopped before the turn is done, the rudder only swings the stern sideways (into a fjord's side): midships.
    if (this.wallTurnTo !== null && (!ctrl.ap.heading || ctrl.setpoints.heading !== this.wallTurnTo)) this.wallTurnTo = null;
    if (this.wallTurnTo !== null && u < ASSIST.wallTurnSpeed && ctrl.ap.speed && ctrl.setpoints.speed === 0) {
      this.wallTurnTo = null;
      const here = Math.round(sim.kinematics().heading / (Math.PI / 180));
      ctrl.submit({ kind: 'setHeading', heading: ((here % 360) + 360) % 360 }, 'assist');
    }
    if (!this.wallAhead) {
      if (sim.t - this.wallSince > ASSIST.shoalRearm) this.wallArmed = true;
      return;
    }
    this.wallSince = sim.t;
    this.shoalSince = sim.t;
    if (!this.wallArmed) return;
    this.wallArmed = false;
    this.shoalArmed = false;
    // An ascent runs at its own speed over an ordered Stopp: it is stopped too (it ran aground at 4 knots).
    const crew = ctrl.ap.speed && (ctrl.setpoints.speed !== 0 || ctrl.ascent.active);
    const turn = ctrl.ap.heading ? this.turnAway(reach) : null;
    const turned = turn !== null ? T`Gir ${turn.side} mot djupare vatten, kurs ${String(turn.heading).padStart(3, '0')}°.` : ctrl.ap.heading ? T`Ingen plats att gira: ubåten stannar.` : T`Gir undan.`;
    // Already stopped for the same land at a lower speed (`watchLandClose`), and nowhere to turn: nothing new to say.
    const said = !crew && turn === null && ctrl.ap.speed && sim.t - this.landSince <= ASSIST.shoalRearm;
    if (!said) ctrl.addLog(T`Varning: land förut! ${crew ? T`Besättningen slår full back. ${turned}` : T`Full back. ${turned}`}`, 'error', 'assist');
    if (crew) ctrl.submit({ kind: 'setSpeed', knots: 0 }, 'assist');
    if (turn) ctrl.submit({ kind: 'setHeading', heading: turn.heading }, 'assist');
    this.wallTurnTo = turn?.heading ?? null;
  }

  /**
   * Land within `reach` [m] ahead for a boat going `u` [m/s]: submerged and faster than the shoal speed,
   * ground no depth passes (`wall`), and slower when it is within the stopping distance itself; and at any
   * speed submerged, ground it cannot climb over even at the
   * shoal speed (`climbRate`): at the end of a canyon the bottom rose 150 m, and slowed to 4 knots the
   * boat ran into it.
   */
  private wallWithin(limits: { distance: number; limit: number; wall: boolean }[], u: number, reach: number): boolean {
    const depth = this.ctrl.sim.y[2]!;
    // On the surface only faster than the shoal speed, and only the stopping distance itself, without the
    // margin for the look-ahead's step: 12 knots on the surface into the archipelago slowed to 4 and ran
    // aground at 4, but piloting through a sound at 4 knots the shore is often ahead before a turn.
    const close = Math.max(0, ASSIST.wallTime * u - ASSIST.wallTime * ASSIST.stopOffset) + ASSIST.bowAhead;
    const fast = u > (ASSIST.shoalSpeed + 1) * KNOT;
    if (depth < ASSIST.minDepth) return fast && limits.some((x) => x.distance > 0 && x.distance <= Math.min(reach, close) && x.wall);
    const shoal = ASSIST.shoalSpeed * KNOT;
    const unclimbable = (x: { distance: number; limit: number }) => depth - x.limit > ASSIST.climbRate * (x.distance / shoal) + ASSIST.keelMargin;
    // Land itself also slowly, within the stopping distance: at 4 knots at periscope depth the crew warned and
    // ran on into the shore (the depth limit ends at the land, `passable`, so nothing brought the boat up either).
    return limits.some((x) => x.distance > 0 && x.distance <= reach && (x.wall ? fast || x.distance <= close : unclimbable(x)));
  }

  /**
   * True if land is within the stopping distance at `knots` straight ahead (see `wallWithin`): the crew
   * does not run the engine up for the planes then (conn.ts), it drove a stopped boat into a sound's side.
   * Also while the crew works the boat off ground it drifts onto (`watchDrift`): its 2 knots ahead became 8 for
   * the depth change, into the wall on the other side.
   */
  landAheadAt(knots: number): boolean {
    if (this.driftOrder) return true;
    const u = knots * KNOT;
    const reach = ASSIST.wallTime * u + ASSIST.wallMargin;
    // Ahead, where that speed takes the boat: with sternway on the look went astern, and the 8 knots for a boat the
    // waves had lifted started towards a shore 190 m off the bow.
    return this.wallWithin(this.limitsAhead(reach, 0, 1), Math.max(u, (ASSIST.shoalSpeed + 1.01) * KNOT), reach);
  }

  /**
   * True if the water ahead, within the stopping distance for the way on (the shoal speed at least, as
   * `wallWithin` reckons it for land), is too shallow for the boat to go submerged in: kept at `HOVER.minDepth`
   * it would have less than half the keel margin under it. The way the crew keeps in a seaway to hold a depth
   * (`Conn.seawayHeld`) is not kept on into it: with the target taken to the surface and the main ballast full,
   * the boat went on at 4 knots between 4 and 9 m in a rough sea and struck a 12 m bank at 3,8 knots.
   */
  private tooShallowAhead(): boolean {
    const sim = this.ctrl.sim;
    const u = Math.max(Math.abs(sim.kinematics().u), ASSIST.shoalSpeed * KNOT);
    const reach = ASSIST.wallTime * (u - ASSIST.stopOffset) + ASSIST.bowAhead;
    const least = HOVER.minDepth + sim.cfg.hull.radius + ASSIST.keelMargin / 2;
    // In a turn to an ordered course, along that course: the bow sweeps past the bank the boat turns away from.
    const { ap, setpoints } = this.ctrl;
    const left = ap.heading ? ((((setpoints.heading * DEG - sim.kinematics().heading) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI : 0;
    const off = Math.abs(left) < ASSIST.turnFrom * DEG ? 0 : left;
    return this.limitsAhead(reach, off, 1).some((x) => x.distance <= reach && x.seabed < least);
  }

  /**
   * True when the crew does not go ahead (`knots` > 0) or astern (< 0): land dead that way within the short
   * stopping distance (`ASSIST.aheadSide`). The conn holds the speed at nothing then (`Conn.runSpeed`), the
   * crew's own speeds too. Not while the crew works the boat off ground it drifts onto (`watchDrift`, which
   * looks for itself), and only with the safety net.
   */
  landHolds(knots: number): boolean {
    if (knots === 0 || !this.ctrl.options.crew.safetyNet || this.driftOrder) return false;
    return knots > 0 ? this.landClose.ahead : this.landClose.astern;
  }

  /**
   * True when the crew goes ahead (`knots` > 0) or astern (< 0) at `ASSIST.aheadSlow` knots at most: land dead
   * that way, beyond where `landHolds` but within the stopping distance for the shoal speed.
   */
  landSlows(knots: number): boolean {
    if (knots === 0 || !this.ctrl.options.crew.safetyNet || this.driftOrder) return false;
    return knots > 0 ? this.landClose.aheadFar : this.landClose.asternFar;
  }

  /** The stopping distance of `ASSIST.aheadSide` [m] for the way on, `least` knots at least. */
  private landReach(least: number): number {
    const u = Math.abs(this.ctrl.sim.kinematics().u);
    return ASSIST.wallTime * Math.max(0, Math.max(u, least * KNOT) - ASSIST.stopOffset) + ASSIST.bowAhead;
  }

  /**
   * True if a boat lying stopped at (`n`, `e`) on the heading `a` [rad] is set by the current onto ground
   * shallower than `land` [m] within `ASSIST.driftTime` s: the bow, the middle and the stern are followed down
   * the current, as the drift watch looks (`watchDrift`). The crew does not stop dead up-current of a rock.
   */
  private setsOnto(n: number, e: number, a: number, land: number): boolean {
    const sim = this.ctrl.sim;
    const c = sim.currentAt([sim.y[0]!, sim.y[1]!, sim.y[2]!], false);
    const speed = Math.hypot(c[0], c[1]);
    if (speed === 0) return false;
    const range = speed * ASSIST.driftTime;
    const half = sim.cfg.hull.length / 2;
    for (const along of [0, half, -half]) {
      for (let d = ASSIST.driftStep; d <= range + 1e-9; d += ASSIST.driftStep) {
        const m = d / speed;
        if (sim.ground(n + along * Math.cos(a) + c[0] * m, e + along * Math.sin(a) + c[1] * m) < land) return true;
      }
    }
    return false;
  }

  /**
   * The set of the current per metre the boat goes through the water [m north, m east], at `u` [m/s] now: on the
   * way to a stop, or from rest, it goes at about half its speed (`ASSIST.setPace` m/s at least). Null without a current.
   */
  private setPerMetre(u: number): [number, number] | null {
    const sim = this.ctrl.sim;
    const c = sim.currentAt([sim.y[0]!, sim.y[1]!, sim.y[2]!], false);
    if (c[0] === 0 && c[1] === 0) return null;
    const pace = Math.max(u / 2, ASSIST.setPace);
    return [c[0] / pace, c[1] / pace];
  }

  /**
   * See `ASSIST.aheadSide`: how far off [m] the land is along the track ahead (`sign` 1) or astern (−1), slowly
   * or from rest, within the stopping distance for the shoal speed; `Infinity` without land there.
   */
  private landAlong(sign: 1 | -1): number {
    const sim = this.ctrl.sim;
    const k = sim.kinematics();
    const u = Math.abs(k.u);
    // Faster, and under water with way on, the crew stops with full astern and a turn (`watchWall`).
    if (u > (ASSIST.shoalSpeed + 1) * KNOT || (u > 1 && k.depth >= ASSIST.minDepth)) return Infinity;
    const close = this.landReach(ASSIST.shoalSpeed);
    // Going that way the track bends with the turn; from rest (or going the other way) it is straight.
    const bend = k.u * sign > 0.5 ? Math.max(-1 / ASSIST.aheadRadius, Math.min(1 / ASSIST.aheadRadius, k.r / u)) : 0;
    // The crew's own turn ends at the ordered course, and the track is straight from there: followed round for
    // good, it missed the land dead ahead on the new course until the turn was done, 60 m from it.
    const { ap, setpoints } = this.ctrl;
    const left = ap.heading ? ((((setpoints.heading * DEG - k.heading) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI : Infinity * Math.sign(bend);
    const most = bend * left > 0 ? Math.abs(left) : 0;
    // …which it eases into: the rate falls with what is left of the turn (as the heading autopilot steers).
    const turned = (d: number): number => (most === Infinity ? Math.abs(bend) * d : most === 0 ? 0 : most * (1 - Math.exp((-Math.abs(bend) * d) / most)));
    // Ground the keel as it lies now does not pass, and shallower than here (a boat lying in a shallow bay may leave it).
    const land = Math.min(Math.max(k.depth, SURFACED_DEPTH) + sim.cfg.hull.radius + ASSIST.surfaceKeel, sim.ground(sim.y[0]!, sim.y[1]!) - 1);
    const way = k.heading + (sign < 0 ? Math.PI : 0);
    let n = sim.y[0]!;
    let e = sim.y[1]!;
    // The track over the ground: the current sets the boat sideways on the way to its stop…
    const set = this.setPerMetre(u);
    const travel = close - ASSIST.bowAhead;
    // …and on from where it would lie if it stopped now (`setsOnto`), only with way on that way. To its stop the
    // boat runs straight on the way it goes through the water, not the way the bow points or turns: in a turn it
    // skids outwards (some 15° at 4 knots), and with the shaft astern the rudder no longer bends the track.
    const i = sign > 0 ? 0 : 1;
    this.landBySet[i] = false;
    let setAt = Infinity;
    if (set && k.u * sign > 0.5) {
      const stop = Math.max(0, ASSIST.stopTime * (u - ASSIST.stopFrom));
      const goes = k.heading + Math.atan2(k.v, k.u);
      if (this.setsOnto(n + stop * (Math.cos(goes) + set[0]), e + stop * (Math.sin(goes) + set[1]), k.heading, land)) setAt = stop;
    }
    const near = this.landReach(ASSIST.aheadCreep);
    // Such a place only counts where the crew has to stop anyway: land on the track within `setLook` m. A boat
    // that passes a skerry down the current under way is not stopped beside it (it was, and lay there needing
    // the drift watch, where it used to pass clear).
    const far = setAt < Infinity ? Math.max(close, ASSIST.setLook) : close;
    for (let d = ASSIST.aheadStep; d <= far + 1e-9; d += ASSIST.aheadStep) {
      const a = way + Math.sign(bend) * turned(d - ASSIST.aheadStep / 2);
      n += ASSIST.aheadStep * Math.cos(a);
      e += ASSIST.aheadStep * Math.sin(a);
      if (set && d <= travel + 1e-9) {
        n += ASSIST.aheadStep * set[0];
        e += ASSIST.aheadStep * set[1];
      }
      for (const off of [0, -ASSIST.aheadSide, ASSIST.aheadSide, -2 * ASSIST.aheadSide, 2 * ASSIST.aheadSide]) {
        if (sim.ground(n - off * Math.sin(a), e + off * Math.cos(a)) < land) {
          // Land dead ahead within the stopping distance is said as that, whatever the current does.
          if (d > close + 1e-9) {
            this.landBySet[i] = true;
            return setAt;
          }
          this.landBySet[i] = setAt < Infinity && d > near;
          return Math.min(d, setAt);
        }
      }
    }
    return Infinity;
  }

  /**
   * See `ASSIST.aheadSide`. A speed the crew holds towards land close ahead is refused: Stopp, and a line each
   * time (a new order on the same course after the crew's stop used to run the boat aground). A player handling
   * the speed is warned, once per approach.
   */
  private watchLandClose(): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    const ahead = this.landAlong(1);
    const astern = this.landAlong(-1);
    const near = this.landReach(ASSIST.aheadCreep);
    // Land close both ways (a pocket between rocks): the crew holds only the way with less room, where the other
    // has room for the bow and a glide (`bowAhead`). Aground, or just off the ground, it holds neither: refused
    // both ways, a boat set onto a rock by the current lay there for good, and without the expert mode the
    // player had no way to move it.
    const both = ahead <= near && astern <= near;
    const touched = sim.t - ctrl.lastGroundedAt < ASSIST.driftTime;
    const free = (way: number, other: number): boolean => both && (touched || (way > ASSIST.bowAhead && way >= other - ASSIST.aheadStep));
    this.landClose = {
      ahead: ahead <= near && !free(ahead, astern),
      astern: astern <= near && !free(astern, ahead),
      aheadFar: ahead < Infinity,
      asternFar: astern < Infinity,
    };
    const u = sim.kinematics().u;
    const ordered = ctrl.ap.speed ? Math.sign(ctrl.setpoints.speed) : 0;
    // The way it goes; from rest the way it is ordered to go.
    const way = Math.abs(u) > 0.5 ? Math.sign(u) : ordered;
    const blocked = way !== 0 && !this.wallAhead && this.landHolds(way);
    if (!blocked) {
      if (sim.t - this.landSince > ASSIST.shoalRearm) this.landArmed = true;
      return;
    }
    this.landSince = sim.t;
    const moving = Math.abs(u) > 0.5;
    if (ordered === way) {
      const bySet = moving && this.landBySet[way > 0 ? 0 : 1];
      ctrl.addLog(
        bySet
          ? way > 0
            ? T`Varning: strömmen sätter mot grund förut! Besättningen stoppar. Backa undan, eller gir i god tid.`
            : T`Varning: strömmen sätter mot grund akterut! Besättningen stoppar. Gå fram, eller gir i god tid.`
          : way > 0
          ? moving
            ? T`Varning: land rätt förut! Besättningen stoppar. Backa undan, eller gir i god tid.`
            : T`Land rätt förut inom stoppsträckan: besättningen går inte fram. Backa undan.`
          : moving
            ? T`Varning: land rätt akterut! Besättningen stoppar. Gå fram, eller gir i god tid.`
            : T`Land rätt akterut inom stoppsträckan: besättningen backar inte. Gå fram.`,
        'error',
        'assist',
      );
      ctrl.submit({ kind: 'setSpeed', knots: 0 }, 'assist');
      this.landArmed = false;
    } else if (!ctrl.ap.speed && moving && this.landArmed) {
      this.landArmed = false;
      ctrl.addLog(way > 0 ? T`Varning: land rätt förut! Stoppa eller backa.` : T`Varning: land rätt akterut! Stoppa eller gå fram.`, 'error', 'assist');
    }
  }

  /**
   * The side with the deeper water `ASSIST.wallTurn` off the way the boat goes (the bow, or the stern when
   * it backs, as `limitsAhead`), at `reach` [m] (the shallowest point on each line), and the course that way
   * [deg]; null if neither is deeper than straight on.
   */
  private turnAway(reach: number): { side: string; heading: number } | null {
    const sim = this.ctrl.sim;
    const k = sim.kinematics();
    const n = sim.y[0]!;
    const e = sim.y[1]!;
    const dir = k.u < -0.2 ? -1 : 1;
    // Backing, a new heading turns the stern the same way as the bow: heading + π + off is where it goes.
    const way = k.heading + (dir < 0 ? Math.PI : 0);
    const shallowest = (off: number): number => {
      let m = Infinity;
      for (let d = ASSIST.lookAheadStep; d <= reach + 1e-9; d += ASSIST.lookAheadStep) {
        m = Math.min(m, sim.ground(n + d * Math.cos(way + off), e + d * Math.sin(way + off)));
      }
      return m;
    };
    // A turn swings the trailing end the other way: going ahead, towards a fjord's side close aboard it ran the
    // stern into it. Backing, the bow trails and swings towards the side the heading turns to.
    const keel = sim.y[2]! + sim.cfg.hull.radius;
    const half = sim.cfg.hull.length / 2;
    const swingFree = (toStarboard: boolean): boolean => {
      const side = (toStarboard ? -1 : 1) * dir * (sim.cfg.hull.radius + ASSIST.sternSwing);
      for (let x = dir > 0 ? -half : 0; x <= (dir > 0 ? 0 : half); x += 10) {
        const seabed = sim.ground(n + x * Math.cos(k.heading) - side * Math.sin(k.heading), e + x * Math.sin(k.heading) + side * Math.cos(k.heading));
        if (seabed - keel < ASSIST.keelMargin / 2) return false;
      }
      return true;
    };
    const turn = ASSIST.wallTurn * (Math.PI / 180);
    // …and the leading end sweeps the sector between the present course and the new one while the boat runs
    // on to its stop: an islet there, between the two lines looked along, was not seen, and the turn put the
    // bow on it at 3,9 knots where the same stop with the rudder midships came clear.
    const shore = this.shoreDepth();
    const submerged = sim.y[2]! >= ASSIST.minDepth;
    const stop = Math.max(0, ASSIST.wallTime * (Math.abs(k.u) - ASSIST.stopOffset)) + ASSIST.bowAhead;
    const sectorFree = (sign: number): boolean => {
      const ray = ASSIST.sweepRay * (Math.PI / 180);
      for (let off = ray; off <= turn + 1e-9; off += ray) {
        for (let d = ASSIST.sweepStep; d <= stop + 1e-9; d += ASSIST.sweepStep) {
          const seabed = sim.ground(n + d * Math.cos(way + sign * off), e + d * Math.sin(way + sign * off));
          if (submerged ? seabed - keel < ASSIST.keelMargin / 2 : seabed < shore) return false;
        }
      }
      return true;
    };
    const ahead = shallowest(0);
    const port = swingFree(false) && sectorFree(-1) ? shallowest(-turn) : -Infinity;
    const starboard = swingFree(true) && sectorFree(1) ? shallowest(turn) : -Infinity;
    if (Math.max(port, starboard) <= ahead) return null;
    const right = starboard >= port;
    const deg = Math.round(k.heading / (Math.PI / 180) + (right ? 1 : -1) * ASSIST.wallTurn);
    return { side: right ? T`styrbord` : T`babord`, heading: ((deg % 360) + 360) % 360 };
  }

  /**
   * How far [m] the water is clear for the boat to go ahead (`sign` 1) or astern (−1), up to `reach`: from
   * the end that leads, keeping `ASSIST.driftClear` m beyond it free, along the centre line and `driftSide` m
   * to each side of it; free means no less than half `keelMargin` under the keel (under water), or no shore (on the surface).
   */
  private clearDistance(sign: number, depth: number, reach: number): number {
    const sim = this.ctrl.sim;
    const heading = sim.kinematics().heading + (sign < 0 ? Math.PI : 0);
    const keel = depth + sim.cfg.hull.radius;
    const shore = this.shoreDepth();
    const from = sim.cfg.hull.length / 2;
    const c = Math.cos(heading);
    const sn = Math.sin(heading);
    for (let d = 0; d <= reach + ASSIST.driftClear + 1e-9; d += 10) {
      for (const off of [0, -ASSIST.driftSide, ASSIST.driftSide]) {
        const r = from + d;
        const seabed = sim.ground(sim.y[0]! + r * c - off * sn, sim.y[1]! + r * sn + off * c);
        if (depth >= ASSIST.minDepth ? seabed - keel < ASSIST.keelMargin / 2 : seabed < shore) return Math.max(0, d - ASSIST.driftClear);
      }
    }
    return reach;
  }

  /**
   * For how long [s] the boat, worked ahead (`sign` 1) or astern (−1) by the drift watch, stays clear of the
   * ground on its track over the ground; `Infinity` when it stays clear all the way: it gathers way slowly
   * (`ASSIST.escapeAccel`) while it is set as it drifts now (`set`, m/s north and east), runs `driftAway` s,
   * glides to a stop and then lies there, still setting, for `escapeLie` s. The whole hull is looked at,
   * `driftSide` m to each side, but for the parts of it that lie over such ground already (they tell nothing
   * of the way out). Along the centre line alone the crew went ahead for a minute towards the skerry the
   * current then set it onto, and backed past a rock abeam that the set carried the hull into.
   */
  private escapeClear(sign: number, depth: number, set: readonly [number, number]): number {
    const sim = this.ctrl.sim;
    const heading = sim.kinematics().heading;
    const c = Math.cos(heading);
    const sn = Math.sin(heading);
    const keel = depth + sim.cfg.hull.radius;
    const shore = this.shoreDepth();
    const half = sim.cfg.hull.length / 2;
    const v = ASSIST.driftStem * KNOT;
    const tUp = v / ASSIST.escapeAccel;
    // The way comes off faster from headway (the shaft reverses fast for a stop from ahead) than from sternway.
    const brake = (v * v) / (2 * ASSIST.escapeGlide[sign > 0 ? 0 : 1]!);
    // The distance made good through the water after `t` s: gathering way, running, gliding to a stop.
    const run = (t: number): number => {
      const on = Math.min(t, ASSIST.driftAway);
      const made = on < tUp ? 0.5 * ASSIST.escapeAccel * on * on : 0.5 * v * tUp + v * (on - tUp);
      const vEnd = Math.min(v, ASSIST.escapeAccel * ASSIST.driftAway);
      const off = Math.min(Math.max(0, t - ASSIST.driftAway), vEnd / brake);
      return made + vEnd * off - 0.5 * brake * off * off;
    };
    const foul = (n: number, e: number): boolean => {
      const seabed = sim.ground(n, e);
      return depth >= ASSIST.minDepth ? seabed - keel < ASSIST.keelMargin / 2 : seabed < shore;
    };
    const points: [number, number][] = [];
    for (let along = -half; along <= half + 1e-9; along += half / 2) {
      for (const off of [0, -ASSIST.driftSide, ASSIST.driftSide]) {
        const p: [number, number] = [along * c - off * sn, along * sn + off * c];
        if (!foul(sim.y[0]! + p[0], sim.y[1]! + p[1])) points.push(p);
      }
    }
    const end = ASSIST.driftAway + v / brake + ASSIST.escapeLie;
    for (let t = ASSIST.escapeStep; t <= end + 1e-9; t += ASSIST.escapeStep) {
      const d = sign * run(t);
      const n = sim.y[0]! + d * c + set[0] * t;
      const e = sim.y[1]! + d * sn + set[1] * t;
      if (points.some((p) => foul(n + p[0], e + p[1]))) return t;
    }
    return Infinity;
  }

  /** See `ASSIST.driftSpeed`. Once per drift (re-armed `shoalRearm` s after the danger is gone). */
  /**
   * The deepest target, in whole tens of metres, that clears the ground `lookAhead` m along the course `cog` [rad]; a
   * shore, which no depth clears, is left out.
   */
  private overDrift(cog: number): number {
    const sim = this.ctrl.sim;
    let least = Infinity;
    for (let d = 0; d <= ASSIST.lookAhead; d += ASSIST.lookAheadStep / 2) {
      const seabed = sim.ground(sim.y[0]! + d * Math.cos(cog), sim.y[1]! + d * Math.sin(cog));
      if (seabed >= this.shoreDepth()) least = Math.min(least, seabed);
    }
    return Math.max(0, 10 * Math.floor((least - sim.cfg.hull.radius - ASSIST.keelMargin) / 10));
  }

  /**
   * The depth limit from the ground the boat drifts onto, kept while the crew works its way off and `driftHold` s
   * after. The limit ahead came and went as the boat swung, the target went back down each time, and the boat never
   * got up over the wall it drifted onto (Kanjonen without orders).
   */
  private driftLimit(): number {
    const held = this.driftOrder !== null || this.ctrl.sim.t - this.driftClears.at <= ASSIST.driftHold;
    return held ? this.driftClears.limit : Infinity;
  }

  /** An attempt to work the boat off, ended at `endedAt` [s], ended in a grounding: the next comes `driftRetry` s on. */
  private attemptTouched(endedAt: number): void {
    const sim = this.ctrl.sim;
    this.driftTries++;
    if (this.driftAttempt) this.driftAttempt.ran = endedAt - this.driftAttempt.at;
    this.driftStopAt = -Infinity;
    this.driftArmed = false;
    this.driftBlocked = true;
    this.driftRetryAt = sim.t + ASSIST.driftRetry;
  }

  private forgetTries(): void {
    this.driftTries = 0;
    this.driftSpent = false;
  }

  /**
   * A depth order (also "Håll kurs och djup"): the target the safety net limited is forgotten. Seen only on the
   * target differing from the limit, an order for the limited depth itself left it, and the boat went back down
   * to the old target when the water deepened.
   */
  onDepthOrder(): void {
    this.limitedFrom = null;
  }

  /**
   * The player gave a course, a speed or a depth, or took the shaft (`Conn.onPlayerOrder`). After the crew has said
   * that it cannot get the boat clear of the ground it drifts onto, that is the answer it asked for: the drift
   * watch starts afresh. Left spent, it said nothing more however the order turned out: with the engine that held
   * the boat stopped by the player, it was ashore at 2 knots two minutes later without a word.
   */
  onPlayerOrder(): void {
    if (!this.driftSpent) return;
    this.forgetTries();
    this.driftArmed = true;
    this.driftBlocked = false;
  }

  /**
   * How far off [m] the ground the boat drifts onto is along the course `cog` [rad], from the middle, the bow and
   * the stern as the drift watch looks, every `ASSIST.driftFine` m out to `reach`; `Infinity` with none there.
   */
  private groundAlong(cog: number, reach: number, depth: number): number {
    const sim = this.ctrl.sim;
    const heading = sim.kinematics().heading;
    const keel = depth + sim.cfg.hull.radius;
    const shore = this.shoreDepth();
    const half = sim.cfg.hull.length / 2;
    for (let d = ASSIST.driftFine; d <= reach + 1e-9; d += ASSIST.driftFine) {
      for (const along of [0, half, -half]) {
        const seabed = sim.ground(sim.y[0]! + along * Math.cos(heading) + d * Math.cos(cog), sim.y[1]! + along * Math.sin(heading) + d * Math.sin(cog));
        if (depth >= ASSIST.minDepth ? seabed - keel < ASSIST.keelMargin / 2 : seabed < shore) return d;
      }
    }
    return Infinity;
  }

  /**
   * False when the last attempt to work the boat off (`driftAttempt`), ended by a grounding, left it nearer the
   * ground it was drifting onto than it was when the attempt started, measured along the drift as it was then.
   * An attempt cut short before the boat could have made its way back (`ASSIST.driftBack`) tells nothing of
   * that, and does not end the attempts (their number does, `ASSIST.driftTries`).
   */
  private driftProgress(depth: number): boolean {
    const a = this.driftAttempt;
    if (!a || a.ground === Infinity || a.ran < ASSIST.driftBack * a.set) return true;
    return this.groundAlong(a.cog, a.ground, depth) === Infinity;
  }

  private watchDrift(depth: number): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    const k = sim.kinematics();
    const o = this.driftOrder;
    if (o && (!ctrl.ap.speed || ctrl.setpoints.speed !== o.knots)) {
      this.driftOrder = null; // a new speed order
      // The crew's own stop when the boat touched the ground on the way off: it tries again shortly, the way that
      // is clear then. Left stopped it lay on the ground it drifted onto, with the watch spent.
      // As long as there is a way that is clear and the attempts help, three in a row at most (below).
      if (ctrl.ap.speed && ctrl.setpoints.speed === 0 && sim.t - ctrl.lastGroundedAt < ASSIST.driftRetry) this.attemptTouched(sim.t);
    } else if (!o && sim.t - this.driftStopAt < ASSIST.driftRetry && ctrl.lastGroundedAt >= this.driftStopAt) {
      // …and the same when it touches just after the crew's own stop on the way off, gliding on.
      this.attemptTouched(this.driftStopAt);
    } else if (o && sim.t - o.lastCheck >= 1) {
      // Going ahead or astern away from the drift: stop before the end that leads meets ground.
      o.lastCheck = sim.t;
      if (this.clearDistance(Math.sign(o.knots), depth, ASSIST.driftStop) < ASSIST.driftStop) {
        this.driftOrder = null;
        this.driftArmed = true;
        this.driftSince = sim.t;
        this.driftStopAt = sim.t;
        ctrl.addLog(T`Grund ${o.knots < 0 ? T`akter` : T`för`} om ubåten. Stopp i maskin.`, 'error', 'assist');
        ctrl.submit({ kind: 'setSpeed', knots: 0 }, 'assist');
        return;
      }
      // …and when the ground it was drifting onto is far enough off, or the time is up and it has at least come
      // further from it (it goes again when it has drifted back). With the time up and the boat no further off,
      // the engine is all that holds it: stopped there against a current of 1 m/s it was ashore two minutes
      // later at 2 knots, where the 2 knots astern let it close at 0,07 m/s. The crew says, once, that it does
      // not get the boat clear, and keeps the engine going.
      const a = this.driftAttempt;
      const free = !a || this.groundAlong(a.cog, ASSIST.driftFree * a.look, depth) === Infinity;
      if (free || (!o.late && sim.t - o.at >= ASSIST.driftAwayMost)) {
        if (a) a.ran = sim.t - a.at;
        if (free || this.driftProgress(depth)) {
          this.driftOrder = null;
          this.driftArmed = true;
          this.driftStopAt = sim.t;
          if (free) ctrl.addLog(T`Ubåten är fri från grundet. Stopp i maskin.`, 'info', 'assist');
          ctrl.submit({ kind: 'setSpeed', knots: 0 }, 'assist');
          return;
        }
        o.late = true;
        this.driftSpent = true;
        const drift = String(Math.round(a!.cog / (Math.PI / 180)) % 360).padStart(3, '0');
        ctrl.addLog(T`Varning: besättningen får inte ubåten fri från grundet i ${drift}°. Ge själv fart och kurs bort från det.`, 'error', 'assist');
      }
    }
    if (Math.abs(k.u) > ASSIST.driftSpeed) {
      if (sim.t - this.driftSince > ASSIST.shoalRearm) this.driftArmed = true;
      return;
    }
    // Still stopping (full back for land ahead): the boat's own way, not the drift. Decide once it is off.
    // The same while the crew eases the last of the way off (`Conn.crashStopping`, down to `CONN.stopEnd`).
    if ((Math.abs(k.u) > ASSIST.wallTurnSpeed || ctrl.conn.crashStopping) && !o) return;
    const t = sim.telemetry();
    const sog = t.speedOverGround;
    const touchedLately = sim.t - ctrl.lastGroundedAt < ASSIST.driftTime;
    let danger = false;
    if (sog > 0.05 && !t.grounded) {
      const range = Math.max(ASSIST.driftLook, sog * ASSIST.driftTime);
      const keel = depth + sim.cfg.hull.radius;
      // From the middle, the bow and the stern, every `driftStep` m: the boat mostly drifts sideways, and along
      // one line from the middle every 25 m a rock 20 m off was not seen (aground at 0,2 knots without a word).
      const half = sim.cfg.hull.length / 2;
      for (const along of [0, half, -half]) {
        const n0 = sim.y[0]! + along * Math.cos(k.heading);
        const e0 = sim.y[1]! + along * Math.sin(k.heading);
        for (let d = ASSIST.driftStep; d <= range + 1e-9 && !danger; d += ASSIST.driftStep) {
          const seabed = sim.ground(n0 + d * Math.cos(t.courseOverGround), e0 + d * Math.sin(t.courseOverGround));
          // Under water: less than the keel margin under the keel there; on the surface: the shore.
          danger = depth >= ASSIST.minDepth ? seabed - keel < ASSIST.keelMargin / 2 : seabed < this.shoreDepth();
        }
      }
    }
    if (!danger) {
      if (sim.t - this.driftSince > ASSIST.shoalRearm) {
        this.driftArmed = true;
        this.driftBlocked = false;
        if (!touchedLately) this.forgetTries();
      }
      return;
    }
    this.driftSince = sim.t;
    if (depth >= ASSIST.minDepth) this.driftClears = { limit: Math.min(this.driftLimit(), this.overDrift(t.courseOverGround)), at: sim.t };
    if (!this.driftArmed && !(this.driftBlocked && !o && sim.t >= this.driftRetryAt)) return;
    // The crew's own way off the ground, which it watches every second (above): not a drift to warn of.
    if (o) return;
    const drift = String(Math.round(t.courseOverGround / (Math.PI / 180)) % 360).padStart(3, '0');
    // Given up (below): nothing more until the danger has been gone for `shoalRearm` s (above), or the player
    // gives an order (`onPlayerOrder`).
    if (this.driftSpent) return;
    if (this.driftTries > 0) {
      if (sim.t < this.driftRetryAt) return;
      // A new attempt only while they help, and not for ever: where the boat touches time after time there is no
      // room to work it off, and every touch can hole it.
      if (this.driftTries >= ASSIST.driftTries || !this.driftProgress(depth)) {
        this.driftSpent = true;
        this.driftArmed = false;
        this.driftBlocked = false;
        ctrl.addLog(T`Varning: besättningen får inte ubåten fri från grundet i ${drift}°. Ge själv fart och kurs bort från det.`, 'error', 'assist');
        return;
      }
    }
    this.driftArmed = false;
    const stopped = ctrl.ap.speed && ctrl.setpoints.speed >= 0 && ctrl.setpoints.speed <= HOVER.maxOrderedSpeed;
    if (stopped) {
      // Ahead or astern, away from the ground it drifts onto, without turning: turned into the current in a
      // narrow sound the boat swept onto the other shore.
      // The way it goes must be clear itself: astern into a wall the boat ran aground at 0.8 knots (Kanjonen).
      const rel = Math.cos(t.courseOverGround - k.heading);
      const away = rel > 0 ? -1 : 1;
      const reach = ASSIST.driftStem * KNOT * ASSIST.driftAway;
      const awayClear = this.clearDistance(away, depth, reach);
      // Towards the drift only when it drifts mostly sideways; the other way only as far as it is clear.
      const otherClear = Math.abs(rel) < 0.7 ? this.clearDistance(-away, depth, reach) : 0;
      const awayOpen = awayClear >= Math.min(reach, ASSIST.driftMinClear);
      const otherOpen = otherClear >= ASSIST.driftMinClear;
      // …and along the track over the ground, the boat set all the while as it drifts now (`escapeClear`): the
      // way that stays clear. Where neither does, the one that stays clear longest: lying still is known to end
      // on the ground (refused both ways, a boat the crew used to back clear drifted aground at 0,2 knots).
      const set: [number, number] = [sog * Math.cos(t.courseOverGround), sog * Math.sin(t.courseOverGround)];
      const awayFor = awayOpen ? this.escapeClear(away, depth, set) : 0;
      const otherFor = otherOpen ? this.escapeClear(-away, depth, set) : 0;
      const dir = !awayOpen ? (otherOpen ? -away : 0) : !otherOpen ? away : awayFor !== otherFor ? (awayFor > otherFor ? away : -away) : awayClear >= otherClear ? away : -away;
      if (dir === 0) {
        // Looks again shortly: the drift turns as the way comes off. The warning only once.
        if (!this.driftBlocked) ctrl.addLog(T`Varning: ubåten driver mot grundet i ${drift}°, och det är grunt både för och akter. Gir eller gå upp.`, 'error', 'assist');
        this.driftBlocked = true;
        this.driftRetryAt = sim.t + ASSIST.driftRetry;
        return;
      }
      this.driftBlocked = false;
      const knots = dir * ASSIST.driftStem;
      ctrl.addLog(T`Varning: ubåten driver mot grundet i ${drift}°. Besättningen går ${knots < 0 ? T`back` : T`fram`} ${ASSIST.driftStem} knop.`, 'error', 'assist');
      ctrl.submit({ kind: 'setSpeed', knots }, 'assist');
      this.driftOrder = { knots, at: sim.t, lastCheck: sim.t, late: false };
      const look = Math.max(ASSIST.driftLook, sog * ASSIST.driftTime);
      this.driftAttempt = { cog: t.courseOverGround, set: sog, look, ground: this.groundAlong(t.courseOverGround, look, depth), at: sim.t, ran: 0 };
    } else {
      ctrl.addLog(T`Varning: ubåten driver mot grundet i ${drift}°. Ge fart bort från det.`, 'error', 'assist');
    }
  }

  /** Ground ahead now or less than `shoalRearm` s ago: the crew keeps under `shoalSpeed` (conn.ts). */
  get shoalAhead(): boolean {
    return this.ctrl.sim.t - this.shoalSince <= ASSIST.shoalRearm;
  }

  private safetyNet(depth: number, depthRate: number): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;

    // Emergency blow.
    if (depth < ASSIST.blowRearmDepth) this.blowArmed = true;
    const tooDeep = depth > ASSIST.blowFraction * ASSIST.crushDepth;
    const sinking = depth > ASSIST.sinkDepth && depthRate > ASSIST.sinkRate;
    if (this.blowArmed && (tooDeep || sinking)) {
      this.blowArmed = false;
      ctrl.addLog(T`Assistent: nödblåsning! Ubåten närmar sig krossdjupet.`, 'error', 'assist');
      ctrl.submit({ kind: 'surface' }, 'assist');
    }

    // Shallow water: keep the depth setpoint off the bottom, and warn of ground rising ahead.
    const all = this.limitsAhead();
    this.watchWall(all);
    this.watchLandClose();
    this.watchShoal(all, depth);
    this.watchDrift(depth);
    // Only where there are waves: without them the crew keeps no way of its own in a seaway.
    if (sim.waves.length > 0) {
      const land = this.wallAhead || this.landClose.ahead || this.landClose.aheadFar || this.landAheadAt(ASSIST.shoalSpeed);
      this.seawayShoal = !land && this.tooShallowAhead();
      this.seawayLand = land || this.seawayShoal;
    }
    // A target from before the net was on, or from "Håll kurs och djup" below it: the net blows at 255 m.
    if (ctrl.ap.depth && ctrl.setpoints.depth > MAX_DIVE_DEPTH) {
      ctrl.setpoints.depth = MAX_DIVE_DEPTH;
      this.limitedFrom = null;
      ctrl.addLog(MAX_DIVE_TEXT, 'info', 'assist');
    }
    const limit = this.passable(all).reduce((m, x) => Math.min(m, x.limit), this.driftLimit());
    if (this.limitedFrom !== null && (!ctrl.ap.depth || ctrl.setpoints.depth !== this.limitedTo)) this.limitedFrom = null;
    if (ctrl.ap.depth && ctrl.setpoints.depth > limit) {
      if (this.limitedFrom === null) this.limitUnsaid = false;
      this.limitedFrom ??= ctrl.setpoints.depth;
      this.limitedTo = limit;
      ctrl.setpoints.depth = limit;
      // Surfaced (or aiming for the surface) the limit changes nothing worth a line.
      // Submerged, a limit up to the surface says so too: the target went to 0 m without a word.
      // Stopping for land the target is given back at once (below), and the limit comes and goes as the turning
      // bow's look-ahead sweeps the slope: one that comes back within `restoreTime` is not said again, nor its
      // giving back (thirteen lines in a minute, "måste upp till ytan" and "tillbaka till 100 m" a second apart).
      if (!this.limiting && limit >= DIVE_LIMIT_NOTICE) {
        if (this.wallStopping && sim.t - this.restoredAt < ASSIST.restoreTime) this.limitUnsaid = true;
        else {
          this.limitUnsaid = false;
          ctrl.addLog(T`Assistent: grunt vatten, djupet begränsas till ${limit} m.`, 'info', 'assist');
        }
      } else if (!this.limiting && depth >= ASSIST.minDepth) {
        if (this.wallStopping && sim.t - this.upSaidAt < ASSIST.restoreTime) this.limitUnsaid = true;
        else {
          this.limitUnsaid = false;
          this.upSaidAt = sim.t;
          ctrl.addLog(T`Assistent: grunt vatten, ubåten måste upp till ${limit < 1 ? T`ytan` : T`${limit} m`}.`, 'error', 'assist');
        }
      }
      this.limiting = true;
    } else if (!ctrl.ap.depth || ctrl.setpoints.depth < limit - 5) {
      this.limiting = false;
    }
    // Deeper water again: back towards the ordered depth, as deep as the limit allows. Not once the main
    // ballast is blown or blowing (a new order dives again). While it stops for land at once: what it passes only
    // shrinks, and waiting took the sail out of the water for a shoal it never reached.
    const from = this.limitedFrom;
    const deeper = from !== null && ctrl.setpoints.depth < limit - ASSIST.restoreMargin;
    this.deeperSince = deeper ? (this.deeperSince ?? sim.t) : null;
    if (from !== null && this.deeperSince !== null && (this.wallStopping || sim.t - this.deeperSince >= ASSIST.restoreTime)) {
      this.deeperSince = null;
      if (ctrl.mainBallastEmpty() || sim.tanks.some((t) => t.blowOpen)) {
        this.limitedFrom = null;
      } else {
        const back = Math.min(from, limit);
        ctrl.setpoints.depth = back;
        this.limitedTo = back;
        // The depth integral grew while the target moved down in steps: 5 m past 250 m, and the safety net blew.
        ctrl.resetDepthLoops();
        if (back === from) {
          this.limitedFrom = null;
          this.restoredAt = sim.t;
          if (!this.limitUnsaid) ctrl.addLog(T`Assistent: djupare vatten, tillbaka till ${back} m.`, 'info', 'assist');
        }
      }
    }

    // Keel warning.
    const underKeel = sim.leastUnderKeel();
    if (this.keelArmed && underKeel < ASSIST.keelWarn) {
      this.keelArmed = false;
      ctrl.addLog(T`Varning: ${Math.max(0, Math.round(underKeel))} m under köl.`, 'error', 'assist');
    } else if (underKeel > ASSIST.keelRearm) {
      this.keelArmed = true;
    }
  }

  /**
   * Compensates ahead of a depth change, as a trimming officer does who knows the water: the hull is
   * squeezed deeper down (heavier) and the water is denser below a layer (lighter). The change from
   * `from` to `to` [m] is pumped at once (`ASSIST.anticipateFraction` of it), on top of any compensation
   * under way, so the boat arrives nearly neutral instead of hanging under or over the layer for minutes.
   * Only while the crew handles the trim, submerged with flooded main ballast and way on (hovering
   * compensates by itself).
   */
  anticipate(from: number, to: number): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    if (!ctrl.options.crew.trim || this.hover.wanted() || (ctrl.ap.speed && ctrl.setpoints.speed <= HOVER.maxOrderedSpeed)) return;
    if (from < ASSIST.minDepth || to < ASSIST.minDepth) return;
    const t = sim.telemetry();
    if (t.submergedFraction < 0.999 || t.grounded || !t.tanks.every((x) => x.kind !== 'mainBallast' || (x.fill > 0.98 && !x.blowOpen))) return;
    const heavier = sim.heavinessChange(from, to) * ASSIST.anticipateFraction;
    if (Math.abs(heavier) < ASSIST.anticipateMinKg) return;
    // Heavier there → pump out now. Compensating water has surface density.
    const litres = Math.round((-heavier / (sim.water.rhoSurface / 1000) + sim.compRemaining * 1000) / 10) * 10;
    const most = ASSIST.anticipateMaxLitres;
    const portion = Math.max(-most, Math.min(most, litres));
    if (portion === 0) return;
    ctrl.addLog(T`Trimmet förbereds för ${Math.round(to)} m: ${heavier > 0 ? T`tyngre` : T`lättare`} där.`, 'info', 'assist');
    this.onTheWayAt = sim.t;
    ctrl.submit({ kind: 'compensate', litres: portion }, 'assist');
    this.compIdleSince = sim.t;
    this.netFiltered = null;
  }

  /**
   * A dive prepared by `watchDive` is still on its way to the hovering: ends once the crew hovers, or when
   * a speed is ordered (the crew's) or the shaft turns (the player's).
   */
  private divingToStop(): boolean {
    if (!this.diveToStop) return false;
    const ctrl = this.ctrl;
    const stopped = ctrl.ap.speed ? ctrl.setpoints.speed >= 0 && ctrl.setpoints.speed <= HOVER.maxOrderedSpeed : Math.abs(ctrl.manual.rpm) < 1;
    if (this.hover.active || !stopped || ctrl.mainBallastEmpty()) this.diveToStop = false;
    return this.diveToStop;
  }

  /**
   * A dive from the surface that ends stopped (the crew holds the speed at no more than
   * `HOVER.maxOrderedSpeed`, or the player has the shaft stopped): once the main ballast floods, the
   * crew pumps out what the boat would be too heavy at the target (`Simulation.heavinessAt`), less
   * `ASSIST.diveHeavy`. Without it the boat came down 600 kg heavy, the hovering began at 8 m with the
   * boat already sinking, and the 6 l/s pump could not stop it before 25 m (periscope depth in the Baltic).
   * Once per dive; armed again on the surface with the main ballast empty.
   */
  private watchDive(depth: number): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    if (ctrl.mainBallastEmpty()) {
      this.divePrepared = false;
      return;
    }
    if (this.divePrepared || depth >= ASSIST.minDepth || !ctrl.ap.depth) return;
    const flooding = sim.tanks.some((t) => t.ventOpen);
    const goal = ctrl.setpoints.depth;
    if (!flooding || goal < HOVER.minDepth) return;
    const stopped = ctrl.ap.speed
      ? ctrl.setpoints.speed >= 0 && ctrl.setpoints.speed <= HOVER.maxOrderedSpeed
      : Math.abs(ctrl.manual.rpm) < 1 && Math.abs(sim.kinematics().u) < HOVER.startSpeed;
    if (!stopped) return;
    this.divePrepared = true;
    this.diveToStop = sim.sea.hs >= ASSIST.diveHeavySea;
    const heavy = sim.heavinessAt(goal) - ASSIST.diveHeavy;
    if (Math.abs(heavy) < ASSIST.diveMinKg && sim.compRemaining === 0) return;
    // Heavy → pump out. Compensating water has surface density. `heavinessAt` sees the water in the tanks now,
    // and the order replaces any still to be pumped: adding that counted it twice.
    const litres = Math.round(-heavy / (sim.water.rhoSurface / 1000) / 10) * 10;
    const most = ASSIST.anticipateMaxLitres;
    const portion = Math.max(-most, Math.min(most, litres));
    // Nothing more wanted, but a transfer still under way: the order of 0 l stops it.
    if (portion === 0 && sim.compRemaining === 0) return;
    ctrl.addLog(T`Trimmet förbereds för att stå still på ${Math.round(goal)} m.`, 'info', 'assist');
    ctrl.submit({ kind: 'compensate', litres: portion }, 'assist');
    this.compIdleSince = sim.t;
    this.netFiltered = null;
  }

  /**
   * On the way through a large depth change with way on, every `ASSIST.onTheWayInterval` s: the crew
   * pumps for how heavy the boat will be at the target as it is now (`Simulation.heavinessAt`, which sees
   * the layers passed on the way and what the planes carry), `anticipateFraction` of it. `anticipate` at
   * the order knew only the start and the target: 13 → 250 m on the Atlantic was +64 kg, under its limit,
   * and the boat came down through the thermocline 260 kg light. Returns true while it is in charge (the
   * ordinary compensation waits for a steady boat anyway).
   */
  private compensateOnTheWay(): boolean {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    if (!ctrl.ap.depth || this.hover.active) return false;
    const k = sim.kinematics();
    const goal = ctrl.conn.depthGoal;
    // Over rising ground the safety net lifts the target a few metres at a time, never `onTheWayLeft` above the
    // boat, and the boat is never steady for the ordinary compensation: on the West Coast it climbed 30 m through
    // the halocline, 500 kg heavier, without a litre pumped. Stopped for the land at the end of the slope it then
    // sank to the bottom 7 m below before the pump had it neutral.
    const climbing = this.limitedFrom !== null && goal < k.depth;
    const left = climbing ? ASSIST.onTheWayClimb : ASSIST.onTheWayLeft;
    if (k.u < ASSIST.onTheWaySpeed || Math.abs(goal - k.depth) < left || k.depth < ASSIST.minDepth || goal < ASSIST.minDepth) return false;
    // On the way there: not a boat sinking away from its target ("Nödblåsning", where the player must act).
    if ((goal - k.depth) * k.depthRate <= 0) return false;
    if (!ctrl.mainBallastFull()) return false;
    if (sim.t - this.onTheWayAt < ASSIST.onTheWayInterval) return true;
    this.onTheWayAt = sim.t;
    // A new order replaces the one under way: what is still wanted, against what is still to be pumped.
    const heavy = sim.heavinessAt(goal) * ASSIST.anticipateFraction;
    const litres = Math.round(-heavy / (sim.water.rhoSurface / 1000) / 10) * 10;
    const wanted = litres;
    const pending = sim.compRemaining * 1000;
    if (Math.abs(wanted - pending) <= ASSIST.onTheWayDeadband || (pending === 0 && Math.abs(heavy) < ASSIST.anticipateMinKg)) return true;
    ctrl.submit({ kind: 'compensate', litres: wanted }, 'assist');
    this.compIdleSince = sim.t;
    return true;
  }

  /**
   * The net buoyancy [kg, positive light] to aim for: neutral, except slowly (under `slowSpeed`) and off the
   * depth target by more than `slowBand`, where the stern planes are near their reversal speed and hardly move
   * the boat up or down (at 3 knots on periscope depth it rose 3 m with the planes hard over to dive): a little
   * heavy to go down, light to go up, `slowKgPerM` per metre, at most `slowMaxKg`.
   */
  private slowDepthBias(depth: number, u: number): number {
    const ctrl = this.ctrl;
    if (!ctrl.ap.depth || u <= 0.3 || u >= ASSIST.slowSpeed) return 0;
    const err = ctrl.setpoints.depth - depth; // positive: should go deeper
    if (Math.abs(err) < ASSIST.slowBand) return this.fineDepthBias(err, u);
    return -Math.sign(err) * Math.min(ASSIST.slowMaxKg, ASSIST.slowKgPerM * (Math.abs(err) - ASSIST.slowBand / 2));
  }

  /**
   * `slowDepthBias` within `slowBand` of the target, near the planes' reversal speed (`ASSIST.fineFrom`): the planes
   * cannot move the boat there at all, so the weight does, gently. Exactly zero outside those speeds.
   */
  private fineDepthBias(err: number, u: number): number {
    // The speed smoothed as well: at the edge of these speeds a wave's surge took the share, and with it the
    // wanted weight, up and down.
    const steady = this.fineSpeed ?? u;
    const share = Math.min(1, (steady - ASSIST.fineFrom) / ASSIST.fineFade, (ASSIST.fineTo - steady) / ASSIST.fineFade);
    if (share <= 0) return 0;
    this.fine = true;
    // Sinking towards a deeper target already: less weight, so that it arrives without swinging past.
    // The heave of a seaway is smoothed away first: led by the rate as it is, the wanted weight swung with every
    // wave and the pump went in and out four times a minute.
    const ahead = this.fineComing === null ? err : this.ctrl.setpoints.depth - this.fineComing;
    const most = ASSIST.slowKgPerM * (ASSIST.slowBand / 2);
    return -share * Math.max(-most, Math.min(most, ASSIST.slowKgPerM * ahead));
  }

  /** The depth `fineLead` s on, smoothed [m]. */
  private fineComing: number | null = null;
  /** The speed through the water smoothed over `fineSmooth` s [m/s]. */
  private fineSpeed: number | null = null;
  /** How far the heave takes that depth from its smoothed value, on average [m]: zero in a calm. */
  private fineHeave = 0;

  /** `fineDepthBias` gave the weight at the last compensation: the smaller dead band applies. */
  private fine = false;

  /** Trims towards neutral, or `bias` [kg, positive light] from it (see `slowDepthBias`). */
  private compensate(bias = 0): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    const t = sim.telemetry();
    const mbtFull = t.tanks.every((x) => x.kind !== 'mainBallast' || (x.fill > 0.98 && !x.blowOpen));
    if (t.submergedFraction < 0.999 || t.depth < ASSIST.minDepth || !mbtFull || t.grounded) {
      this.netFiltered = null;
      return;
    }
    const netKg = t.netBuoyancy / ENVIRONMENT.g;
    this.netFiltered = this.netFiltered === null ? netKg : this.netFiltered + (netKg - this.netFiltered) * (ASSIST.interval / ASSIST.filterTau);
    if (sim.t - this.unsteadySince < ASSIST.steadyTime) {
      this.netFiltered = null;
      return;
    }
    if (sim.compRemaining !== 0 || sim.t - this.compIdleSince < ASSIST.settleTime) return;
    this.fine = false;
    const want = this.slowDepthBias(t.depth, t.u) + bias;
    const off = this.netFiltered - want;
    // In a seaway what is left of the heave after the smoothing still moves the wanted weight: a wider dead band then.
    if (Math.abs(off) < (this.fine ? ASSIST.fineDeadbandKg + ASSIST.fineHeaveKg * this.fineHeave : ASSIST.deadbandKg)) return;
    // Light (positive) → take water in. Compensating water has surface density.
    const litres = off / (sim.water.rhoSurface / 1000);
    const most = Math.abs(off) > ASSIST.largeErrorKg ? ASSIST.largePortionLitres : ASSIST.maxPortionLitres;
    const portion = Math.sign(litres) * Math.min(most, Math.round(Math.abs(litres) / 10) * 10);
    if (portion === 0) return;
    ctrl.submit({ kind: 'compensate', litres: portion }, 'assist');
    this.compIdleSince = sim.t;
    // With the small dead band the smoothed weight must not lag the crew's own pumping: judged `settleTime` on by
    // a value still on its way, every order was followed by one back (in and out four times a minute).
    if (this.fine) this.netFiltered -= portion * (sim.water.rhoSurface / 1000);
  }

  /**
   * The compensation under way near the surface in a seaway (`ASSIST.seaFrom`). Returns true while it is in
   * charge. The boat's own weight is taken from `Simulation.heavinessAt`, not from the measured net buoyancy: that
   * swings with the waves, and when the hull breaks the surface it says nothing. So water goes in then too,
   * which is when it is needed; the ordinary compensation waits for a submerged boat with a steady depth.
   */
  private compensateSea(depth: number): boolean {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    const goal = ctrl.conn.depthGoal;
    const suction = sim.waves.length > 0 && goal >= ASSIST.minDepth ? sim.seaSuction(goal) : 0;
    const near = Math.abs(goal - depth) < ASSIST.onTheWayLeft;
    if (suction < ASSIST.seaFrom || !near || !ctrl.ap.depth || !ctrl.mainBallastFull() || sim.groundContacts > 0) {
      this.seaHeavy = this.seaErr = this.seaPlanes = 0;
      this.seaOn = false;
      return false;
    }
    if (!this.seaOn) {
      this.seaOn = true;
      this.seaErr = goal - depth;
    }
    const a = ASSIST.interval / ASSIST.seaTau;
    // A boat on its way back needs no more: the error is what it will be `seaLead` s on.
    const before = this.seaErr;
    this.seaErr += (goal - depth - this.seaErr) * a;
    this.seaPlanes += (sim.actuators.sternPlanes - this.seaPlanes) * a;
    const rate = ASSIST.seaKgPerM * (this.seaErr + (ASSIST.seaLead * (this.seaErr - before)) / ASSIST.interval) + ASSIST.seaKgPerRad * this.seaPlanes;
    this.seaHeavy = Math.max(0, Math.min(ASSIST.seaMost * suction, this.seaHeavy + (this.seaErr < 0 ? ASSIST.seaDown : 1) * rate * ASSIST.interval));
    if (sim.t - this.seaOrderAt < ASSIST.seaInterval) return true;
    // Kept a little heavy on the way down to a stop, as in a calm (`divingToStop`).
    const want = Math.max(this.seaHeavy, this.divingToStop() ? ASSIST.diveHeavy : 0);
    const litres = Math.round((want - sim.heavinessAt(goal)) / (sim.water.rhoSurface / 1000) / 10) * 10;
    if (Math.abs(litres - sim.compRemaining * 1000) < ASSIST.seaDeadband) return true;
    this.seaOrderAt = sim.t;
    ctrl.submit({ kind: 'compensate', litres }, 'assist');
    this.compIdleSince = sim.t;
    return true;
  }

  private trim(speed: number): void {
    const ctrl = this.ctrl;
    const sim = ctrl.sim;
    if (this.planesSamples * DT < ASSIST.trimWindow) return;
    const mean = this.planesSum / this.planesSamples;
    this.planesSum = 0;
    this.planesSamples = 0;
    if (Math.abs(mean) < ASSIST.trimDeadband) return;
    if (sim.trimRemaining !== 0 || sim.t - this.trimIdleSince < ASSIST.settleTime) return;
    const fin = sim.cfg.fins.find((f) => f.actuator === 'sternPlanes');
    const fwd = sim.tankDefs.find((d) => d.id === 'trim_fwd');
    const aft = sim.tankDefs.find((d) => d.id === 'trim_aft');
    if (!fin || !fwd || !aft) return;
    // Pitch moment the planes supply on average, and the water transfer that gives the same moment.
    // Positive planes push the bow down: the boat is stern-heavy, so water goes forward.
    const rho = sim.water.rhoSurface;
    const planesMoment = 0.5 * rho * speed * speed * fin.area * fin.liftSlope * mean * Math.abs(fin.position[0]);
    const arm = fwd.position[0] - aft.position[0];
    const litres = (ASSIST.trimGain * planesMoment) / (rho * ENVIRONMENT.g * arm) * 1000;
    const portion = Math.sign(litres) * Math.min(ASSIST.maxPortionLitres, Math.max(10, Math.round(Math.abs(litres) / 10) * 10));
    ctrl.submit({ kind: 'trim', litres: portion }, 'assist');
    this.trimIdleSince = sim.t;
  }
}
