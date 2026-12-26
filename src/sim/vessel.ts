/**
 * Other vessels: surface ships that follow a route at constant speed with a
 * limited rate of turn. Kinematic, deterministic and cheap, so the world can
 * hold many of them.
 *
 * A blow from the submarine (`push`) gives the ship speed, sway and a rate of turn on top of the route
 * following, in three degrees of freedom with the mass and damping in vesselHull.ts. After a collision it backs
 * until it lies still, lies still for a while and then goes on when no boat lies in its way (`collided`, `blocked`),
 * or after a longer wait round the boat (`detour`). From the Swift port (milestone 10).
 *
 * Under way the ship keeps a lookout (`World.lookout`): for a boat it sees in its lane, or one it has struck
 * (`wary`), it goes round where there is water (`detour`) or stops and waits (`giveWay`).
 */
import { COLLISION } from './config/collision';
import { ENVIRONMENT } from './config/environment';
import type { Vec3 } from './math/vec3';
import { vesselContactPoints, vesselDecay, vesselHull, vesselMass, type VesselHull, type VesselMass } from './vesselHull';

/** 'sail': a sailing yacht, nearly silent. */
export type VesselKind = 'freighter' | 'ferry' | 'fishing' | 'sail';

/** A trawl towed behind a fishing boat: its mouth `distance` metres astern, `width` wide, from `top` to `bottom` metres deep. */
export interface TrawlDef {
  distance: number;
  width: number;
  top: number;
  bottom: number;
}

export interface VesselDef {
  id: string;
  /** Swedish display name. */
  name: string;
  kind: VesselKind;
  /** Length, beam and draft [m]. */
  length: number;
  beam: number;
  draft: number;
  /** Speed through the water [m/s]. */
  speed: number;
  /** Largest rate of turn [rad/s]. */
  turnRate: number;
  /** Waypoints [north, east] [m]. */
  route: [number, number][];
  /** After the last waypoint: start again from the first ('loop') or turn back along the route ('shuttle'). */
  repeat: 'loop' | 'shuttle';
  /** Shaft speed of the propeller [rev/s], for the sound. */
  propellerRps: number;
  /** Number of propeller blades. */
  blades: number;
  /** A fishing boat towing a trawl (the boat can get caught in it: systems/snag.ts). */
  trawl?: TrawlDef;
  /** False: a ship that keeps no lookout for submarines (`World.lookout`): the tests of the blow itself. */
  lookout?: boolean;
}

export interface VesselState {
  north: number;
  east: number;
  /** Heading [rad, 0..2π]. */
  heading: number;
  speed: number;
  /** Stopping and going down. */
  sinking: boolean;
  /** How far it has gone down 0 (afloat) … 1 (gone). */
  sunk: number;
  /** Sway to starboard [m/s] and rate of turn [rad/s] after a blow, on top of the route. */
  sway: number;
  yawRate: number;
  /**
   * The mouth of the trawl [north, east], only for a vessel that tows one: `distance` astern at the start, and then
   * pulled after the vessel on a line of that length. It follows the vessel's track and cuts the corners on the
   * inside, no faster than the vessel goes; it does not swing round on a rigid arm when the vessel turns. It is in the
   * state so that the graphics draw the net where it is (`trawlPose`), also from a snapshot.
   */
  mouth?: [number, number];
}

/**
 * Where a vessel's trawl is: the mouth [north, east] and the direction of the tow, from the mouth to the vessel
 * [rad] (the heading with the line slack). A state without a mouth (a trawler that has not been stepped by this
 * program) has it straight astern.
 */
export function trawlPose(state: VesselState, trawl: TrawlDef): { mouth: [number, number]; bearing: number } {
  const m = state.mouth;
  if (!m) return { mouth: [state.north - trawl.distance * Math.cos(state.heading), state.east - trawl.distance * Math.sin(state.heading)], bearing: state.heading };
  const dn = state.north - m[0];
  const de = state.east - m[1];
  return { mouth: [m[0], m[1]], bearing: Math.hypot(dn, de) > 1 ? Math.atan2(de, dn) : state.heading };
}

/**
 * The ship's crew after a collision: backing until it lies still, then waiting this many seconds, and, when a boat
 * has lain in the way for too long, backing away this many metres before going round it.
 */
export type CollisionStop = { kind: 'stopping' } | { kind: 'waiting'; left: number } | { kind: 'backing'; left: number };

/** Acceleration [m/s²] when a vessel changes speed. */
const ACCEL = 0.15;
/** A ship at anchor after a blow: back to its place at most this fast [m/s, rad/s], easing in over `time` [s]. APPROX */
const ANCHOR = { speed: 0.3, turnRate: 0.01, time: 30 };
/** Time [s] for a sinking vessel to go down. */
export const SINK_TIME = 90;

const wrap = (a: number) => {
  let x = (a + Math.PI) % (2 * Math.PI);
  if (x < 0) x += 2 * Math.PI;
  return x - Math.PI;
};

/** Accept a waypoint as reached within this distance [m]. */
const ARRIVAL = 60;

/** A point of the track a ship would follow (`Vessel.track`): its middle [north, east], heading [rad] and the distance run to it [m]. */
export interface TrackPoint {
  north: number;
  east: number;
  heading: number;
  run: number;
}

/** The track's points lie no further apart than this [m], and no more than `TRACK_TIME` s [s]; at most `TRACK_POINTS` of them. */
export const TRACK_STEP = 10;
const TRACK_TIME = 2;
const TRACK_POINTS = 400;

export class Vessel {
  readonly state: VesselState;
  private target = 1;
  private direction: 1 | -1 = 1;
  /**
   * A point to steer for instead of the route, and the speed to go there
   * [m/s] (set by the control layer). null = the
   * route at the vessel's own speed.
   */
  goal: [number, number] | null = null;
  goalSpeed: number | null = null;
  /** The mass, inertia and damping in three degrees of freedom. */
  readonly physics: VesselMass;
  /** The hull's form. */
  readonly hull: VesselHull;
  /** The hull's corners that can strike a submarine [m, the ship's axes] (`vesselContactPoints`). */
  readonly contactPoints: readonly Vec3[];
  /** After a collision: backing or lying still, or null. */
  stop: CollisionStop | null = null;
  /**
   * A submarine lies in the way ahead (set by the world while the ship waits after a collision): the ship stays
   * where it is when the wait is over, instead of running the boat down again.
   */
  blocked = false;
  /** How long it has lain still with a boat in the way after the wait was over [s]. */
  blockedFor = 0;
  /**
   * A point to pass before it takes up the route again [north, east]: abeam of a boat that would not move out of
   * the way (set by the world while the ship backs away from it).
   */
  detour: [number, number] | null = null;
  /** Where the boat lay when the detour was laid for it by the lookout [north, east]; only read while `detour` is set. */
  detourFor: [number, number] | null = null;
  /**
   * No water to go round the boat it waits for (set by the world when the longer wait is over): it does not back
   * away, and waits on.
   */
  hemmed = false;
  /** The submarines it has struck, by their id in the world, and until when it keeps a lookout for them [s, world time]. */
  readonly wary = new Map<string, number>();
  /**
   * It has stopped for a boat its lookout saw, not after a blow (`giveWay`; only read while `stop` is set): it then
   * waits for as long as the lookout has the boat in the way, and not only for one right ahead.
   */
  gaveWay = false;
  /** The boat its lookout last had in the way while it waits after `giveWay`, by its id in the world; null with none. */
  inSight: string | null = null;

  /** Where a ship at anchor lay before a blow moved it, until it is back there. */
  private anchored: { north: number; east: number; heading: number } | null = null;

  constructor(
    readonly def: VesselDef,
    rho: number = ENVIRONMENT.rhoSurface,
  ) {
    this.physics = vesselMass(def, rho);
    this.hull = vesselHull(def);
    this.contactPoints = vesselContactPoints(this.hull);
    const [n0, e0] = def.route[0]!;
    const [n1, e1] = def.route[1] ?? def.route[0]!;
    this.state = { north: n0, east: e0, heading: (Math.atan2(e1 - e0, n1 - n0) + 2 * Math.PI) % (2 * Math.PI), speed: def.speed, sinking: false, sunk: 0, sway: 0, yawRate: 0 };
    const d = def.trawl?.distance;
    if (d !== undefined) this.state.mouth = [n0 - d * Math.cos(this.state.heading), e0 - d * Math.sin(this.state.heading)];
  }

  /** The vessel stops and goes down over `SINK_TIME`. */
  sink(): void {
    this.state.sinking = true;
    this.goal = null;
    this.stop = null;
  }

  /**
   * A blow: the impulse [N s, NED; the vertical part is taken by the buoyancy] and the moment's impulse in yaw
   * [N m s] change the speed, the sway and the rate of turn.
   */
  push(impulse: Vec3, moment: number): void {
    const s = this.state;
    // A ship at anchor: where it lay, for the chain to bring it back to.
    if (this.def.route.length === 1 && this.def.speed === 0 && !this.anchored) this.anchored = { north: s.north, east: s.east, heading: s.heading };
    const ch = Math.cos(s.heading);
    const sh = Math.sin(s.heading);
    s.speed += (impulse[0] * ch + impulse[1] * sh) / this.physics.surge;
    s.sway += (-impulse[0] * sh + impulse[1] * ch) / this.physics.sway;
    s.yawRate += moment / this.physics.yaw;
  }

  /** A collision with the boat: the crew backs until the ship lies still and then lies still for a while. */
  collided(): void {
    if (this.state.sinking) return;
    this.stop = { kind: 'stopping' };
    this.blockedFor = 0;
    this.detour = null;
    this.gaveWay = false;
  }

  /**
   * A boat seen in the way, too near to go round or with no water round it: the crew stops and waits as after a
   * collision, and looks again when the wait is over.
   */
  giveWay(): void {
    if (this.stop !== null) return;
    this.collided();
    this.gaveWay = !this.state.sinking;
    this.inSight = null;
  }

  /** The point it steers for when no boat is in the way [north, east]: the goal or the next waypoint; null for a ship at anchor. */
  get waypoint(): [number, number] | null {
    return this.goal ?? (this.def.route.length > 1 ? this.def.route[this.target]! : null);
  }

  /**
   * The track it would follow from here, or from `from` lying still, if nothing stopped it: steering as `move` does,
   * for `detour` first and then its goal or route, in steps of at most `TRACK_STEP` m. Without `onward` the track is
   * `length` m long. With it, the detour's point must be reached within `length` m (`reached`), and the track goes
   * `onward` m further from there. For the lookout and the way round a boat; the ship is not changed.
   */
  track(
    length: number,
    detour: readonly [number, number] | null = this.detour,
    onward?: number,
    from?: { north: number; east: number; heading: number },
  ): { points: TrackPoint[]; reached: boolean } {
    const s = from ?? this.state;
    let north = s.north;
    let east = s.east;
    let heading = s.heading;
    let speed = from ? 0 : Math.max(0, this.state.speed);
    let target = this.target;
    let direction = this.direction;
    let via = detour;
    let reached = via === null;
    let run = 0;
    let limit = length;
    const route = this.def.route;
    const base = this.goalSpeed ?? this.def.speed;
    const points: TrackPoint[] = [{ north, east, heading, run }];
    for (let i = 0; i < TRACK_POINTS && run < limit; i++) {
      const dt = Math.min(TRACK_STEP / Math.max(speed, 0.5), TRACK_TIME);
      if (via && Math.hypot(via[0] - north, via[1] - east) < COLLISION.detourArrival) {
        via = null;
        reached = true;
        if (onward !== undefined) limit = run + onward;
        const wp = this.goal === null && route.length > 1 ? route[target]! : null;
        if (wp && Math.hypot(wp[0] - north, wp[1] - east) < COLLISION.detourSkip) [target, direction] = this.after(target, direction);
      }
      const steerFor = via ?? this.goal;
      const want = via ? Math.min(base, COLLISION.detourSpeed) : base;
      speed += Math.max(-ACCEL * dt, Math.min(ACCEL * dt, want - speed));
      let to: readonly [number, number] | null = steerFor;
      if (steerFor) {
        // At its goal the track ends: what it does there is the control layer's.
        if (!via && Math.hypot(steerFor[0] - north, steerFor[1] - east) < ARRIVAL) break;
      } else if (route.length > 1) {
        const [tn, te] = route[target]!;
        if (Math.hypot(tn - north, te - east) < ARRIVAL) [target, direction] = this.after(target, direction);
        to = route[target]!;
      }
      if (to) {
        const turn = Math.max(-this.def.turnRate * dt, Math.min(this.def.turnRate * dt, wrap(Math.atan2(to[1] - east, to[0] - north) - heading)));
        heading = (heading + turn + 2 * Math.PI) % (2 * Math.PI);
      }
      north += speed * Math.cos(heading) * dt;
      east += speed * Math.sin(heading) * dt;
      run += speed * dt;
      points.push({ north, east, heading, run });
    }
    return { points, reached: reached && (onward === undefined || via === null) };
  }

  /** The sway and rate of turn after a blow: the position, heading and damping during a step. */
  private drift(dt: number): void {
    const s = this.state;
    if (s.sway === 0 && s.yawRate === 0) return;
    s.north -= s.sway * Math.sin(s.heading) * dt;
    s.east += s.sway * Math.cos(s.heading) * dt;
    s.heading = (s.heading + s.yawRate * dt + 2 * Math.PI) % (2 * Math.PI);
    const k = vesselDecay(this.physics, Math.hypot(s.speed, s.sway));
    s.sway *= Math.exp(-k.sway * dt);
    s.yawRate *= Math.exp(-k.yaw * dt);
    if (Math.abs(s.sway) < 1e-4) s.sway = 0;
    if (Math.abs(s.yawRate) < 1e-6) s.yawRate = 0;
  }

  /** The mouth of the trawl [north, east] (`VesselState.mouth`), or null for a vessel without one. */
  get mouth(): [number, number] | null {
    return this.state.mouth ?? null;
  }

  /** The direction of the tow, from the trawl's mouth to the vessel [rad]: the heading with the line slack. */
  get towBearing(): number {
    return this.def.trawl ? trawlPose(this.state, this.def.trawl).bearing : this.state.heading;
  }

  step(dt: number): void {
    this.move(dt);
    // The trawl follows on its line: pulled towards the vessel when the line is taut, lying where it is when slack.
    const m = this.state.mouth;
    if (m) {
      const dn = this.state.north - m[0];
      const de = this.state.east - m[1];
      const d = Math.hypot(dn, de);
      const len = this.def.trawl!.distance;
      // A new pair, not the old one changed: a snapshot holds the state as it was.
      if (d > len) this.state.mouth = [this.state.north - (dn * len) / d, this.state.east - (de * len) / d];
    }
  }

  private move(dt: number): void {
    const s = this.state;
    if (s.sinking) {
      // Towards rest from either side: a blow that stops the ship pushes it back too (it is not held in place).
      s.speed -= Math.max(-2 * ACCEL * dt, Math.min(2 * ACCEL * dt, s.speed));
      s.sunk = Math.min(1, s.sunk + dt / SINK_TIME);
      s.north += s.speed * Math.cos(s.heading) * dt;
      s.east += s.speed * Math.sin(s.heading) * dt;
      this.drift(dt);
      return;
    }
    const st = this.stop;
    if (st) {
      // After a collision: astern until it lies still, then still; no steering meanwhile.
      const a = COLLISION.crashStop * dt;
      const want = st.kind === 'backing' ? -COLLISION.backSpeed : 0;
      s.speed += Math.max(-a, Math.min(a, want - s.speed));
      if (st.kind === 'stopping') {
        if (Math.abs(s.speed) < 0.05) this.stop = { kind: 'waiting', left: COLLISION.standStill };
      } else if (st.kind === 'waiting') {
        if (st.left - dt > 0) this.stop = { kind: 'waiting', left: st.left - dt };
        else if (!this.blocked) {
          this.stop = null;
          this.blockedFor = 0;
        } else {
          // A boat still lies in the way: it waits on, but not for ever. Then it backs away to go round the boat.
          this.blockedFor += dt;
          // With no water to go round the boat it stays where it is, and looks for a way again after as long a wait.
          if (this.blockedFor >= COLLISION.blockedWait && this.hemmed) this.blockedFor = 0;
          this.stop = this.blockedFor >= COLLISION.blockedWait ? { kind: 'backing', left: COLLISION.backAway } : { kind: 'waiting', left: 0 };
        }
      } else {
        const left = st.left - Math.abs(s.speed) * dt;
        this.stop = left > 0 ? { kind: 'backing', left } : null;
        if (left <= 0) this.blockedFor = 0;
      }
      s.north += s.speed * Math.cos(s.heading) * dt;
      s.east += s.speed * Math.sin(s.heading) * dt;
      this.drift(dt);
      return;
    }
    // Round a boat in the way: slowly, until the point abeam of it is reached.
    if (this.detour && Math.hypot(this.detour[0] - s.north, this.detour[1] - s.east) < COLLISION.detourArrival) {
      this.detour = null;
      // A waypoint close by is passed with the boat: the boat may lie on it, and the ship would turn back into it.
      const wp = this.goal === null && this.def.route.length > 1 ? this.def.route[this.target]! : null;
      if (wp && Math.hypot(wp[0] - s.north, wp[1] - s.east) < COLLISION.detourSkip) this.nextWaypoint();
    }
    const steerFor = this.detour ?? this.goal;
    const want = this.detour ? Math.min(this.goalSpeed ?? this.def.speed, COLLISION.detourSpeed) : (this.goalSpeed ?? this.def.speed);
    s.speed += Math.max(-ACCEL * dt, Math.min(ACCEL * dt, want - s.speed));
    const route = this.def.route;
    if (steerFor) {
      const turnTo = Math.atan2(steerFor[1] - s.east, steerFor[0] - s.north);
      const turn = Math.max(-this.def.turnRate * dt, Math.min(this.def.turnRate * dt, wrap(turnTo - s.heading)));
      s.heading = (s.heading + turn + 2 * Math.PI) % (2 * Math.PI);
    } else if (route.length > 1) {
      const [tn, te] = route[this.target]!;
      if (Math.hypot(tn - s.north, te - s.east) < ARRIVAL) this.nextWaypoint();
      const [an, ae] = route[this.target]!;
      const want = Math.atan2(ae - s.east, an - s.north);
      const turn = Math.max(-this.def.turnRate * dt, Math.min(this.def.turnRate * dt, wrap(want - s.heading)));
      s.heading = (s.heading + turn + 2 * Math.PI) % (2 * Math.PI);
    }
    s.north += s.speed * Math.cos(s.heading) * dt;
    s.east += s.speed * Math.sin(s.heading) * dt;
    this.drift(dt);
    this.swingBack(dt);
  }

  /**
   * A ship at anchor that a blow moved comes slowly back to where it lay, on its old heading: nothing held it, and
   * the depot ship ended 70 m from the buoy and from the course that runs under it. Only after a blow (`push`).
   */
  private swingBack(dt: number): void {
    const a = this.anchored;
    if (!a) return;
    const s = this.state;
    const dn = a.north - s.north;
    const de = a.east - s.east;
    const d = Math.hypot(dn, de);
    const turn = wrap(a.heading - s.heading);
    if (d < 0.01 && Math.abs(turn) < 1e-4 && s.sway === 0 && s.yawRate === 0 && Math.abs(s.speed) < 0.01) {
      s.north = a.north;
      s.east = a.east;
      s.heading = a.heading;
      this.anchored = null;
      return;
    }
    if (d > 0) {
      const step = Math.min(d, Math.min(ANCHOR.speed, d / ANCHOR.time) * dt);
      s.north += (dn / d) * step;
      s.east += (de / d) * step;
    }
    const swing = Math.min(ANCHOR.turnRate, Math.abs(turn) / ANCHOR.time) * dt;
    s.heading = (s.heading + Math.sign(turn) * Math.min(Math.abs(turn), swing) + 2 * Math.PI) % (2 * Math.PI);
  }

  /** Position [north, east, 0] (on the surface). */
  get position(): Vec3 {
    return [this.state.north, this.state.east, 0];
  }

  private nextWaypoint(): void {
    [this.target, this.direction] = this.after(this.target, this.direction);
  }

  /** The waypoint after `target`, going in `direction` along the route. */
  private after(target: number, direction: 1 | -1): [number, 1 | -1] {
    const n = this.def.route.length;
    if (this.def.repeat === 'loop') return [(target + 1) % n, direction];
    const d = target + direction >= n || target + direction < 0 ? (direction === 1 ? -1 : 1) : direction;
    return [target + d, d];
  }
}
