/**
 * The officer of the watch ("conn"): the one place that turns what the player
 * wants – a speed on the telegraph, a course and a depth (the surface,
 * periscope depth or any depth) – into the commands for the planes, the
 * rudder and the shaft, and chooses how. Before this, each special case
 * (the crash stop, the engine helping the planes, the ascent, hovering, the
 * surface hold) wrote the commands itself, and they fought each other.
 *
 * Every step the conn decides, in this order:
 *  - the depth goal: the player's target or the ascent's levelling depth;
 *  - whether the planes rest (surfaced and floating, or hovering);
 *  - the course goal and the largest rudder (gentler at periscope depth, so
 *    the sail does not break the surface in a turn);
 *  - the speed: Stopp backs full until the way is off; a lower bell lets the
 *    way run off by itself (quiet, saves the battery) unless the ground rises
 *    ahead; the crew runs its own speed for a while (the planes, the ascent,
 *    near periscope depth) and says so on the telegraph.
 *
 * It also knows what the boat is doing (`plan()`: the manoeuvre, a line for
 * the helm and the reasons), which the interface shows instead of a set of
 * Auto/Hand switches. Deterministic: simulation time and telemetry only.
 */
import { DT } from '../sim/simulation';
import { ASCENT } from './ascent';
import type { AutopilotInput } from './autopilot';
import type { Controller } from './controller';
import { PERISCOPE_DEPTH, TELEGRAPH } from './crew';
import { HOVER } from './hover';
import { ASSIST } from './trimAssist';
import type { Kinematics } from './orderRegistry';
import { T } from '../i18n/mark';

const DEG = Math.PI / 180;
const KNOT = 1852 / 3600;
const FULL_AHEAD = TELEGRAPH[TELEGRAPH.length - 1]!.knots;
/** The orders that give the boat a new course, speed or depth (`Conn.onPlayerOrder`). */
const PLAYER_GOALS: readonly string[] = ['setHeading', 'adjustHeading', 'holdCourse', 'setSpeed', 'adjustSpeed', 'setDepth', 'adjustDepth', 'dive', 'surface'];

export const CONN = {
  /** Depth targets from this depth [m] need flooded main ballast. */
  diveTargetDepth: 5,
  /** Surface hold applies above this CO depth [m] (a surfaced boat floats at ~1.8 m). */
  surfaceHoldDepth: 6,
  /** Stopp backs full until the speed through the water is below this [m/s] (~1 knot). */
  crashStopUntil: 0.5,
  /**
   * …and from there the astern bell is eased with the way that is left, until the speed is under `stopEnd` [m/s]:
   * shaft speed = ∛(speed ÷ `stopEase`) [rev/s], at most the shaft's limit; from sternway `stopEaseAhead` (the
   * propeller pulls harder ahead). The shaft comes back to zero at `rpsSlew`, and the way it still takes off on the
   * way there goes with the cube of where it starts (the thrust with the square): 1.8 rev/s takes off 0.16 m/s. Handed
   * to the speed autopilot at 0.5 m/s the boat backed 8–10 m after a stop, and a stop ordered at 1 knot, with the shaft
   * hardly turning astern yet, ran on for 25 m and 90 s. // APPROX
   */
  stopEnd: 0.05,
  stopEase: 0.0274,
  stopEaseAhead: 0.046,
  /**
   * An emergency blow rising faster than this [m/s]: the crew stops the shaft until the boat is up
   * (`blowStopped`); the air lifts it. With way on, the fast rise turned the bow down against full rise on
   * the planes (24° down from 250 m at 12 knots: the Munk moment, and the cross flow on the blunt bow),
   * and the propeller then drove the boat down and astern while the air lifted it (7 knots astern at the
   * surface). Stopped: 11° and 2.6 knots.
   */
  blowRiseRate: 1,
  /**
   * The same before the rise is fast: the bow more than `blowBowDown` [rad] down during a committed blow with the
   * boat already more than `blowLight` [kg] light. With the player's rudder hard over at 19 knots the turn took
   * the bow to 32° down, and the shaft ran 200 rpm into the depth for a minute while the air lifted the boat
   * (holding 180 m for 50 s). Never from a boat that is still heavy: there the way on the planes is what holds it
   * off the crush depth until the air has come in.
   */
  blowBowDown: 15 * DEG,
  blowLight: 5000,
  /**
   * Submerged the crew goes at most this fast astern [knots]. Stern first the boat is unstable in pitch (the
   * Munk moment changes sign, the fins' part does not: `angleOfAttackMoments`), above ~3 knots also without
   * pitch rate (the Munk moment grows with u², the righting arm does not), and the planes cannot hold the depth
   * when the boat is out of trim. Not surfaced. From the Swift port (milestone 9).
   */
  asternSubmerged: 3,
  /**
   * Where the waves' suction is too large for hovering (`HOVER.maxSuction`) the crew keeps this much way on
   * [knots] instead of stopping, and the planes hold the depth. APPROX: in a rough sea at periscope depth 3 knots
   * held the depth on 0.7 m in the mean and 4 knots on 0.3 m. From the Swift port (milestone 9).
   */
  seawaySpeed: 4,
  /**
   * With this much suction at the depth target [kg] (a rough sea, shallower than ~20 m) the crew also keeps
   * `seawaySpeed` when a slower speed is ordered: at 2–3 knots the planes could not catch the boat when the waves
   * let go of it, and it sank from 13 to 19 m.
   */
  creepSuction: 1000,
  /**
   * Lifted by the waves more than `seaLift` m above the depth target (averaged, `TrimAssist.seaError`): the crew
   * runs `seaLiftSpeed` until the boat has been within `seaBack` m for `depthSettle` s. The compensation needs
   * minutes for the tonnes the waves' suction takes (it is larger the shallower the boat comes), the planes at 8
   * knots do not. Not again within `seaQuiet` s (a player who orders a speed under it means it).
   */
  seaLift: 2,
  seaLiftSpeed: 8,
  seaBack: 1,
  seaQuiet: 60,
  /** Speed [knots] at which the planes can change the depth. */
  planesSpeed: 4,
  /**
   * Speed [knots] for a dive from the surface ordered slower (`onDive`). At 4 knots the planes took the boat
   * from 9 to 13 m in two minutes in a calm sea and four in a rough one (the waves lift a boat near the
   * surface); at 6 knots the dive to periscope depth is a minute shorter. Over periscope depth it is
   * the crew's limit anyway (`periscopeSpeed`).
   */
  diveSpeed: 6,
  /**
   * A boat ordered slower than `diveSpeed` (or, the player on the speed, with less way than `planesSpeed`)
   * sinking more than `sinkPast` m below its depth target, faster than `sinkRate`
   * [m/s] for `sinkTime` s (a leak, or heavier than the hovering can pump out): the crew runs the engine
   * at `diveSpeed` so that the planes carry it, until the depth or the speed is changed. Stopped after a
   * grounding with a leak the boat sank from 13 m to the bottom at 165 m and nobody did anything.
   */
  sinkPast: 10,
  sinkRate: 0.1,
  sinkTime: 10,
  /** The boost for a boat that sank ends once it is within this of neutral [kg] (and dry, at the target). */
  sinkNeutral: 200,
  /**
   * With land ahead the 6 knots are not there, and the crew blows the main ballast instead, but only for a boat
   * more than this heavy [kg] with less way than `planesSpeed`: a sound boat still on its way down when the
   * safety net lifts the depth target for the land sinks past it for a while too, and the planes bring it
   * back. Blown there, the shaft stopped for the fast rise and the boat ran on into the land at 4 knots.
   */
  sinkHeavy: 1500,
  /**
   * A depth change of more than `bigChange` m ordered submerged with the crew's speed between hovering and
   * `changeSpeed` knots: the crew runs `changeSpeed` until the depth is reached. At 4 knots the boat went down only 0,18 m/s at 11° bow down: 13 → 250 m took over 20 minutes.
   */
  bigChange: 30,
  changeSpeed: 8,
  /** With ground ahead the crew backs full until the speed is within this of `ASSIST.shoalSpeed` [knots]. */
  shoalBrakeMargin: 1,
  /** Seconds stalled before the crew says so (or runs the engine up). */
  stallTime: 30,
  /** Fraction of full stern planes that counts as hard over for the stall watch. */
  stallPlanes: 0.85,
  stallHintEvery: 120,
  /** Backing on the surface with the rudder hard over this long [s], this far off the course [°]: the crew says that the sea turns the boat. */
  asternYawTime: 15,
  asternYawOff: 15,
  /**
   * Going ahead on the surface in a sea with the rudder hard over for `steerTime` s, more than `steerOff` [°] off the
   * course and coming less than `steerRate` [°/s] nearer: the boat has no steerage way. The waves' mean yaw moment
   * and the leeway they give the boat do not grow with its speed, the rudder's moment goes with the speed squared
   * (measured: in a rough sea, Hs 3 m, 3 knots lie 27° off a course across the sea with the rudder hard over and
   * 6 knots hold it within 4°; in a moderate sea 2 knots do not come round 70° in five minutes). The crew, with the
   * speed, runs `steerSpeed` knots until the boat has been within `steerDone` [°] of the course for `steerSettle` s;
   * if the rudder then lies hard over again on the same course and speed it keeps `steerSpeed` until one of them is
   * changed (a new course then is turned to at that speed, and ends it as usual). Not for a speed order of
   * `steerLeast` knots or less while the crew has the speed (lying stopped), and not with land within the stopping distance for `steerSpeed`.
   * The player with the speed gets a line in the log instead, at most every `stallHintEvery` s.
   */
  steerTime: 30,
  steerOff: 15,
  steerRate: 0.1,
  steerSpeed: 6,
  steerDone: 3,
  steerSettle: 20,
  steerLeast: 1,
  /** About what the boat makes on the surface at full power [knots] (its own waves, `hydro.waves`): only said, no limit. */
  surfacedTop: 11,
  /**
   * A turn astern on the surface starts this far off the course [°] and is done this near it, turning slower than
   * `asternTurnRate` [°/s] (until then the crew keeps `asternSubmerged`).
   */
  asternTurnFrom: 5,
  asternTurnDone: 3,
  asternTurnRate: 0.05,
  /**
   * An ordered course more than `asternTurnFrom` off while the crew backs on the surface: the crew goes ahead at
   * `asternKick` knots for the turn and backs again on the new course (`Conn.asternKick`). Stern first with the
   * sail dry the rudder sits at the leading end, aft of where the water's side force takes the hull: held over it
   * gives a slide, not a turn (docs/fysikmodell.md, "Back"). Not while the boat still goes ahead more than
   * `asternKickMargin` [m/s] faster than that (the order to back brakes it first). The turn is done within
   * `asternTurnDone` of the course, turning slower than `asternKickRate` [°/s] and sliding sideways less than
   * `asternKickSlide` [m/s]: what the boat carries through the stop is what the rudder then has to catch stern
   * first. A boat that has wandered `asternKickAgain` [°] off its course in a calm is brought back the same way.
   */
  asternKick: 3,
  asternKickMargin: 0.5,
  asternKickRate: 0.02,
  asternKickSlide: 0.02,
  asternKickAgain: 10,
  /**
   * Land ahead ended a turn ahead (`asternKick`): the crew tries again once the boat has backed `asternKickRoom` m
   * from where it gave up (a turn of 90° at 3 knots carries the boat ~160 m on, and the look for land reaches
   * 157 m), and each time land ends it again on the same course it wants twice the room, so that the tries thin
   * out instead of going round. Before, no new turn was tried until the course was changed, and the boat backed on
   * with the rudder hard over, coming round at 0.03°/s.
   */
  asternKickRoom: 250,
  /**
   * Backing on the surface the rudder does not hold the course between `from` and `to` knots: its hold on the
   * boat's slow swing changes sign at about 3 knots (docs/fysikmodell.md, "Back"), so that near it no rudder
   * angle catches a swing that grows by itself in a couple of minutes. Measured in a calm from a straight
   * course: 2.4 and 3.5 knots hold within 0.2° for 25 minutes, 2.8, 3.0 and 3.2 are 5–9° off within 10–20, with
   * the rudder going from side to side. The crew, steering and with the speed, backs at the nearer of the two
   * instead (`Conn.asternBand`, the reason "för rodret"); the ordered speed stands. Only in a calm.
   */
  asternBand: { from: 2.4, to: 3.5 },
  /** Off the depth target by more than this [m], hard-over planes count as stalled (1 m matters at periscope depth). */
  stallMinError: 1,
  /** The boost ends when the depth has been within this of the target [m] for `depthSettle` seconds. */
  depthReached: 0.5,
  depthSettle: 30,
  /** Seconds after touching the bottom during which the stall watch does not run the engine up. */
  groundedQuiet: 120,
  /** Water under the keel [m] below which the stall watch does not run the engine up either. */
  nearBottom: 10,
  /**
   * A lower speed is reached by letting the way run off (the shaft no slower than stopped) while the boat
   * goes more than this much faster than wanted [m/s]; with ground rising ahead the shaft brakes astern.
   */
  coastMargin: 0.5,
  /**
   * Near periscope depth the crew keeps the speed down [knots]: coming up the last `approachBand` metres
   * (a fast boat overshoots and broaches), and with the periscope raised (its feather and wake are seen).
   * Not at full ahead.
   */
  periscopeSpeed: 6,
  approachBand: 25,
  /** Periscope depth counts as the target up to this much below `PERISCOPE_DEPTH` [m]. */
  periscopeBand: 3,
  /**
   * Bow-down limit going ahead: the crew dives at most `diveRate` [m/s] (pitch asin(diveRate / u),
   * between `minDivePitch` and the autopilot's 12°), full ahead excepted. Close to the bottom (less than
   * `bottomClearance` m under the keel, or less than `bottomTime` s of sinking) or deeper than `deepDive` m
   * (the hull collapses at 360 m) at most `minDivePitch`, full ahead too.
   */
  diveRate: 1.0,
  minDivePitch: 5 * DEG,
  bottomClearance: 30,
  bottomTime: 30,
  deepDive: 250,
  /** Largest rudder near the surface [rad], shallower than `gentleDepth` [m]: a hard turn rolls the sail out. */
  gentleRudder: 15 * DEG,
  gentleDepth: 20,
  /**
   * Submerged the rudder is at most the autopilot's 25° up to this speed [m/s], and above it less, with
   * 1/u² (the same side force). In a hard turn the sail heels the boat, the stern planes then also turn and
   * the rudder dives: 175° at 19 knots took the boat 23 m down (at 250 m into the emergency blow), and with
   * 60–90 m of water aground.
   */
  fullRudderSpeed: 5,
  /** The plan line's depth rate is smoothed over this [s], so that the waves do not change the text. */
  planRateTime: 6,
  /** The plan line says that the boat rises or sinks above the first rate, until it is under the second [m/s]. */
  planRateOn: 0.1,
  planRateOff: 0.05,
  /** Slower than this through the water, with the engine stopped, the rudder cannot turn the boat [m/s]. */
  noSteerage: 0.3,
} as const;

/** What the boat is doing, for the helm's plan line. */
export type Manoeuvre =
  | 'hand'
  | 'surfaced'
  | 'diving'
  | 'surfacing'
  | 'emergency'
  | 'ascent'
  | 'hovering'
  | 'stopping'
  | 'coasting'
  | 'astern'
  | 'boost'
  | 'changeDepth'
  | 'periscope'
  | 'holding';

export const MANOEUVRE_NAME: Record<Manoeuvre, string> = {
  hand: T`Handstyrning`,
  surfaced: T`Ytläge`,
  diving: T`Dykning`,
  surfacing: T`Upp till ytan`,
  emergency: T`Nödblåsning`,
  ascent: T`Stigning`,
  hovering: T`Svävar`,
  stopping: T`Stopp`,
  coasting: T`Saktar in`,
  astern: T`Back`,
  boost: T`Fart för rodren`,
  changeDepth: T`Djupbyte`,
  periscope: T`Periskopdjup`,
  holding: T`Håller`,
};

export interface Plan {
  mode: Manoeuvre;
  /** One line for the helm, e.g. "Stiger mot 35 m i 8 knop." */
  text: string;
  /** Why, and what comes next (the expanded helm). */
  details: string[];
}

const kn = (v: number): string => (Math.round(v * 10) / 10).toString().replace('.', ',');
const deg3 = (d: number): string => String(Math.round(((d % 360) + 360) % 360) % 360).padStart(3, '0');

export class Conn {
  /** True while the depth autopilot holds the boat on the surface: planes at zero, the boat floats. */
  surfaceHold = false;
  /** The engine runs at least `boostKnots` until the depth target is reached (the crew handles the speed). */
  depthBoost = false;
  /** The speed of the boost [knots]: `planesSpeed` for stalled planes, `diveSpeed` for a dive from the surface. */
  private boostKnots: number = CONN.planesSpeed;
  /** True while Stopp runs the shaft full astern to take the way off. */
  crashStopping = false;
  /** The last of a stop: under `CONN.crashStopUntil`, the astern bell eased down to `CONN.stopEnd`. */
  private stopEasing = false;
  private wasStopping = false;
  /** True while a lower speed is reached by letting the way run off. */
  coasting = false;
  /** True while ground ahead has the shaft full astern down to the shoal speed (`CONN.shoalBrakeMargin`). */
  shoalBraking = false;
  /** The shaft stopped during an emergency blow rising fast (`CONN.blowRiseRate`). */
  blowStopped = false;

  /**
   * The depth where the crew began to stop for hovering (`Hover.coming`): the planes hold it while the way
   * comes off, and the compensation changes the depth afterwards. Chasing a far target with hard-over planes
   * as the speed fell, the boat went the wrong way first (below the planes' reversal speed their lift moves
   * the whole boat: 7 m up for a target 10 m down) and came to the hovering 7° bow down.
   */
  private stopDepth: number | null = null;
  /** The smoothed depth rate [m/s] and what the plan line makes of it: sinking 1, rising −1. Only for `plan()`. */
  private slowRate = 0;
  private trend: -1 | 0 | 1 = 0;

  private boostSettled = 0;
  /** The ordered speed a boost started at: a new speed order ends it (full ahead, then Stopp, is a full stop). */
  private boostSpeed = 0;
  /** Depth target and speed a boost last ended at; a second stall there keeps the boost (`boostHeld`). */
  /** The boat turns stern first on the surface: at `CONN.asternSubmerged` knots. */
  private asternTurn = false;
  /** The crew goes ahead for a turn ordered while it backs on the surface (`CONN.asternKick`). */
  private asternKick = false;
  /** The ordered course the boat backing on the surface last lay on, or was turned to [°]; null when it does not back. */
  private asternCourse: number | null = null;
  /** Simulation time of the next look for land ahead of the bow during `asternKick`. */
  private kickCheckAt = -Infinity;
  /** The ordered course [°] that land ahead ended an `asternKick` for: no new one until there is room (`asternKickRoom`). */
  private kickRefused: number | null = null;
  /** Where land ended the last `asternKick` [m north, east], and how far from there the next one is tried [m]. */
  private kickRefusedAt: [number, number] = [0, 0];
  private kickRoom: number = CONN.asternKickRoom;
  /** The ordered speed [knots] the crew last said it does not back at (`CONN.asternBand`), or null. */
  private bandSaid: number | null = null;
  private asternYaw = 0;
  /** How far off the course the boat was when `asternYaw` began to count [°]. */
  private asternYawFrom = 0;
  private asternYawSaidAt = -Infinity;
  /** Seconds the rudder has lain hard over going ahead on the surface in a sea, off the course (`CONN.steerTime`). */
  private steerStall = 0;
  /** How far off the course the boat was when `steerStall` began to count [°]. */
  private steerStallFrom = 0;
  /** The crew runs `CONN.steerSpeed` for steerage way. */
  private steerBoost = false;
  /** The ordered speed [knots] `steerBoost` started at: a new speed order ends it. */
  private steerOrdered = 0;
  /** Seconds within `CONN.steerDone` of the course during `steerBoost`. */
  private steerSettled = 0;
  /** The course [°] and ordered speed [knots] a `steerBoost` last ended at: a second stall there keeps it. */
  private steerEnded: [number, number] | null = null;
  /** `steerBoost` is kept until the course or the speed is changed. */
  private steerKept = false;
  private steerSaidAt = -Infinity;
  private boostEndedAt: { depth: number; speed: number } | null = null;
  /** The boost stays until the depth target or the speed is changed (the planes stalled twice at them). */
  private boostHeld = false;
  /** Seconds the depth autopilot has had the planes hard over without the depth changing. */
  private stalled = 0;
  /** Seconds the boat has sunk past its depth target without way (`CONN.sinkPast`). */
  private sinking = 0;
  private lastSinkHint = -Infinity;
  /** The boost is for a boat that sank (`watchSinking`): it ends at the target once no water is inside. */
  sinkBoost = false;
  /** The boost is for a large depth change (`CONN.bigChange`). */
  changeBoost = false;
  /** The boost is for a boat the waves lifted (`CONN.seaLift`). */
  seaBoost = false;
  private seaBoostEnded = -Infinity;
  private wasSeawayHeld = false;
  /**
   * The crew has given up the way it keeps in a seaway, for land or too shallow water ahead (`watchSeawayLand`),
   * until the player orders a new course, speed or depth. The crew's own turn for the land does not end it: four
   * seconds into that turn the 4 knots were back, and took the boat on to the next bank.
   */
  private seawayBarred = false;
  private barSaidAt = -Infinity;
  private barUnsaid = false;
  private seawaySaidAt = -Infinity;
  private lastSeaHint = -Infinity;
  private lastStallHint = -Infinity;
  /** Simulation time of the next look for land ahead of a running boost (`watchDepthStall`). */
  private landCheckAt = -Infinity;
  /** A speed order ended a boost: the large depth change is looked at again for the new speed (`boostForChange`). */
  private changePending = false;

  constructor(private readonly ctrl: Controller) {}

  // ------------------------------------------------------------- the goals

  /** The depth the depth autopilot steers for now [m]. */
  get depthGoal(): number {
    return this.ctrl.ascent.depthGoal(this.ctrl.setpoints.depth);
  }

  get hovering(): boolean {
    const c = this.ctrl;
    return c.assist.hover.active && c.options.crew.trim && c.ap.depth;
  }

  /** The speed the speed autopilot runs at [knots]: the ordered one, or the crew's own for a while. */
  runSpeed(): number {
    if (this.asternKick) return CONN.asternKick;
    const v = this.freeSpeed();
    // Land dead ahead (or astern) within the stopping distance: the crew does not go that way (trimAssist.ts).
    if (this.landHeld(v)) return 0;
    // …and a little farther off it creeps.
    return this.landSlowed(v) ? Math.sign(v) * ASSIST.aheadSlow : v;
  }

  /** True while land ahead of the way `v` [knots] goes, outside the stopping distance from rest, keeps the crew creeping (`TrimAssist.landSlows`). */
  private landSlowed(v: number): boolean {
    return this.ctrl.ap.speed && Math.abs(v) > ASSIST.aheadSlow && this.ctrl.assist.landSlows(v);
  }

  /** True while land close ahead of the way `v` [knots] goes keeps the crew from going there (`TrimAssist.landHolds`). */
  private landHeld(v: number): boolean {
    return this.ctrl.ap.speed && this.ctrl.assist.landHolds(v);
  }

  /** True for `CONN.groundedQuiet` s after the boat touched the ground: none of the crew's own speeds start. */
  private groundedLately(): boolean {
    return this.ctrl.sim.t - this.ctrl.lastGroundedAt < CONN.groundedQuiet;
  }

  /** The speed the crew would run but for land close ahead [knots]. */
  private freeSpeed(): number {
    const v = this.uncapped();
    const cap = this.speedCap(v);
    if (cap !== null && v > cap) return cap;
    if (this.asternCapped(v)) return -CONN.asternSubmerged;
    const band = this.asternBand(v);
    if (band !== null) return band;
    if (this.seawayHeld && v < CONN.seawaySpeed) return CONN.seawaySpeed;
    return v;
  }

  /**
   * The speed the crew backs at on the surface instead of `v` [knots], or null: `v` lies where the rudder does
   * not hold the course (`CONN.asternBand`). Only while the crew steers, and has the speed.
   */
  private asternBand(v: number): number | null {
    const c = this.ctrl;
    const b = CONN.asternBand;
    if (!c.ap.speed || !c.ap.heading || v >= -b.from || v <= -b.to || c.sim.y[2]! >= CONN.diveTargetDepth) return null;
    // Only in a calm, where it was measured: in a sea the waves decide, and the turn astern is the slow one (`asternTurn`),
    // which a speed raised to `b.to` would get past (23–28° off the course at an ordered 3 knots, 11–13° without).
    if (c.sim.waves.length > 0) return null;
    return -v <= (b.from + b.to) / 2 ? -b.from : -b.to;
  }

  /**
   * True when the crew keeps way on in the seaway instead of hovering (`CONN.seawaySpeed`): it would hover (the
   * speed target next to nothing, the main ballast flooded and the target below `HOVER.minDepth`), but the waves' suction at the
   * depth target is larger than `HOVER.maxSuction`; or it would creep (`CONN.creepSuction`). Not without power to drive the boat.
   * Not towards land (`watchSeawayLand`).
   */
  get seawayHeld(): boolean {
    return !this.seawayBarred && this.seawayWanted;
  }

  /** `seawayHeld` but for land ahead. */
  private get seawayWanted(): boolean {
    const c = this.ctrl;
    if (!c.ap.speed || !c.ap.depth || !c.options.crew.trim || c.surfaceHold || c.ascent.active) return false;
    // Aground a moment ago: the engine stays stopped (the 4 knots drove the boat on over the ground, hole after hole).
    if (this.groundedLately()) return false;
    const v = c.setpoints.speed;
    if (v < 0 || v >= CONN.seawaySpeed) return false;
    const sim = c.sim;
    // Not by the depth: a boat the waves have lifted over 8 m needs its way most of all.
    if (!c.mainBallastFull() || sim.systems.electrics.powerLimit < HOVER.noDrivePower) return false;
    const goal = Math.max(this.depthGoal, HOVER.minDepth);
    return sim.seaSuction(goal) > (v > HOVER.maxOrderedSpeed ? CONN.creepSuction : HOVER.maxSuction);
  }

  /** True while the crew holds the speed astern down (`CONN.asternSubmerged`): submerged, and in a turn on the surface. */
  private asternCapped(v: number): boolean {
    const c = this.ctrl;
    return c.ap.speed && v < -CONN.asternSubmerged && (this.asternTurn || c.sim.y[2]! >= CONN.diveTargetDepth);
  }

  /** The speed before the crew's limits [knots]: the ordered one, the ascent's, or a boost's. */
  private uncapped(): number {
    const c = this.ctrl;
    const v = c.ascent.speedGoal(c.setpoints.speed) ?? c.setpoints.speed;
    const boosted = this.depthBoost ? Math.max(v, this.boostKnots) : v;
    return this.steerBoost ? Math.max(boosted, CONN.steerSpeed) : boosted;
  }

  /** The crew's speed limit [knots]: ground ahead (`TrimAssist.shoalAhead`), or near periscope depth; or null. */
  private speedCap(v: number): number | null {
    // Ground ahead (the safety net): whatever speed is ordered or the crew runs on its own, full ahead too.
    if (this.shoalCapped(v)) return ASSIST.shoalSpeed;
    return this.periscopeCap();
  }

  /** True while the safety net's limit for ground ahead holds the speed down. */
  private shoalCapped(v: number): boolean {
    const c = this.ctrl;
    // `v`: the speed before the limit, the crew's own included (a boost for a depth change ran 8 knots
    // into a canyon's side while the ordered 4 knots were under the limit).
    return c.ap.speed && c.options.crew.safetyNet && c.assist.shoalAhead && v > ASSIST.shoalSpeed;
  }

  /** The crew's speed limit near periscope depth [knots], or null. */
  private periscopeCap(): number | null {
    const c = this.ctrl;
    // Full ahead is an order to go now, whatever is seen: no limit then.
    if (!c.ap.depth || !c.ap.speed || c.setpoints.speed <= 0 || c.setpoints.speed >= FULL_AHEAD) return null;
    const sim = c.sim;
    const depth = sim.y[2]!;
    if (depth < CONN.diveTargetDepth) return null;
    const goal = this.depthGoal;
    const periscopeTarget = goal >= CONN.diveTargetDepth && goal <= PERISCOPE_DEPTH + CONN.periscopeBand;
    if (!periscopeTarget) return null;
    const raised = sim.actuators.periscope > 0.5;
    const approaching = depth > goal + 3 && depth < goal + CONN.approachBand;
    return raised || approaching ? CONN.periscopeSpeed : null;
  }

  /**
   * The speed the crew runs for a while instead of the ordered one [knots], and why (the telegraph's Auto lamp),
   * or null. The ordered speed is unchanged, so the telegraph goes back to it when this ends.
   */
  crewSpeed(): { knots: number; reason: string } | null {
    const c = this.ctrl;
    if (!c.ap.speed) return null;
    const v = this.runSpeed();
    if (v === c.setpoints.speed) return null;
    if (this.asternKick) return { knots: v, reason: T`fram för giren` };
    const free = this.freeSpeed();
    if (this.landHeld(free) || this.landSlowed(free)) return { knots: v, reason: free > 0 ? T`land förut` : T`land akterut` };
    const phase = c.ascent.phase;
    const reason =
      phase === 'listen' ? T`lyssnar` : phase === 'hold' ? T`håller djupet` : phase ? T`stiger` : this.depthBoost && v >= this.boostKnots ? (this.seaBoost ? T`sjögången` : this.changeBoost ? T`djupbyte` : T`för djuprodren`) : this.shoalCapped(this.uncapped()) ? T`grunt förut` : this.steerBoost ? T`styrfart` : this.asternCapped(this.uncapped()) ? (this.asternTurn ? T`gir akterut` : T`back neddykt`) : this.asternBand(this.uncapped()) !== null ? T`för rodret` : this.seawayHeld && v === CONN.seawaySpeed ? T`sjögången` : T`periskopdjup`;
    return { knots: v, reason };
  }

  // ------------------------------------------------------------- orders

  /** A depth order from the player has set the target (before the ballast is checked). */
  onDepthOrder(): void {
    const c = this.ctrl;
    const target = c.setpoints.depth;
    const depth = c.sim.y[2]!;
    c.assist.onDepthOrder();
    if (target >= CONN.diveTargetDepth && depth > 8) c.assist.anticipate(depth, target);
    this.boostForChange(depth, target);
  }

  /** A speed order from the player: from hovering far off the target, a speed ahead goes there faster. */
  onSpeedOrder(): void {
    const c = this.ctrl;
    // The boost in hand (if any) was for the old speed and ends at the next step (`watchDepthStall`).
    if (this.depthBoost) return;
    this.boostForChange(c.sim.y[2]!, c.setpoints.depth);
  }

  /** See `CONN.bigChange`. */
  private boostForChange(depth: number, target: number, say: (line: string) => void = (line) => this.ctrl.afterAck.push(line)): void {
    const c = this.ctrl;
    const sp = c.setpoints;
    if (!c.ap.depth || !c.ap.speed || this.depthBoost) return;
    if (sp.speed <= HOVER.maxOrderedSpeed || sp.speed >= CONN.changeSpeed) return;
    if (depth < CONN.surfaceHoldDepth || target < CONN.diveTargetDepth || Math.abs(target - depth) <= CONN.bigChange) return;
    // From the deep to near the surface the ascent has its own steps (ascent.ts).
    if (target < ASCENT.levelDepth && depth > ASCENT.startBelow) return;
    if (c.mainBallastEmpty()) return;
    if (c.options.crew.safetyNet && c.assist.landAheadAt(CONN.changeSpeed)) return;
    this.depthBoost = true;
    this.changeBoost = true;
    this.boostKnots = CONN.changeSpeed;
    this.boostSpeed = sp.speed;
    this.boostHeld = false;
    this.boostEndedAt = null;
    this.boostSettled = 0;
    c.resetDepthLoops();
    say(T`Djupbyte på ${Math.round(Math.abs(target - depth))} m: maskinen går ${CONN.changeSpeed} knop tills djupet är nått.`);
  }

  // ------------------------------------------------------------- each step

  /** The planes and the rudder (call once per step, before the watches). */
  steer(tel: Kinematics, input: AutopilotInput): void {
    const c = this.ctrl;
    this.slowRate += ((tel.depthRate - this.slowRate) * DT) / CONN.planRateTime;
    const rate = Math.abs(this.slowRate);
    if (rate > CONN.planRateOn) this.trend = this.slowRate > 0 ? 1 : -1;
    else if (rate < CONN.planRateOff) this.trend = 0;
    const sim = c.sim;
    // Surfaced with empty main ballast and a shallow target, the boat simply floats:
    // the depth autopilot keeps the planes at zero instead of fighting ~200 t of buoyancy.
    this.surfaceHold = c.ap.depth && c.setpoints.depth < CONN.diveTargetDepth && tel.depth < CONN.surfaceHoldDepth && c.mainBallastEmpty();
    // Hovering (hover.ts): without speed the planes do nothing, so they rest at zero and the loops do not wind up.
    const planesRest = this.surfaceHold || this.hovering;
    if (planesRest) c.resetDepthLoops();
    this.stopDepth = !planesRest && c.assist.hover.coming() ? (this.stopDepth ?? tel.depth) : null;
    sim.commands.sternPlanes = planesRest
      ? 0
      : c.ap.depth
        ? c.autopilot.planes(this.stopDepth ?? this.depthGoal, input, DT, c.ascent.maxPitch() ?? undefined, this.diveLimit(tel))
        : c.manual.planes * DEG;
    // Near the surface, submerged, the rudder is gentler: a hard turn heels the boat and the sail breaks the surface.
    const gentle = !this.surfaceHold && tel.depth > CONN.diveTargetDepth && tel.depth < CONN.gentleDepth;
    sim.commands.rudder = c.ap.heading
      ? c.autopilot.rudder((c.ascent.headingGoal() ?? c.setpoints.heading) * DEG, input, DT, Math.min(gentle ? CONN.gentleRudder : Infinity, this.rudderLimit(tel)))
      : c.manual.rudder * DEG;
    this.watchAsternCourse(tel);
    this.watchSteerage(tel);
  }

  /** See `CONN.steerTime`. */
  private watchSteerage(tel: Kinematics): void {
    const c = this.ctrl;
    const sp = c.setpoints;
    // Only in a sea, so that nothing here counts in a calm.
    if (c.sim.waves.length === 0) return;
    // The speed target counts only while the crew has the speed: with the shaft on Hand it is just the last order
    // (Stopp, then revolutions by hand), and the boat's own way decides (`stalled`).
    const can = c.ap.heading && tel.depth < CONN.diveTargetDepth && (!c.ap.speed || sp.speed > CONN.steerLeast) && !this.asternKick && !c.blowCommitted;
    if (!can) {
      this.steerStall = 0;
      this.steerBoost = false;
      this.steerKept = false;
      this.steerEnded = null;
      return;
    }
    const off = Math.abs(((sp.heading - tel.heading / DEG + 540) % 360) - 180);
    if (this.steerBoost) {
      // A new speed order, the speed taken over, or land in the way of the speed: the boost is over. The same on a
      // course the crew has given up the seaway's own speed for (`seawayBarred`): 6 knots went over that bank.
      const land = c.options.crew.safetyNet && (this.seawayBarred || c.assist.wallAhead || c.assist.shoalDanger);
      if (!c.ap.speed || sp.speed !== this.steerOrdered || sp.speed >= CONN.steerSpeed || land) {
        this.endSteerBoost(null);
        return;
      }
      if (this.steerKept) {
        if (this.steerEnded === null || this.steerEnded[0] === sp.heading) return;
        // A new course: the speed stays for the turn, and ends on the new course like any other.
        this.steerKept = false;
        this.steerEnded = null;
        this.steerSettled = 0;
      }
      this.steerSettled = off < CONN.steerDone ? this.steerSettled + DT : 0;
      if (this.steerSettled >= CONN.steerSettle) this.endSteerBoost([sp.heading, sp.speed]);
      return;
    }
    const stalled = tel.u > 0.5 && off > CONN.steerOff && Math.abs(c.sim.commands.rudder) > 0.95 * c.autopilot.tuning.heading.maxRudder;
    if (stalled && this.steerStall === 0) this.steerStallFrom = off;
    this.steerStall = stalled ? this.steerStall + DT : 0;
    if (this.steerStall < CONN.steerTime) return;
    // Coming round all the same: counted again from here.
    if (off < this.steerStallFrom - CONN.steerRate * CONN.steerTime) {
      this.steerStall = 0;
      return;
    }
    this.steerStall = 0;
    const safe = !c.options.crew.safetyNet || !(this.seawayBarred || c.assist.wallAhead || c.assist.shoalDanger || c.assist.landAheadAt(CONN.steerSpeed));
    if (c.ap.speed && sp.speed < CONN.steerSpeed && safe && !this.groundedLately()) {
      this.steerBoost = true;
      this.steerOrdered = sp.speed;
      this.steerSettled = 0;
      this.steerKept = this.steerEnded !== null && this.steerEnded[0] === sp.heading && this.steerEnded[1] === sp.speed;
      c.autopilot.speedPid.reset();
      c.addLog(
        this.steerKept
          ? T`Rodret räcker inte i sjön i ${kn(sp.speed)} knop på den här kursen: besättningen håller ${CONN.steerSpeed} knop tills kursen eller farten ändras.`
          : T`Rodret räcker inte i sjön i ${kn(sp.speed)} knop: besättningen går ${CONN.steerSpeed} knop tills ubåten ligger på kursen.`,
        'info',
      );
      return;
    }
    if (c.sim.t - this.steerSaidAt < CONN.stallHintEvery) return;
    this.steerSaidAt = c.sim.t;
    c.addLog(
      tel.u < (CONN.steerSpeed - 0.5) * KNOT
        ? T`Rodret räcker inte i sjön i den här farten: fören viker av. Öka farten till ${CONN.steerSpeed} knop för giren.`
        : T`Rodret räcker inte i sjön: fören viker av. Öka farten, eller välj en kurs med sjön för eller akter.`,
      'info',
    );
  }

  private endSteerBoost(ended: [number, number] | null): void {
    this.steerBoost = false;
    this.steerKept = false;
    this.steerEnded = ended;
    this.steerStall = 0;
    this.ctrl.autopilot.speedPid.reset();
  }

  /** On the surface stern first a beam sea turns the boat whatever the rudder does (`CONN.asternYaw…`): said, once in a while. */
  private watchAsternCourse(tel: Kinematics): void {
    const c = this.ctrl;
    const off = Math.abs(((c.setpoints.heading - tel.heading / DEG + 540) % 360) - 180);
    // A turn stern first on the surface: slowly, or the boat swings round past the course (`asternTurn`).
    const turning = off > CONN.asternTurnFrom || (this.asternTurn && (off > CONN.asternTurnDone || Math.abs(tel.r) > CONN.asternTurnRate * DEG));
    // Only in a sea: in a calm the crew goes ahead for a turn (`asternKick`), and slower the rudder holds no better.
    this.asternTurn = c.ap.heading && c.sim.waves.length > 0 && tel.u < -0.2 && tel.depth < CONN.diveTargetDepth && turning;
    this.watchAsternKick(tel, off);
    // Only in a sea: in a calm the same hard-over rudder is the crew's own slow turn astern, and nothing to turn the stern to.
    const lost =
      c.ap.heading && c.sim.waves.length > 0 && tel.u < -0.5 && this.surfaceHold && off > CONN.asternYawOff &&
      Math.abs(c.sim.commands.rudder) > 0.95 * c.autopilot.tuning.heading.maxRudder;
    if (lost && this.asternYaw === 0) this.asternYawFrom = off;
    this.asternYaw = lost ? this.asternYaw + DT : 0;
    if (this.asternYaw < CONN.asternYawTime) return;
    // Closing on the course all the same (an ordered turn astern takes minutes): the rudder does hold. Counts again from here.
    if (off < this.asternYawFrom - CONN.asternTurnRate * CONN.asternYawTime) {
      this.asternYaw = 0;
      return;
    }
    if (c.sim.t - this.asternYawSaidAt < CONN.stallHintEvery) return;
    this.asternYawSaidAt = c.sim.t;
    c.addLog(T`Rodret räcker inte när ubåten backar i sjön: fören viker av. Gå framåt, eller vänd aktern mot sjön.`, 'info');
  }

  /** See `CONN.asternKick`. */
  private watchAsternKick(tel: Kinematics, off: number): void {
    const c = this.ctrl;
    const sp = c.setpoints;
    const backing = c.ap.heading && c.ap.speed && sp.speed < 0 && tel.depth < CONN.diveTargetDepth && !c.blowCommitted;
    if (!backing) {
      this.asternKick = false;
      this.asternCourse = null;
      this.kickRefused = null;
      this.kickRoom = CONN.asternKickRoom;
      this.bandSaid = null;
      return;
    }
    // Said once for each ordered speed the rudder does not hold at (`CONN.asternBand`).
    const band = this.asternKick ? null : this.asternBand(this.uncapped());
    if (band === null) {
      if (!this.asternKick) this.bandSaid = null;
    } else if (this.bandSaid !== sp.speed) {
      this.bandSaid = sp.speed;
      c.addLog(T`I ${kn(Math.abs(sp.speed))} knop back i ytläge håller rodret inte kursen: besättningen backar ${kn(Math.abs(band))} knop.`, 'info');
    }
    if (this.kickRefused !== null && this.kickRefused !== sp.heading) {
      this.kickRefused = null;
      this.kickRoom = CONN.asternKickRoom;
    }
    if (this.asternKick) {
      if (off < CONN.asternTurnDone && Math.abs(tel.r) < CONN.asternKickRate * DEG && Math.abs(tel.v) < CONN.asternKickSlide) {
        this.asternKick = false;
        this.asternCourse = sp.heading;
        c.autopilot.speedPid.reset();
        return;
      }
      // Land ahead of the bow (the safety net looks the way the boat goes, so only once it goes ahead): back again.
      if (tel.u < 0.2 || c.sim.t < this.kickCheckAt) return;
      this.kickCheckAt = c.sim.t + 1;
      if (!c.options.crew.safetyNet || !c.assist.landAheadAt(CONN.asternKick)) return;
      this.asternKick = false;
      this.asternCourse = sp.heading;
      c.autopilot.speedPid.reset();
      // Land ended the last one on this course too: twice the room before the next.
      this.kickRoom = this.kickRefused === sp.heading ? 2 * this.kickRoom : CONN.asternKickRoom;
      this.kickRefused = sp.heading;
      this.kickRefusedAt = [c.sim.y[0]!, c.sim.y[1]!];
      c.addLog(T`Land förut: besättningen backar igen utan att ha girat klart, och girar när det finns plats.`, 'info');
      return;
    }
    if (off <= CONN.asternTurnFrom) {
      this.asternCourse = sp.heading;
      // On the course after all: nothing left to try again.
      this.kickRefused = null;
      this.kickRoom = CONN.asternKickRoom;
      return;
    }
    // Only in a calm. In a sea the turn is the slow one astern (`asternTurn`): the waves never let the boat lie as
    // still on the course as the turn ahead ends with, and at this speed ahead it does not come round across them
    // either, so the crew went ahead for good, 100° off the course.
    if (c.sim.waves.length > 0) return;
    const ordered = this.asternCourse !== sp.heading;
    // In a calm the boat has wandered (around 3 knots the rudder does not hold it): brought back the same way.
    if (!ordered && off <= CONN.asternKickAgain) return;
    if (tel.u > CONN.asternKick * KNOT + CONN.asternKickMargin) return;
    // Land ended the last turn ahead: not again until the boat has backed clear of where it gave up.
    if (this.kickRefused !== null && Math.hypot(c.sim.y[0]! - this.kickRefusedAt[0], c.sim.y[1]! - this.kickRefusedAt[1]) < this.kickRoom) return;
    // Not while the safety net works the boat clear of ground (it looks the way the boat goes, here astern).
    if (c.sim.t < this.kickCheckAt) return;
    this.kickCheckAt = c.sim.t + 1;
    if (c.options.crew.safetyNet && (c.assist.wallAhead || c.assist.shoalDanger || c.assist.landAheadAt(CONN.asternKick))) return;
    this.asternKick = true;
    this.kickCheckAt = -Infinity;
    c.autopilot.speedPid.reset();
    if (ordered) c.addLog(T`Akterut i ytläge vänder rodret inte ubåten: går fram ${CONN.asternKick} knop för giren och backar sedan igen.`, 'info');
  }

  /** The largest rudder for the heading autopilot at this speed [rad] (see `CONN.fullRudderSpeed`); surfaced no limit. */
  rudderLimit(tel: Kinematics): number {
    if (this.surfaceHold || tel.depth <= CONN.diveTargetDepth || tel.u <= CONN.fullRudderSpeed) return Infinity;
    return this.ctrl.autopilot.tuning.heading.maxRudder * (CONN.fullRudderSpeed / tel.u) ** 2;
  }

  /** The largest bow-down pitch for the depth autopilot going ahead [rad] (see `CONN.diveRate`). */
  diveLimit(tel: Kinematics): number {
    const sim = this.ctrl.sim;
    const underKeel = sim.ground(sim.y[0]!, sim.y[1]!) - (tel.depth + sim.cfg.hull.radius);
    const near = Math.max(CONN.bottomClearance, CONN.bottomTime * Math.max(0, tel.depthRate));
    if (tel.depth > CONN.deepDive || underKeel < near) return CONN.minDivePitch;
    const c = this.ctrl;
    if (c.ap.speed && c.setpoints.speed >= FULL_AHEAD) return Infinity;
    if (tel.u <= CONN.diveRate) return Infinity;
    return Math.max(CONN.minDivePitch, Math.asin(CONN.diveRate / tel.u));
  }

  /** The shaft speed command [rev/s] (call once per step, after the watches). */
  drive(tel: Kinematics, input: AutopilotInput): number {
    const c = this.ctrl;
    const sim = c.sim;
    const { maxRps, maxRpsAstern, maxRpsBrake, brakeSpeed } = sim.cfg.propulsion;
    // Still going ahead the drive may brake harder astern than it may run stern first.
    const astern = tel.u > brakeSpeed ? maxRpsBrake : maxRpsAstern;
    this.watchSeawayLand();
    // Stopp, as a crew does it: full astern until the way is almost off, then the shaft to zero.
    // Not while the engine gives the planes speed (`depthBoost`) or the boat rises: the two fought.
    // From sternway the same the other way: the speed autopilot alone let the boat run 60–100 m on astern.
    // Land close ahead of where the crew would go: stopped the same way, whatever runs the engine.
    const stopping = c.ap.speed && (this.landHeld(this.freeSpeed()) || (c.setpoints.speed === 0 && !this.depthBoost && !c.ascent.active && !this.seawayHeld));
    const way = Math.abs(tel.u);
    const hard = stopping && way > CONN.crashStopUntil;
    // The rest of the way off, from where the full astern ends or from a stop ordered slower than that. Once the
    // boat is (nearly) still it is the speed autopilot's: what moves it then (a wave's orbit) is not a stop.
    if (!stopping || way < CONN.stopEnd) this.stopEasing = false;
    else if (hard || !this.wasStopping) this.stopEasing = true;
    this.wasStopping = stopping;
    const crashStop = hard || this.stopEasing;
    this.sayWhenSeawayHeld();
    // Ground ahead and much faster than the shoal speed: full astern down to it, then the speed autopilot.
    // The autopilot backed less the nearer it came to 4 knots: from 12 knots on the surface in a sound the
    // boat still made 5 knots when it grounded.
    const shoalBrake =
      !crashStop && c.ap.speed && c.options.crew.safetyNet && c.assist.shoalDanger && tel.u > (ASSIST.shoalSpeed + CONN.shoalBrakeMargin) * KNOT;
    if ((this.crashStopping && !crashStop) || (this.shoalBraking && !shoalBrake)) c.autopilot.speedPid.reset();
    this.crashStopping = crashStop;
    this.shoalBraking = shoalBrake;
    let target: number;
    this.coasting = false;
    if (!c.blowCommitted || !c.ap.speed) this.blowStopped = false;
    else if (input.depthRate < -CONN.blowRiseRate) this.blowStopped = true;
    // Bow far down under the blow with the air already carrying the boat: the propeller drives it down.
    else if (tel.pitch < -CONN.blowBowDown && sim.telemetry().netBuoyancy > CONN.blowLight * 9.81) this.blowStopped = true;
    // …but not the way towards land close ahead: the rise itself drives the boat on, bow up, and with the shaft
    // stopped a blown boat came up making 7 knots at a shore 150 m off.
    if (this.blowStopped && !(crashStop && tel.u > 0 && c.options.crew.safetyNet && c.assist.wallAhead)) return 0;
    if (crashStop && !hard) {
      // The command follows the shaft's limit, which steps down at `brakeSpeed`: left at the braking limit it
      // was 8 s behind on the way back, and the boat was making sternway before the shaft had stopped.
      if (c.rpsCmd < -astern) c.rpsCmd = -astern;
      target = tel.u > 0 ? -Math.min(astern, Math.cbrt(way / CONN.stopEase)) : Math.min(maxRpsAstern, Math.cbrt(way / CONN.stopEaseAhead));
    } else if (crashStop || shoalBrake) {
      target = tel.u > 0 ? -astern : maxRpsAstern;
    } else if (c.ap.speed) {
      const v = this.runSpeed() * KNOT;
      // A lower bell ahead: the way runs off by itself, quietly, unless the ground rises ahead.
      this.coasting = v >= 0 && tel.u > v + CONN.coastMargin && !c.assist.shoalDanger;
      target = c.autopilot.rps(v, sim.rpsForSpeed(v), input, DT, this.coasting ? 0 : -astern, maxRps);
    } else {
      target = c.manual.rpm / 60;
    }
    return Math.max(-astern, Math.min(maxRps, target));
  }

  /**
   * Land ahead within the stopping distance for the way the crew keeps in a seaway (`TrimAssist.seawayLand`): it
   * does not keep that way towards it. Stopped for the land (Stopp from the crew, which in a seaway meant 4 knots)
   * the boat ran aground at 3,8 knots, and where the drift watch backed it off, the 4 knots took it back in, round
   * after round. The same for water too shallow to lie submerged in (`TrimAssist.seawayShoal`). Said once, with
   * what the player can do. It holds until the player orders a course, a speed or a depth (`onPlayerOrder`).
   * Call once per step.
   */
  private watchSeawayLand(): void {
    const c = this.ctrl;
    const sim = c.sim;
    if (!c.options.crew.safetyNet) {
      // The look is not kept either: the assistant may not run at all now, and handed back it looks again.
      this.seawayBarred = c.assist.seawayLand = c.assist.seawayShoal = false;
      return;
    }
    if (!this.seawayBarred) {
      if (!c.assist.seawayLand || !this.seawayWanted) return;
      this.seawayBarred = true;
      this.barUnsaid = true;
      if (this.depthBoost && this.seaBoost) this.endBoost(false);
    }
    if (!this.barUnsaid) return;
    this.barUnsaid = false;
    if (sim.t - this.barSaidAt <= CONN.stallHintEvery) return;
    this.barSaidAt = sim.t;
    c.addLog(
      c.assist.seawayShoal
        ? T`Grunt förut: besättningen håller inte ${CONN.seawaySpeed} knop i sjögången in på grundare vatten än ubåten kan gå neddykt i. I lägre fart lyfter vågorna ubåten mot ytan: ge en ny kurs mot djupare vatten.`
        : T`Land förut: besättningen håller inte ${CONN.seawaySpeed} knop i sjögången mot land. I lägre fart lyfter vågorna ubåten mot ytan: backa undan och ge en ny kurs.`,
      'error',
    );
  }

  /**
   * An order from the player (not the crew's own; a bot's driver calls it for a new leg): a new course, speed or
   * depth ends `seawayBarred`. The last look goes with it, since it was along the old course (the bar came back in
   * the same step, and the new course was not turned to): the assistant looks again within a second. Those orders,
   * and a shaft speed, also start a drift watch afresh that had given up (`TrimAssist.onPlayerOrder`).
   */
  onPlayerOrder(kind: string): void {
    if (kind !== 'setRpm' && !PLAYER_GOALS.includes(kind)) return;
    this.ctrl.assist.onPlayerOrder();
    if (kind === 'setRpm') return;
    this.seawayBarred = false;
    this.ctrl.assist.seawayLand = this.ctrl.assist.seawayShoal = false;
  }

  /** Said when the crew does not stop although it is ordered to (`seawayHeld`), with the depth where it could. */
  private sayWhenSeawayHeld(): void {
    const held = this.seawayHeld;
    if (held && !this.wasSeawayHeld && this.ctrl.setpoints.speed <= HOVER.maxOrderedSpeed && this.ctrl.sim.t - this.seawaySaidAt > CONN.stallHintEvery) {
      this.seawaySaidAt = this.ctrl.sim.t;
      let still = Math.ceil(Math.max(this.depthGoal, HOVER.minDepth));
      while (this.ctrl.sim.seaSuction(still) > HOVER.maxSuction) still++;
      this.ctrl.addLog(T`Sjögången är för stor för att ligga still på ${Math.round(this.depthGoal)} m: besättningen går ${CONN.seawaySpeed} knop. Från ${still} m går det att stoppa.`, 'info');
    }
    this.wasSeawayHeld = held;
  }

  /**
   * The planes' lift grows with the speed squared: at 3 knots they cannot
   * lift or push the boat far. When the depth autopilot has held the planes
   * hard over for `stallTime` seconds, more than `stallMinError` off the
   * target and without the depth changing, it says so; if the crew handles
   * the speed too, the engine goes up to `planesSpeed` until the depth has
   * been reached for `depthSettle` seconds and then back to the player's
   * speed. Should the planes stall again at the same depth target and speed
   * (a raised mast at periscope depth, say), the crew keeps `planesSpeed`
   * until the player changes either.
   */
  watchDepthStall(k: Kinematics, lastGroundedAt: number): void {
    const c = this.ctrl;
    const sim = c.sim;
    const sp = c.setpoints;
    const err = this.depthGoal - k.depth;
    const near = this.sinkBoost ? CONN.stallMinError : CONN.depthReached;
    // In a seaway the waves move the boat past `near` all the time: what counts is the depth on average.
    // Floating on the surface (target 0 m, the boat lies at ~1.8 m) the target is reached: the boost for the
    // planes on the way up from 15–40 m without way never ended, and the boat went on at 4 knots on Stopp.
    // With the sea compensation off (a new target below the suction, say) the depth itself counts, also for the
    // boost against the sea's lift: after a depth order to 100 m it never ended, and the boat went on at 8 knots.
    const close = this.surfaceHold || (c.assist.seaActive ? Math.abs(c.assist.seaError) < CONN.seaBack : Math.abs(err) < near);
    this.boostSettled = this.depthBoost && close ? this.boostSettled + DT : 0;
    if (this.depthBoost) {
      const changed = this.boostHeld && (sp.depth !== this.boostEndedAt?.depth || sp.speed !== this.boostEndedAt?.speed);
      const fl = sim.systems.flooding;
      // …and the compensation has made the boat nearly neutral again (the hovering pumped out for the water).
      const dry =
        !this.sinkBoost ||
        (fl.water < 0.05 && fl.compartments.every((x) => x.holeArea === 0) && Math.abs(sim.telemetry().netBuoyancy) < CONN.sinkNeutral * 9.81);
      const reached = !this.boostHeld && this.boostSettled >= CONN.depthSettle && dry;
      // A new speed order is the player's: the boost was for the old one. Should the planes stall again, it comes back.
      let newSpeed = sp.speed !== this.boostSpeed;
      // …but the 8 knots for a large depth change go on for another speed they are run at (`boostForChange`):
      // ended and started again, every +1 knop said "Djupbyte på … m" once more.
      if (newSpeed && this.changeBoost && c.ap.depth && c.ap.speed && sp.speed > HOVER.maxOrderedSpeed && sp.speed < CONN.changeSpeed) {
        this.boostSpeed = sp.speed;
        newSpeed = false;
      }
      // Land ahead: the crew stops (trimAssist.ts, `watchWall`), the boost would drive on into it. Also land that
      // comes inside the stopping distance while the boost runs (as when it starts; looked for once a second):
      // near periscope depth under 5 knots a shore is no `wallAhead`, and the 4 knots for the planes ran a boat
      // ordered to stop aground in a sound.
      let land = false;
      if (c.options.crew.safetyNet && sim.t >= this.landCheckAt) {
        this.landCheckAt = sim.t + 1;
        land = c.assist.landAheadAt(this.boostKnots);
      }
      if (!c.ap.depth || !c.ap.speed || changed || reached || newSpeed || c.assist.wallAhead || land) {
        const knots = this.boostKnots;
        this.endBoost(reached);
        if (c.ap.speed && sp.speed < knots && !newSpeed) {
          c.addLog(T`${reached ? T`Djupet nått. ` : ''}Maskinen går tillbaka till ${kn(this.seawayHeld ? CONN.seawaySpeed : sp.speed)} knop.`, 'info');
        }
        // The new speed may be one that a large depth change is run faster at (`CONN.bigChange`).
        this.changePending = newSpeed;
        // Not again at once when the land ahead comes and goes as the boat swings.
        if (land) this.stalled = 0;
      }
    }
    if (this.changePending && !this.depthBoost) {
      // Still at the surface with the main ballast filling: looked at again once the boat is under.
      const diving = c.ap.depth && c.ap.speed && sp.depth >= CONN.diveTargetDepth && k.depth < CONN.surfaceHoldDepth && sim.tanks.some((t) => t.ventOpen);
      if (!diving) {
        this.changePending = false;
        this.boostForChange(k.depth, sp.depth, (line) => c.addLog(line, 'info'));
      }
    }
    // Nearly hard over counts too: a boat stuck at 24° of 25° is just as stuck. The depth integral stops at 90 %
    // (autopilot.ts), so a stuck boat rests right there: the watch starts a little below.
    const hardOver = Math.abs(sim.commands.sternPlanes) >= CONN.stallPlanes * c.autopilot.tuning.pitch.maxPlanes;
    // Filling the main ballast (diving from the surface) the boat is held up by air, not short of speed.
    const filling = sim.tanks.some((t) => t.ventOpen);
    const stuck = c.ap.depth && !this.surfaceHold && !filling && Math.abs(err) > CONN.stallMinError && hardOver && Math.abs(k.depthRate) < 0.05 && k.u >= 0;
    // On or near the bottom the planes are not what holds the boat: no engine boost into the ground.
    const nearBottom = sim.t - lastGroundedAt < CONN.groundedQuiet || sim.ground(sim.y[0]!, sim.y[1]!) - (k.depth + sim.cfg.hull.radius) < CONN.nearBottom;
    // Land ahead: the crew has stopped for it (trimAssist.ts, `watchWall`); a boost would end at once.
    this.stalled = stuck && !nearBottom && !c.assist.wallAhead ? this.stalled + DT : 0;
    if (this.stalled < CONN.stallTime || this.depthBoost || c.ascent.active || this.hovering) return;
    // Stopped on purpose (quiet): the crew hovers if it has the trim (returned above once it does); a player
    // handling the trim is told how. Where hovering is not possible (shallow, ballast not full) the engine helps.
    const stopped = c.ap.speed && sp.speed >= 0 && sp.speed <= HOVER.maxOrderedSpeed;
    // The player has the shaft stopped and the crew the trim: it sinks slowly on the compensation to where
    // it hovers (trimAssist.ts, `watchDive`), so the planes are not what is wrong.
    const shaftStopped = !c.ap.speed && Math.abs(c.manual.rpm) < 1 && Math.abs(k.u) < HOVER.startSpeed;
    if (shaftStopped && c.options.crew.trim && this.depthGoal >= HOVER.minDepth) return;
    if (stopped && !c.options.crew.trim) {
      if (sim.t - this.lastStallHint > CONN.stallHintEvery) {
        this.lastStallHint = sim.t;
        c.addLog(T`Ubåten har ingen fart, så djuprodren verkar inte. Ändra djupet med In och Ut i panelen Trim, eller öka farten.`, 'error');
      }
    } else if (c.ap.speed && sp.speed >= 0 && sp.speed < CONN.planesSpeed) {
      if (c.options.crew.safetyNet && (this.seawayBarred || c.assist.landAheadAt(CONN.planesSpeed))) return;
      this.depthBoost = true;
      this.boostKnots = CONN.planesSpeed;
      this.boostSpeed = sp.speed;
      this.boostHeld = this.boostEndedAt !== null && this.boostEndedAt.depth === sp.depth && this.boostEndedAt.speed === sp.speed;
      this.boostEndedAt = this.boostHeld ? { depth: sp.depth, speed: sp.speed } : null;
      c.resetDepthLoops();
      c.addLog(
        this.boostHeld
          ? T`Djuprodren orkar inte heller nu. Maskinen håller ${CONN.planesSpeed} knop tills djup eller fart ändras.`
          : T`Djuprodren orkar inte vid den här farten. Maskinen ökar till ${CONN.planesSpeed} knop tills djupet är nått.`,
        'info',
      );
    } else if (!c.ap.speed && k.u < CONN.planesSpeed * KNOT && sim.t - this.lastStallHint > CONN.stallHintEvery) {
      // Only the player's own speed can be too low here: the crew already has at least 4 knots ordered and
      // may still be speeding up (or backing off from Stopp), and was told to "increase" it.
      this.lastStallHint = sim.t;
      c.addLog(T`Djuprodren orkar inte vid den här farten. Öka till minst ${CONN.planesSpeed} knop.`, 'error');
    } else if (k.u >= CONN.planesSpeed * KNOT && !c.options.crew.trim && sim.t - this.lastStallHint > CONN.stallHintEvery) {
      // With way on the planes still do not hold it: the boat is out of trim, and the player has the trim.
      this.lastStallHint = sim.t;
      c.addLog(T`Djuprodren orkar inte trots farten: ubåten är ur trim. Kompensera med In eller Ut i panelen Trim.`, 'error');
    }
  }

  /** Ends the boost in hand (`reached`: at its depth target, so that a second stall there keeps it). */
  private endBoost(reached: boolean): void {
    const c = this.ctrl;
    const sp = c.setpoints;
    this.depthBoost = false;
    this.boostSettled = 0;
    this.boostHeld = false;
    this.boostEndedAt = reached && !this.sinkBoost && !this.seaBoost ? { depth: sp.depth, speed: sp.speed } : null;
    this.sinkBoost = false;
    this.changeBoost = false;
    if (this.seaBoost) this.seaBoostEnded = c.sim.t;
    this.seaBoost = false;
    this.changePending = false;
    // The depth and pitch integrals hold a bow angle for the old speed.
    c.resetDepthLoops();
  }

  /** The boat has touched the ground: the crew's own speed (a boost) ends with it, so that Stopp stops (controller.ts). */
  onGrounding(): void {
    if (this.depthBoost) this.endBoost(false);
    this.changePending = false;
  }

  /** See `CONN.sinkPast`. Call once per step, after `watchDepthStall`. */
  watchSinking(k: Kinematics, lastGroundedAt: number): void {
    const c = this.ctrl;
    const sim = c.sim;
    // On or near the bottom the engine would drive it into the ground (as in `watchDepthStall`).
    const nearBottom = sim.t - lastGroundedAt < CONN.groundedQuiet || sim.ground(sim.y[0]!, sim.y[1]!) - (k.depth + sim.cfg.hull.radius) < CONN.nearBottom;
    const sp = c.setpoints;
    // Slower ordered than the speed the crew would run for it: Sakta fram is exactly `planesSpeed`, and with a
    // leak there the boat got no help (3 and 5 knots came through, 4 knots sank 60 m to the bottom).
    const slow = c.ap.speed ? sp.speed >= 0 && sp.speed < CONN.diveSpeed : Math.abs(k.u) < CONN.planesSpeed * KNOT;
    // A protection like the emergency blow: part of the safety net ("Nödblåsning" locks it off).
    const sinking =
      c.options.crew.safetyNet && !nearBottom && c.ap.depth && slow && !this.depthBoost && !c.ascent.active && !c.blowCommitted &&
      k.depth > this.depthGoal + CONN.sinkPast && k.depthRate > CONN.sinkRate && !sim.tanks.some((t) => t.blowOpen);
    this.sinking = sinking ? this.sinking + DT : 0;
    if (this.sinking < CONN.sinkTime) return;
    this.sinking = 0;
    if (c.ap.speed) {
      // Land ahead: the engine would drive it there, so the air must carry it. Left to sink (the flooding watch
      // blows only for much water), a leaking boat stopped for land went from 160 m to the bottom at 240 m.
      if (c.assist.wallAhead || c.assist.landAheadAt(CONN.diveSpeed)) {
        if (Math.abs(k.u) >= CONN.planesSpeed * KNOT || sim.telemetry().netBuoyancy > -CONN.sinkHeavy * 9.81) return;
        c.addLog(T`Ubåten sjunker förbi ${Math.round(this.depthGoal)} m, och med land förut kan maskinen inte bära den: besättningen blåser huvudballasten.`, 'error', 'assist');
        c.submit({ kind: 'surface' }, 'assist');
        return;
      }
      this.depthBoost = true;
      this.boostKnots = CONN.diveSpeed;
      this.boostSpeed = sp.speed;
      // Not over at the target: the water inside must be pumped out first (`sinkBoost`).
      this.boostHeld = false;
      this.boostEndedAt = null;
      this.boostSettled = 0;
      this.sinkBoost = true;
      c.resetDepthLoops();
      const past = Math.round(this.depthGoal);
      c.addLog(
        sp.speed < CONN.planesSpeed
          ? T`Ubåten sjunker förbi ${past} m utan fart. Maskinen går ${CONN.diveSpeed} knop så att djuprodren bär den.`
          : T`Ubåten sjunker förbi ${past} m: ${kn(sp.speed)} knop bär den inte. Maskinen går ${CONN.diveSpeed} knop så att djuprodren bär den.`,
        'error',
      );
    } else if (sim.t - this.lastSinkHint > CONN.stallHintEvery) {
      this.lastSinkHint = sim.t;
      c.addLog(T`Ubåten sjunker förbi ${Math.round(this.depthGoal)} m utan fart. Ge fart framåt, minst ${CONN.planesSpeed} knop, eller blås huvudballasten.`, 'error');
    }
  }

  /** See `CONN.seaLift`. Call once per step, after `watchSinking`. */
  watchSeaLift(): void {
    const c = this.ctrl;
    const sim = c.sim;
    if (sim.waves.length === 0 || c.assist.seaError < CONN.seaLift) return;
    if (!c.ap.depth || c.ascent.active || c.blowCommitted || c.assist.wallAhead || this.hovering) return;
    if (c.ap.speed) {
      const v = c.setpoints.speed;
      if (this.depthBoost || v < 0 || v >= CONN.seaLiftSpeed || sim.t - this.seaBoostEnded < CONN.seaQuiet) return;
      if (this.groundedLately()) return;
      // Nor on the course the crew gave up its way in the seaway on, for land ahead (`watchSeawayLand`).
      if (this.seawayBarred) return;
      if (c.options.crew.safetyNet && c.assist.landAheadAt(CONN.seaLiftSpeed)) return;
      this.depthBoost = true;
      this.seaBoost = true;
      this.boostKnots = CONN.seaLiftSpeed;
      this.boostSpeed = v;
      this.boostHeld = false;
      this.boostEndedAt = null;
      this.boostSettled = 0;
      c.resetDepthLoops();
      c.addLog(T`Sjögången lyfter ubåten. Maskinen går ${this.runSpeed()} knop tills den är tillbaka på ${Math.round(this.depthGoal)} m.`, 'info');
    } else if (sim.kinematics().u < CONN.seaLiftSpeed * KNOT && sim.t - this.lastSeaHint > CONN.stallHintEvery) {
      this.lastSeaHint = sim.t;
      c.addLog(T`Sjögången lyfter ubåten. Öka farten eller gå djupare.`, 'error');
    }
  }

  /**
   * A dive from the surface with the crew handling the speed, ordered below `diveSpeed`: the crew runs
   * the engine at `diveSpeed` until the target is reached, as for planes that stall (`watchDepthStall`),
   * then goes back to the ordered speed (and hovers there if stopped). Stopped, the boat sank on the
   * compensating tank alone and could not be caught before it was far past periscope depth.
   */
  onDive(): void {
    const c = this.ctrl;
    const sp = c.setpoints;
    if (!c.ap.speed || !c.ap.depth || this.depthBoost || sp.speed < 0 || sp.speed >= CONN.diveSpeed) return;
    this.depthBoost = true;
    this.boostKnots = CONN.diveSpeed;
    this.boostSpeed = sp.speed;
    this.boostHeld = false;
    this.boostEndedAt = null;
    this.boostSettled = 0;
    c.resetDepthLoops();
    c.addLog(T`Maskinen går ${CONN.diveSpeed} knop under dykningen, så att djuprodren biter.`, 'info');
  }

  // ------------------------------------------------------------- the plan

  /** What the boat is doing now and why (the helm's plan line and its details). */
  plan(): Plan {
    const c = this.ctrl;
    const sim = c.sim;
    const k = sim.kinematics();
    const sp = c.setpoints;
    const details: string[] = [];
    const hand = (['depth', 'heading', 'speed'] as const).filter((a) => !c.ap[a]);
    const goal = this.depthGoal;
    const target = sp.depth < CONN.diveTargetDepth ? T`ytan` : sp.depth <= PERISCOPE_DEPTH + CONN.periscopeBand && sp.depth >= CONN.diveTargetDepth ? T`periskopdjup` : `${Math.round(sp.depth)} m`;
    const speedNow = kn(Math.abs(k.u) / KNOT);
    const turning = c.ap.heading && Math.abs((((c.ascent.headingGoal() ?? sp.heading) - k.heading / DEG + 540) % 360) - 180) > 5;
    // The engine stopped and no way on: the course is ordered, but nothing turns the boat.
    const noSteerage = Math.abs(k.u) < CONN.noSteerage && (c.ap.speed ? this.runSpeed() === 0 : Math.abs(c.rpsCmd) < 0.01);
    // The boat goes the other way than the target (a hard turn, a sea that lifts it): said, not only the target.
    const away = goal > k.depth ? this.trend < 0 : this.trend > 0;
    const blowing = sim.tanks.some((t) => t.blowOpen);
    const venting = sim.tanks.some((t) => t.ventOpen);
    let mode: Manoeuvre;
    let text: string;
    const cs = this.crewSpeed();

    if (hand.length === 3) {
      mode = 'hand';
      text = T`Du styr roder, djuproder och varvtal själv.`;
    } else if (c.blowCommitted) {
      mode = 'emergency';
      text = this.blowStopped ? T`Nödblåsning: upp till ytan, maskinen stoppad.` : T`Nödblåsning: upp till ytan.`;
      if (this.blowStopped) details.push(T`Luften lyfter ubåten. Med fart i den snabba stigningen går fören ned, så maskinen står still tills ubåten är uppe.`);
    } else if (blowing || c.blowingOnRise) {
      mode = 'surfacing';
      text = blowing ? T`Blåser huvudballasten för ytläge.` : T`Stiger på djuprodren, blåser på ${15} m.`;
    } else if (c.ascent.phase) {
      mode = 'ascent';
      const p = c.ascent.phase;
      text =
        p === 'rise'
          ? T`Stiger mot 35 m i ${kn(this.runSpeed())} knop.`
          : p === 'listen'
            ? T`Lyssnar på 35 m och girar för att höra akterut.`
            : p === 'hold'
              ? T`Stark kontakt: väntar på 35 m.`
              : T`Går upp till ${target} i ${kn(this.runSpeed())} knop.`;
      details.push(T`Från djupet: upp till 35 m, under de största fartygens köl, lyssna runt och sedan upp.`);
    } else if (venting && k.depth < 15 && sp.depth >= CONN.diveTargetDepth) {
      mode = 'diving';
      text = T`Dyker: fyller huvudballasten, mot ${target}.`;
    } else if (this.surfaceHold) {
      mode = 'surfaced';
      text = this.asternKick ? T`I ytläge: fram för giren, sedan back ${kn(Math.abs(sp.speed))} knop.` : c.ap.speed && sp.speed !== 0 ? (sp.speed < 0 ? T`I ytläge, back ${kn(Math.abs(sp.speed))} knop.` : T`I ytläge, ${kn(Math.abs(sp.speed))} knop.`) : T`I ytläge.`;
    } else if (this.hovering) {
      mode = 'hovering';
      const left = Math.abs(Math.max(goal, HOVER.minDepth) - k.depth);
      // About 6 m a minute on the way (at most 0,12 m/s, slower at the start and the end).
      const minutes = Math.round(left / 6);
      text =
        left > 1
          ? T`Svävar mot ${Math.round(Math.max(goal, HOVER.minDepth))} m med kompenseringen${minutes >= 2 ? T`, ungefär ${minutes} min` : ''}.`
          : T`Svävar på ${Math.round(k.depth)} m.`;
      details.push(T`Utan fart verkar inte djuprodren: djupet ändras med vatten i kompenseringstanken.`);
      if (left > CONN.bigChange) details.push(T`Med fart går det fortare: med Sakta fram går besättningen ${CONN.changeSpeed} knop till djupet.`);
    } else if (this.crashStopping) {
      mode = 'stopping';
      text = T`Stopp: full back tills farten är av (${speedNow} knop).`;
    } else if (this.shoalBraking) {
      mode = 'stopping';
      text = T`Grunt förut: full back ned till ${kn(ASSIST.shoalSpeed)} knop (${speedNow} knop).`;
    } else if (this.coasting) {
      mode = 'coasting';
      text = T`Låter farten avta mot ${kn(this.runSpeed())} knop.`;
      details.push(T`Propellern backar inte: det är tystare och sparar batteriet. Med grunt förut bromsar besättningen med back.`);
    } else if (c.ap.speed && sp.speed < 0) {
      mode = 'astern';
      text = T`Back ${kn(-sp.speed)} knop.`;
      details.push(T`Akterut verkar rodren omvänt, och djupbyten görs med liten vinkel.`);
    } else if (this.seaBoost) {
      mode = 'boost';
      text = T`Sjögången lyfter ubåten: går ${kn(this.runSpeed())} knop ned till ${target}.`;
      details.push(T`Vågorna suger ubåten mot ytan, mer ju grundare den ligger. Besättningen tar in vatten mot det, och farten ger djuprodren kraft så länge.`);
    } else if (this.seawayHeld && !this.depthBoost) {
      mode = 'holding';
      text =
        sp.speed <= HOVER.maxOrderedSpeed
          ? T`Kan inte stoppa i sjögången här: går ${kn(this.runSpeed())} knop på ${target}.`
          : T`Sjögången kräver ${kn(this.runSpeed())} knop på ${target}.`;
    } else if (this.depthBoost && this.changeBoost) {
      mode = 'changeDepth';
      if (away) text = goal > k.depth ? T`Stiger, ska ned till ${target}.` : T`Sjunker, ska upp till ${target}.`;
      else text = goal > k.depth ? T`Går ned till ${target} i ${kn(this.boostKnots)} knop.` : T`Går upp till ${target} i ${kn(this.boostKnots)} knop.`;
      details.push(T`Ett stort djupbyte går fortare med fart: besättningen går ${kn(this.boostKnots)} knop tills djupet är nått och sedan ${kn(sp.speed)} knop igen.`);
    } else if (this.depthBoost) {
      mode = 'boost';
      text = T`Ökar till ${kn(this.boostKnots)} knop så att djuprodren biter, mot ${target}.`;
    } else if (Math.abs(goal - k.depth) > 1.5 && c.ap.depth) {
      mode = 'changeDepth';
      if (away) text = goal > k.depth ? T`Stiger, ska ned till ${target}.` : T`Sjunker, ska upp till ${target}.`;
      else text = goal > k.depth ? T`Går ned till ${target}.` : T`Går upp till ${target}.`;
    } else if (c.ap.depth && goal >= CONN.diveTargetDepth && goal <= PERISCOPE_DEPTH + CONN.periscopeBand) {
      mode = 'periscope';
      text = T`På periskopdjup.`;
    } else if (c.ap.depth) {
      mode = 'holding';
      text = T`Håller ${Math.round(goal)} m.`;
    } else {
      // On Hand nobody holds anything: "HÅLLER … 45 m" stood there while the boat sank 25 m a minute.
      mode = 'hand';
      const depth = Math.round(k.depth);
      text = this.trend > 0 ? T`Djuprodret för hand, sjunker, ${depth} m.` : this.trend < 0 ? T`Djuprodret för hand, stiger, ${depth} m.` : T`Djuprodret för hand, ${depth} m.`;
    }
    if (turning && noSteerage) {
      text = T`${text} Kursen ${deg3(c.ascent.headingGoal() ?? sp.heading)}° kräver fart.`;
    } else if (turning && !(mode === 'ascent' && c.ascent.phase === 'listen')) {
      text = T`${text.replace(/\.$/, '')}, girar till ${deg3(c.ascent.headingGoal() ?? sp.heading)}°.`;
    }
    if (cs && mode !== 'boost' && mode !== 'ascent' && !this.changeBoost) details.push(T`Maskinen går ${kn(cs.knots)} knop i stället för ${kn(sp.speed)} (${cs.reason}).`);
    if (cs?.reason === 'land förut' || cs?.reason === 'land akterut') {
      details.push(
        cs.knots === 0
          ? T`Land rätt i ubåtens väg inom stoppsträckan: besättningen går inte dit. Gå åt andra hållet, och gir sedan undan.`
          : T`Land rätt i ubåtens väg: besättningen går högst ${ASSIST.aheadSlow} knop dit, och stoppar inom stoppsträckan.`,
      );
    }
    if (cs?.reason === 'grunt förut') details.push(T`Grunt förut: besättningen håller farten under ${ASSIST.shoalSpeed} knop tills botten inte stiger längre, också på Full fram.`);
    if (!cs && c.ap.speed && k.depth < CONN.diveTargetDepth && sp.speed > CONN.surfacedTop) details.push(T`I ytläge når ubåten bara ~${CONN.surfacedTop} knop: vågorna den gör tar resten av kraften, och batteriet töms. Neddykt går den fortare.`);
    if (cs?.reason === 'gir akterut') details.push(T`I ytläge girar besättningen i högst ${CONN.asternSubmerged} knop back: fortare svänger ubåten runt.`);
    if (cs?.reason === 'fram för giren') details.push(T`Akterut i ytläge sitter rodret i den ände som går först, och ett utslag ger avdrift i stället för gir. Besättningen går därför fram ${CONN.asternKick} knop, girar till kursen och backar sedan igen.`);
    if (cs?.reason === 'styrfart') details.push(T`I sjön räcker rodret inte i den beordrade farten: vågornas vridande kraft växer inte med farten, men rodrets gör det. Besättningen går därför ${CONN.steerSpeed} knop tills ubåten ligger på kursen.`);
    if (cs?.reason === 'för rodret') details.push(T`Runt 3 knop back i ytläge håller rodret inte kursen, så besättningen backar i den närmaste fart där det gör det.`);
    if (cs?.reason === 'back neddykt') details.push(T`Neddykt går besättningen högst ${CONN.asternSubmerged} knop back: akterut är ubåten instabil i stamp, och djuprodren orkar inte hålla djupet fortare.`);
    if (cs?.reason === 'sjögången' && !this.seaBoost) details.push(T`Vågornas sugkraft mot ytan växlar fortare än kompenseringspumpen hinner, så besättningen svävar inte här utan håller ${CONN.seawaySpeed} knop, och djuprodren håller djupet.`);
    if (cs?.reason === 'periskopdjup') details.push(T`Nära periskopdjup hålls farten under ${CONN.periscopeSpeed} knop: en snabb ubåt skjuter över, och periskopet syns.`);
    if (k.depth > CONN.diveTargetDepth && k.depth < CONN.gentleDepth && !this.surfaceHold && turning) details.push(T`Nära ytan girar ubåten med högst 15° roder, så att tornet inte bryter ytan.`);
    else if (turning && this.rudderLimit(k) < c.autopilot.tuning.heading.maxRudder) details.push(T`I hög fart girar ubåten med mindre roder: ett hårt roder kränger den, och då går den mot djupet.`);
    if (hand.length > 0 && hand.length < 3) {
      // One or two of the three: a template each, so that the English finds the names.
      const names = hand.map((a) => (a === 'depth' ? T`djuprodret` : a === 'heading' ? T`rodret` : T`varvtalet`));
      details.push(names.length === 1 ? T`Du styr ${names[0]!} själv.` : T`Du styr ${names[0]!} och ${names[1]!} själv.`);
    }
    return { mode, text, details };
  }
}
