/**
 * PID autopilots for depth, heading and speed. Deterministic; called once
 * per simulation step with the fixed dt.
 *
 * Depth is a cascade: an outer depth loop commands a pitch angle and an
 * inner pitch loop moves the stern planes. Plane and rudder gains are
 * scheduled with 1/U² because fin lift grows with U².
 *
 * Astern the water meets the fins from behind, so a rudder or plane angle
 * turns the boat the other way, and a bow-down boat rises instead of
 * diving. The depth and heading loops then flip the sign of their output
 * and of the pitch reference. The direction switches with hysteresis
 * around zero speed, and the loops are reset when it does.
 */
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/**
 * Depth rate [m/s] below which the depth counts as standing still (the depth
 * integral works outside its zone). Small enough that a slow approach (a few
 * cm/s) does not count: integrating through it overshot the target.
 */
const DEPTH_STEADY_RATE = 0.005;

export class PID {
  private integral = 0;
  /**
   * @param integralZone integrate only while |error| is below this value, so
   *   long transients (e.g. a 100 m depth change) do not wind up the integral.
   */
  constructor(
    public kp: number,
    public ki: number,
    public kd: number,
    public outMin: number,
    public outMax: number,
    public integralZone = Infinity,
  ) {}

  /**
   * @param error     setpoint − measurement
   * @param rate      time derivative of the measurement (derivative on measurement)
   * @param integrate override the integral zone: true integrates outside it too, false not at all
   */
  update(error: number, rate: number, dt: number, feedForward = 0, gainScale = 1, integrate?: boolean): number {
    const unsat = feedForward + gainScale * (this.kp * error + this.ki * this.integral - this.kd * rate);
    const out = clamp(unsat, this.outMin, this.outMax);
    // Conditional integration (anti-windup): only integrate when not pushing further into saturation.
    const saturatedHigh = unsat > this.outMax && error > 0;
    const saturatedLow = unsat < this.outMin && error < 0;
    if (!saturatedHigh && !saturatedLow && (integrate ?? Math.abs(error) < this.integralZone)) this.integral += error * dt;
    return out;
  }

  reset(): void {
    this.integral = 0;
  }
}

export const wrapAngle = (a: number): number => {
  let x = (a + Math.PI) % (2 * Math.PI);
  if (x < 0) x += 2 * Math.PI;
  return x - Math.PI;
};

const DEG = Math.PI / 180;
/** Heading errors beyond this [rad] keep the turn's direction (see `Autopilot.rudder`). */
const REVERSAL = 170 * DEG;

export const AUTOPILOT_TUNING = {
  /**
   * Depth → pitch reference [rad per m], [rad per m·s], [rad per m/s]. The
   * integral works only within 1.5 m of the target: integrating through the
   * approach wound up a bow-up reference, and a climb to periscope depth at
   * 4 knots overshot by ~6 m and broke the surface. With kd = 0.45 and
   * ki = 0.0004 the approach was slow (time constant ~80 s at 4 knots, the
   * last 5 m in 2–3 minutes) and the integral, faster than the loop, swung
   * the boat ±2–3 m about periscope depth for good after a climb. Now
   * 40 → 13 m at 4 knots takes ~4.5 min with < 1 m overshoot.
   */
  depth: { kp: 0.02, ki: 0.0001, kd: 0.3, maxPitch: 12 * DEG, integralZone: 1.5 },
  /** Pitch → stern planes [rad/rad], [rad/(rad s)], [rad/(rad/s)]. */
  pitch: { kp: 1.6, ki: 0.06, kd: 5.0, maxPlanes: 25 * DEG, integralZone: 5 * DEG },
  /** Heading → rudder. */
  heading: { kp: 1.2, ki: 0.01, kd: 18, maxRudder: 25 * DEG, integralZone: 10 * DEG },
  /**
   * Speed → shaft speed correction [rev/s per m/s], around the steady shaft
   * speed. The correction may reach full shaft speed, so that stopping or
   * going from ahead to astern uses the propeller as a brake. The command is
   * limited to the shaft's limits (see `rps`), and the integral stops there.
   */
  speed: { kp: 1.0, ki: 0.03, integralZone: 0.5 },
  /**
   * Going ahead slower than `below` [m/s] the depth loop's pitch reference has the other sign, and between
   * `below` and `above` it goes through zero. Under the planes' reversal speed their lift moves the whole boat
   * more than the pitch they give it does (the pitch they can hold against the righting moment goes with u²,
   * the depth rate it gives with u³): dive planes lift the stern, and the boat rises bow down. With the sign
   * for speed the loop fed its own error: from a neutral, level boat at 2 knots the planes wound to 24° dive
   * while the boat rose 2.3 m, and the crew ended at 4 knots for good (`Conn.watchDepthStall`). Measured: the
   * usual sign holds the depth at 3 knots (1.54 m/s) and diverges at 2.5 (1.29 m/s); with 10° of planes a neutral
   * boat neither rises nor sinks at 1.47 m/s at 100 m and 1.44 m/s at 30 m, and makes under 1 cm/s from 1.3 to
   * 1.55 m/s. The band lies around that speed and is narrow: with 1.3–1.5 the reference was next to nothing over
   * all of 2.6–2.9 knots, and at 2.75 knots the boat hung 0.3–1 m off its depth for minutes (the planes idle, so
   * no stall was seen and no speed borrowed either). // APPROX
   */
  slowPlanes: { below: 1.42, above: 1.48 },
  /**
   * The speed the band is read with is smoothed over this time [s]: in a seaway the speed through the water swings
   * ±0.2 m/s with each wave, and at 2.8 knots that took it across the band and back with every wave, the pitch
   * reference changing sign each time (the planes travelled 300° a minute at 16 m in a moderate sea, against 115–125°
   * at 2.4 and 3.2 knots). The reversal is a matter of the steady speed, not of a wave's orbit. The smoothed speed
   * is never more than `slowPlanesSwing` [m/s] from the speed itself: getting under way from a stop it lagged, the
   * planes worked the wrong way up to 3 m/s, and a boat ordered 10 m down went 3.7 m up first.
   */
  slowPlanesFilter: 20,
  slowPlanesSwing: 0.2,
  /** Largest pitch reference astern [rad]: depth changes stern first are kept gentle. */
  maxPitchAstern: 5 * DEG,
  /**
   * Heading gain multiplier astern. With the Munk moment's sign changing astern (`angleOfAttackMoments`) the
   * boat is unstable in yaw going stern first, and the rudder, far forward of the flow, has to catch it sooner.
   * The same factor as the Swift port (milestone 9).
   */
  headingAsternGain: 2,
  /**
   * Stern first on the surface (`asternRudder`): rudder = slide gain · (v + arm·r, smoothed over `filter` s) +
   * heading gain · course error, the state feedback of a linear model of v, r and the course at each speed
   * (docs/fysikmodell.md, "Back"; the slow mode placed at time constants of 100–200 s, since the rudder barely
   * reaches it). The rudder's hold on the slow mode changes sign at ~1.65 m/s (`split`), where the hull's side force
   * takes the boat at the rudder itself, so there are two sets:
   * `low` (below `split`): slide gain `slide` [rad per m/s], heading gain `heading`·(`headingAt` − |u|) within
   * `headingMin`…`headingMax` [rad/rad];
   * `high`: slide gain `slide`/(|u| − `from`), at most `slideMax` [rad per m/s], heading gain `heading` times it.
   * The course error counts up to `near`; beyond it a turn is the heading loop's under `turnSpeed` [m/s] (in a sea:
   * in a calm the crew goes ahead for the turn, `CONN.asternKick`).
   */
  asternSurface: {
    below: 6,
    filter: 4,
    near: 6 * DEG,
    turnSpeed: 1.8,
    split: 1.65,
    low: { slide: -45, arm: 8.2, heading: 14, headingAt: 1.4, headingMin: 1, headingMax: 8 },
    high: { slide: 13.5, from: 1.63, slideMax: 50, arm: 9, heading: 0.0085 },
  },
  /** Speed through the water [m/s] beyond which the loops switch to astern (−) or ahead (+). */
  directionHysteresis: 0.2,
  /** Reference speed for gain scheduling [m/s] and maximum gain multiplier. */
  scheduleSpeed: 4,
  maxGainScale: 3,
  /**
   * The pitch loop's gain grows with the speed above `scheduleSpeed` (on top of the schedule with 1/U²), at
   * most this many times. The planes' lift grows with U², but so does what they work against: the Munk moment
   * of the angle of attack and the hull's lift. With the gain as for 4 m/s the boat lay a few degrees off the
   * pitch reference, and at 19 knots 50 → 80 m was within 0.5 m only after 384 s.
   */
  maxPitchBoost: 2,
  /** Shaft speed command slew rate [rev/s per s]. */
  rpsSlew: 0.15,
  /**
   * …and the rate at which the command goes astern in a stop from headway (`Conn.crashStopping`: Stopp, and the
   * crew's stops for land): the reversal of an electric motor, which its torque limits and not a ramp. With the
   * shaft's inertia (2π·J·0,5 = 63 kNm) and the propeller turning astern against the way on, the motor peaks at
   * 145 kNm of its 160 kNm in a stop from 19 knots and never meets the limit (measured; at 0,8 it does): 240 rpm
   * ahead to 180 rpm astern in 14 s. Not for other speed changes, not for a stop from sternway, and not for the
   * way back to zero at the end of the stop, which `CONN.stopEase` is tuned for. APPROX.
   */
  rpsSlewStop: 0.5,
  /**
   * …but not with the bow more than this far up [rad] close over the bottom (`rpsSlewStopKeel`): the screw going
   * astern pushes along the hull, and with the bow 10° up, climbing over rising ground when the crew stops for
   * land, the fast reversal took the boat from rising 0,17 m/s to sinking 0,1 m/s in 15 s, whatever it weighed,
   * and it settled on the bottom 5–7 m below (7 of 12 runs east on the West Coast at 5–10 knots; none with this,
   * least water under the keel 3,0–8,2 m). The safety net's stopping distances are still those of the slower
   * reversal. 8° measured the same. APPROX.
   */
  rpsSlewStopPitch: 5 * (Math.PI / 180),
  /**
   * …the pitch smoothed over this [s]: at periscope depth in a rough sea the waves pitch the boat more than that
   * every few seconds, and a stop there is not a stop in a climb (taken as it was, the crew's stop before a bank
   * ran on 90 m further).
   */
  rpsSlewStopPitchTau: 10,
  /**
   * …and only with less water than this under the keel [m]: twice what the boat sank after those stops, and then
   * some. With water under it the push down costs nothing, and the shorter stop is worth more (climbing towards a
   * bank from periscope depth, the slower stop left the boat 90 m nearer it, with no room to turn away). APPROX.
   */
  rpsSlewStopKeel: 15,
} as const;

export interface AutopilotInput {
  depth: number;
  depthRate: number;
  pitch: number;
  pitchRate: number;
  heading: number;
  yawRate: number;
  speed: number;
  /** Speed sideways through the water [m/s], positive to starboard. */
  sway?: number;
}

export class Autopilot {
  readonly depthPid: PID;
  readonly pitchPid: PID;
  readonly headingPid: PID;
  readonly speedPid: PID;
  /** +1 ahead, −1 astern (see `direction()`). */
  private dir: 1 | -1 = 1;
  /** The planes were (nearly) hard over at the last step: the depth loop's pitch reference is out of reach. */
  private planesHardOver = false;

  constructor(readonly tuning = AUTOPILOT_TUNING) {
    const t = tuning;
    this.depthPid = new PID(t.depth.kp, t.depth.ki, t.depth.kd, -t.depth.maxPitch, t.depth.maxPitch, t.depth.integralZone);
    this.pitchPid = new PID(t.pitch.kp, t.pitch.ki, t.pitch.kd, -t.pitch.maxPlanes, t.pitch.maxPlanes, t.pitch.integralZone);
    this.headingPid = new PID(t.heading.kp, t.heading.ki, t.heading.kd, -t.heading.maxRudder, t.heading.maxRudder, t.heading.integralZone);
    this.speedPid = new PID(t.speed.kp, t.speed.ki, 0, -Infinity, Infinity, t.speed.integralZone);
  }

  private gainScale(speed: number): number {
    const u = Math.max(0.5, Math.abs(speed));
    return Math.min(this.tuning.maxGainScale, (this.tuning.scheduleSpeed / u) ** 2);
  }

  /** See `maxPitchBoost`. */
  private pitchBoost(speed: number): number {
    return Math.min(this.tuning.maxPitchBoost, Math.max(1, Math.abs(speed) / this.tuning.scheduleSpeed));
  }

  /**
   * +1 ahead, −1 astern. Switches only when the speed through the water has
   * passed ±`directionHysteresis`; on a switch the depth, pitch and heading
   * loops are reset, since their integrals hold fin angles for the old
   * direction. Deterministic: depends only on the speeds passed in.
   */
  direction(speed: number): 1 | -1 {
    const h = this.tuning.directionHysteresis;
    const next = this.dir === 1 ? (speed < -h ? -1 : 1) : speed > h ? 1 : -1;
    if (next !== this.dir) {
      this.dir = next;
      this.depthPid.reset();
      this.pitchPid.reset();
      this.headingPid.reset();
    }
    return this.dir;
  }

  /**
   * Stern planes command [rad], positive = dive. `pitchLimit` caps the pitch reference both ways,
   * `diveLimit` only bow down going ahead [rad].
   */
  planes(targetDepth: number, s: AutopilotInput, dt: number, pitchLimit?: number, diveLimit?: number): number {
    const dir = this.direction(s.speed);
    // Deeper target → positive error → negative pitch reference ahead (bow down),
    // positive astern (stern down, the end the boat is moving towards).
    const own = dir === 1 ? this.tuning.depth.maxPitch : this.tuning.maxPitchAstern;
    const maxPitch = pitchLimit === undefined ? own : Math.min(own, pitchLimit);
    // The depth integral works within its zone, and also outside it once the depth stands still (a boat
    // resting 2 m off the target is not a transient), but never while the planes are hard over (wind-up).
    const err = targetDepth - s.depth;
    const zone = this.tuning.depth.integralZone;
    const integrate = !this.planesHardOver && (Math.abs(err) < zone || Math.abs(s.depthRate) < DEPTH_STEADY_RATE);
    const maxDive = dir === 1 && diveLimit !== undefined ? Math.min(maxPitch, diveLimit) : maxPitch;
    const pitchRef = this.slowPlanes(s.speed, dir, dt) * clamp(-dir * this.depthPid.update(err, s.depthRate, dt, 0, 1, integrate), -maxDive, maxPitch);
    // Pitch above reference → bow down: planes dive (positive) ahead, rise astern.
    const planes = dir * this.pitchPid.update(s.pitch - pitchRef, -s.pitchRate, dt, 0, this.gainScale(s.speed) * this.pitchBoost(s.speed));
    this.planesHardOver = Math.abs(planes) >= 0.9 * this.tuning.pitch.maxPlanes;
    return planes;
  }

  /**
   * The sign and size of the pitch reference with the speed ahead (see `slowPlanes` in the tuning): 1 from `above`,
   * −1 below `below`, and through level pitch between them, by the speed smoothed over `slowPlanesFilter`. Exactly 1
   * at the speeds the boat is driven at.
   */
  private slowPlanes(speed: number, dir: 1 | -1, dt: number): number {
    const t = this.tuning.slowPlanes;
    const before = this.slowSpeed;
    const follow = Number.isNaN(before) ? speed : before + (speed - before) * Math.min(1, dt / this.tuning.slowPlanesFilter);
    // Never further behind than a wave swings it: a boat gathering way is past the band when it is.
    const smooth = clamp(follow, speed - this.tuning.slowPlanesSwing, speed + this.tuning.slowPlanesSwing);
    this.slowSpeed = smooth;
    if (dir !== 1 || (speed >= t.above && smooth >= t.above)) return 1;
    return 2 * clamp((smooth - t.below) / (t.above - t.below), 0, 1) - 1;
  }

  /** The speed ahead as `slowPlanes` reads it [m/s]: smoothed, so that a wave does not take it across the band. */
  private slowSpeed = NaN;

  /** How the hull slides sideways forward of midships, smoothed [m/s] (`asternRudder`). */
  private slide = 0;

  /**
   * The rudder stern first on the surface. With the sail dry nothing holds the boat on its course, and the rudder
   * sits at the end that goes first, about where the boat pivots: it moves the slow swing of the boat only a little,
   * and a helmsman who steers hard by the course alone (the gain was 2 rad/rad, ten times what the boat can follow)
   * drives the slide up until the rudder lies hard over and the boat goes round in a circle. He steers by the bow's
   * slide first and by the course gently (`asternSurface`).
   */
  private asternRudder(err: number, s: AutopilotInput, dt: number, most: number): number {
    const t = this.tuning.asternSurface;
    const u = Math.abs(s.speed);
    const low = u < t.split;
    const arm = low ? t.low.arm : t.high.arm;
    this.slide += ((s.sway ?? 0) + arm * s.yawRate - this.slide) * Math.min(1, dt / t.filter);
    const gain = low ? t.low.slide : Math.min(t.high.slideMax, t.high.slide / (u - t.high.from));
    const heading = low ? clamp(t.low.heading * (t.low.headingAt - u), t.low.headingMin, t.low.headingMax) : t.high.heading * gain;
    return clamp(gain * this.slide + heading * clamp(err, -t.near, t.near), -most, most);
  }

  /** Rudder command [rad], positive = starboard. */
  rudder(targetHeading: number, s: AutopilotInput, dt: number, maxRudder?: number): number {
    const dir = this.direction(s.speed);
    // A smaller limit (near the surface) is the PID's own, so its integral stops there too.
    const most = Math.min(this.tuning.heading.maxRudder, maxRudder ?? Infinity);
    this.headingPid.outMin = -most;
    this.headingPid.outMax = most;
    let err = wrapAngle(targetHeading - s.heading);
    // A new course starts a new turn, the short way round: the sign of the last turn's overshoot (or of a wave's
    // yaw) sent a following near-reversal up to 190° the long way.
    if (targetHeading !== this.turnTarget) {
      this.turnTarget = targetHeading;
      this.turnSign = 0;
    }
    // Near a reversal (±180°) the wrapped error flips sign each time the heading crosses the far side,
    // and the boat stood still on its old course: keep turning the way it started.
    if (Math.abs(err) > REVERSAL && this.turnSign !== 0) err = this.turnSign * Math.abs(err);
    else if (Math.abs(err) > DEG) this.turnSign = Math.sign(err);
    // Near the course stern first on the surface: held by the bow's slide. A turn there is the PID's.
    if (dir === -1 && s.depth < this.tuning.asternSurface.below) {
      const t = this.tuning.asternSurface;
      const held = this.asternRudder(err, s, dt, most);
      // Too fast for a turn: gently towards the course until the crew has slowed down (conn.ts, `asternTurn`).
      if (Math.abs(err) < t.near || Math.abs(s.speed) > t.turnSpeed) return held;
    }
    return dir * this.headingPid.update(err, s.yawRate, dt, 0, this.gainScale(s.speed) * (dir === 1 ? 1 : this.tuning.headingAsternGain));
  }

  /** The way the heading autopilot is turning (+1 starboard, −1 port), kept through a reversal. */
  private turnSign = 0;
  /** The course `turnSign` belongs to [rad]. */
  private turnTarget = NaN;

  /**
   * Shaft speed command [rev/s] around a feed-forward value, within the
   * shaft's limits [rev/s]. The limits are the PID's own, so it stops
   * integrating at them: a target out of reach (full ahead, 19 knots) then
   * winds nothing up that would spoil the next, lower target.
   */
  rps(targetSpeed: number, feedForward: number, s: AutopilotInput, dt: number, minRps = -Infinity, maxRps = Infinity): number {
    this.speedPid.outMin = minRps;
    this.speedPid.outMax = maxRps;
    return this.speedPid.update(targetSpeed - s.speed, 0, dt, feedForward);
  }
}
