/**
 * The contact between the submarine's hull and the ships' hulls. Before, a ship ran straight through the boat
 * and punched a fixed hole. From the Swift port (milestone 10).
 *
 * The same model as the grounding (contact.ts): the boat's contact points, a spring and damper (near critical:
 * the blow is plastic, `COLLISION.damping`) along the ship hull's outward normal, and smoothed Coulomb friction
 * against the relative sliding speed. The difference is that the surface moves: the ship's velocity at the point
 * counts. The ships' positions and velocities are set by the world before the step (`obstacles`) and are frozen
 * during it, like the mass properties, so that RK4 and the determinism hold.
 *
 * Stiffness and damping are scaled per ship by m_v/(m_s + m_v), the reduced mass over the boat's. Against a big
 * ship the contact is as against the bottom; against a yacht softer, so that the explicit step for the ship
 * (world.ts) is stable at 1/100 s.
 *
 * The contact is symmetric, as between two boats (subContact.ts): the boat also feels, with the sign reversed, the
 * ship's own corner points (`vesselContactPoints`) inside its hull and sail, so that a hull narrower than the distance
 * between the boat's rings of points (a sailing yacht) cannot pass between them.
 *
 * The reaction on each ship is summed with RK4's weights (1, 2, 2, 1)/6 over the step's four force evaluations:
 * it is the impulse that changed the boat's momentum, and the world puts it with the opposite sign on the ship
 * (Newton's third law).
 */
import { COLLISION } from '../config/collision';
import type { SubmarineConfig } from '../config/submarine';
import { mat3MulVec, mat3TransposeMulVec, type Mat3 } from '../math/mat';
import { cross, type Vec3 } from '../math/vec3';
import { vesselPenetration, type VesselHull } from '../vesselHull';
import { subPenetration } from './subContact';
import type { ForceContext, Subsystem } from './types';

/** A ship's hull the boat can strike, frozen during a step. */
export interface ShipObstacle {
  /** The ship's place in `World.vessels`. */
  index: number;
  hull: VesselHull;
  /** The ship's own contact points [m, its axes: x forward, y starboard, z down from the waterline] (`Vessel.contactPoints`). */
  points: readonly Vec3[];
  north: number;
  east: number;
  heading: number;
  /** Speed along the heading and sideways to starboard [m/s], rate of turn [rad/s]. */
  surge: number;
  sway: number;
  yawRate: number;
  /** The contact's stiffness as a fraction of the grounding's: m_v/(m_s + m_v) [–]. */
  scale: number;
}

/** What the contact with a ship gave in one force evaluation, or summed over a step. */
export interface ShipContactResult {
  /**
   * The force on the ship [N, NED] and the moment about its middle in yaw [N m, positive to starboard] (summed over
   * the step: the impulse [N s] and the moment's impulse [N m s]).
   */
  force: Vec3;
  moment: number;
  /** Number of points in contact, the boat's inside the ship and the ship's inside the boat (the most during the step). */
  points: number;
  /** Largest penetration [m] and total normal force [N]. */
  penetration: number;
  normalForce: number;
  /** The largest speed [m/s] at which a point in contact closes on the ship along the normal. */
  closing: number;
  /**
   * The power the normal forces take out of the closing motion, Σ f_n·max(0, −v_n) over the points in contact [W]
   * (summed over the step: the work [J]). It is what the blow costs in kinetic energy, however many points share it.
   */
  work: number;
  /** The contact's place along the boat [m, body x], weighted by the normal force. */
  x: number;
}

const emptyResult = (): ShipContactResult => ({ force: [0, 0, 0], moment: 0, points: 0, penetration: 0, normalForce: 0, closing: 0, work: 0, x: 0 });

/**
 * `shipContactForces(points, pos, R, nu, obstacles, hull, params, tau)`: adds the contact forces on the boat to `tau`
 * (body axes) and returns what each ship got, in the order of `obstacles`.
 */
export function shipContactForces(
  points: readonly Vec3[],
  pos: Vec3,
  R: Mat3,
  nu: ArrayLike<number>,
  obstacles: readonly ShipObstacle[],
  hull: SubmarineConfig['hull'],
  params: SubmarineConfig['contact'],
  tau: Float64Array,
): ShipContactResult[] {
  const vLin: Vec3 = [nu[0]!, nu[1]!, nu[2]!];
  const omega: Vec3 = [nu[3]!, nu[4]!, nu[5]!];
  const out: ShipContactResult[] = [];
  for (const o of obstacles) {
    const res = emptyResult();
    const ch = Math.cos(o.heading);
    const sh = Math.sin(o.heading);
    const k = params.stiffness * o.scale;
    const c = COLLISION.damping * o.scale;
    let xSum = 0;
    for (const pb of points) {
      const pw = mat3MulVec(R, pb);
      const p: Vec3 = [pos[0] + pw[0], pos[1] + pw[1], pos[2] + pw[2]];
      const pen = vesselPenetration(o.hull, o.north, o.east, o.heading, p);
      if (!pen) continue;
      const nw = pen.normal;
      // The boat point's velocity in the world.
      const vb = cross(omega, pb);
      const vs = mat3MulVec(R, [vLin[0] + vb[0], vLin[1] + vb[1], vLin[2] + vb[2]]);
      // The ship's velocity at the same point: (u − r·y, v + r·x) in its axes.
      const rx = p[0] - o.north;
      const ry = p[1] - o.east;
      const lx = rx * ch + ry * sh;
      const ly = -rx * sh + ry * ch;
      const fu = o.surge - o.yawRate * ly;
      const fv = o.sway + o.yawRate * lx;
      const vw: Vec3 = [vs[0] - (fu * ch - fv * sh), vs[1] - (fu * sh + fv * ch), vs[2]];
      const vn = vw[0] * nw[0] + vw[1] * nw[1] + vw[2] * nw[2];
      const fn = Math.max(0, k * pen.depth - c * vn);
      if (fn <= 0) continue;
      const vt: Vec3 = [vw[0] - vn * nw[0], vw[1] - vn * nw[1], vw[2] - vn * nw[2]];
      const vtLen = Math.hypot(vt[0], vt[1], vt[2]);
      const ff = vtLen > 1e-9 ? (params.friction * fn * Math.tanh(vtLen / params.frictionSmoothing)) / vtLen : 0;
      const fw: Vec3 = [fn * nw[0] - ff * vt[0], fn * nw[1] - ff * vt[1], fn * nw[2] - ff * vt[2]];
      const fb = mat3TransposeMulVec(R, fw);
      const m = cross(pb, fb);
      tau[0]! += fb[0];
      tau[1]! += fb[1];
      tau[2]! += fb[2];
      tau[3]! += m[0];
      tau[4]! += m[1];
      tau[5]! += m[2];
      // An equal and opposite force on the ship, and its moment about the middle (n, e): M = r_n·F_e − r_e·F_n.
      res.force = [res.force[0] - fw[0], res.force[1] - fw[1], res.force[2] - fw[2]];
      res.moment += rx * -fw[1] - ry * -fw[0];
      res.points += 1;
      res.penetration = Math.max(res.penetration, pen.depth);
      res.normalForce += fn;
      res.closing = Math.max(res.closing, -vn);
      if (vn < 0) res.work -= fn * vn;
      xSum += fn * pb[0];
    }
    // The ship's corners inside the boat's hull or sail (as between two boats, subContact.ts): the force on the
    // ship's point, and with the sign reversed on the boat where the point is. A stem narrower than the distance
    // between the boat's rings of points is felt this way.
    for (const ps of o.points) {
      const p: Vec3 = [o.north + ps[0] * ch - ps[1] * sh, o.east + ps[0] * sh + ps[1] * ch, ps[2]];
      const q = mat3TransposeMulVec(R, [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]]);
      const pen = subPenetration(hull, q);
      if (!pen) continue;
      const nw = mat3MulVec(R, pen.normal);
      const vq = cross(omega, q);
      const vs = mat3MulVec(R, [vLin[0] + vq[0], vLin[1] + vq[1], vLin[2] + vq[2]]);
      const fu = o.surge - o.yawRate * ps[1];
      const fv = o.sway + o.yawRate * ps[0];
      // The ship point's velocity relative to the boat's hull at the same place.
      const vw: Vec3 = [fu * ch - fv * sh - vs[0], fu * sh + fv * ch - vs[1], -vs[2]];
      const vn = vw[0] * nw[0] + vw[1] * nw[1] + vw[2] * nw[2];
      const fn = Math.max(0, k * pen.depth - c * vn);
      if (fn <= 0) continue;
      const vt: Vec3 = [vw[0] - vn * nw[0], vw[1] - vn * nw[1], vw[2] - vn * nw[2]];
      const vtLen = Math.hypot(vt[0], vt[1], vt[2]);
      const ff = vtLen > 1e-9 ? (params.friction * fn * Math.tanh(vtLen / params.frictionSmoothing)) / vtLen : 0;
      // The force on the ship's point; the boat gets minus it.
      const fw: Vec3 = [fn * nw[0] - ff * vt[0], fn * nw[1] - ff * vt[1], fn * nw[2] - ff * vt[2]];
      const fb = mat3TransposeMulVec(R, [-fw[0], -fw[1], -fw[2]]);
      const m = cross(q, fb);
      tau[0]! += fb[0];
      tau[1]! += fb[1];
      tau[2]! += fb[2];
      tau[3]! += m[0];
      tau[4]! += m[1];
      tau[5]! += m[2];
      res.force = [res.force[0] + fw[0], res.force[1] + fw[1], res.force[2] + fw[2]];
      res.moment += (p[0] - o.north) * fw[1] - (p[1] - o.east) * fw[0];
      res.points += 1;
      res.penetration = Math.max(res.penetration, pen.depth);
      res.normalForce += fn;
      res.closing = Math.max(res.closing, -vn);
      if (vn < 0) res.work -= fn * vn;
      xSum += fn * q[0];
    }
    if (res.normalForce > 0) res.x = xSum / res.normalForce;
    out.push(res);
  }
  return out;
}

/** The collision with the ships as a force system in `forceOrder` (as the trawl, snag.ts). */
export class ShipContact implements Subsystem {
  readonly name = 'shipContact';
  /** Increases when `obstacles` change (the telemetry's key). */
  version = 0;
  /** The latest force evaluation's result, per ship in `obstacles`. */
  last: ShipContactResult[] = [];
  /** The step's sum, with RK4's weights: the impulse on each ship, in the order of `obstacles`. */
  impulses: ShipContactResult[] = [];
  private list: ShipObstacle[] = [];
  private stage = 0;
  private dt = 0;

  constructor(private readonly sim: { readonly contactPoints: readonly Vec3[]; readonly cfg: SubmarineConfig }) {}

  /** The ships the boat can strike during the next step. The world sets them before every step. */
  get obstacles(): readonly ShipObstacle[] {
    return this.list;
  }

  set obstacles(o: ShipObstacle[]) {
    if (!sameObstacles(o, this.list)) this.version++;
    this.list = o;
  }

  /** Before the RK4 step: clears the sum. */
  beginStep(dt: number): void {
    this.dt = dt;
    this.stage = 0;
    this.impulses = this.list.map(emptyResult);
  }

  /** After a force evaluation in the RK4 step: adds it to the sum with its weight. */
  accumulate(): void {
    if (this.list.length === 0) return;
    const w = ((this.stage === 0 || this.stage === 3 ? 1 : 2) / 6) * this.dt;
    this.stage++;
    for (let i = 0; i < this.impulses.length && i < this.last.length; i++) {
      const r = this.last[i]!;
      const s = this.impulses[i]!;
      if (r.points > 0) {
        s.force = [s.force[0] + w * r.force[0], s.force[1] + w * r.force[1], s.force[2] + w * r.force[2]];
        s.moment += w * r.moment;
        if (r.normalForce > s.normalForce) s.x = r.x;
        s.points = Math.max(s.points, r.points);
        s.penetration = Math.max(s.penetration, r.penetration);
        s.normalForce = Math.max(s.normalForce, r.normalForce);
        s.closing = Math.max(s.closing, r.closing);
        s.work += w * r.work;
      }
    }
  }

  forces(ctx: ForceContext, tau: Float64Array): void {
    if (this.list.length === 0) {
      this.last = [];
      return;
    }
    this.last = shipContactForces(this.sim.contactPoints, ctx.pos, ctx.R, ctx.nu, this.list, this.sim.cfg.hull, this.sim.cfg.contact, tau);
  }
}

function sameObstacles(a: readonly ShipObstacle[], b: readonly ShipObstacle[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (x.index !== y.index || x.hull !== y.hull || x.points !== y.points || x.north !== y.north || x.east !== y.east || x.heading !== y.heading || x.surge !== y.surge || x.sway !== y.sway || x.yawRate !== y.yawRate || x.scale !== y.scale) return false;
  }
  return true;
}
