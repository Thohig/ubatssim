/**
 * The contact between two submarines' hulls, as against a ship (shipContact.ts): the boat's contact points, a
 * spring and damper along the other hull's outward normal, and smoothed Coulomb friction against the sliding speed.
 *
 * The other boat is a full simulation, not a kinematic ship, so no impulse is handed over: every boat sees the others
 * frozen as they were before the step (`obstacles`, set by the world) and feels its own contact force. The contact
 * is symmetric: a boat feels both its own points inside the other hull and, with the sign reversed, the other
 * boat's points inside its own hull, so both boats count the same pairs and a bow that strikes the other boat
 * between two of its rings of points is felt by both. The two forces are then equal and opposite up to the frozen
 * states, Newton's third law near enough for a blow, and RK4 and the determinism hold.
 *
 * The other hull is the body of revolution of `hullRadius` (the outer hull, its normal leaning with the slope of
 * the ends) and the sail as a box. Both boats have
 * the same mass, so the contact is scaled by m/(m + m) = ½, the reduced mass over the boat's.
 */
import { COLLISION } from '../config/collision';
import type { SubmarineConfig } from '../config/submarine';
import { hullRadius } from '../hull';
import { mat3MulVec, mat3TransposeMulVec, type Mat3 } from '../math/mat';
import { cross, type Vec3 } from '../math/vec3';
import type { ForceContext, Subsystem } from './types';

/** Another boat's hull, frozen during a step. */
export interface SubObstacle {
  /** The other boat's id in the world (`World.subId`). */
  id: string;
  /** Its origin [m, NED], orientation (body to world), and velocity [m/s] and rate of turn [rad/s] in the world. */
  pos: Vec3;
  R: Mat3;
  velocity: Vec3;
  omega: Vec3;
  /** Its contact points [m, its body axes] (`Simulation.contactPoints`). */
  points: readonly Vec3[];
  /** Its mass [kg], for the scaling and the blow's energy. */
  mass: number;
  /** The contact's stiffness as a fraction of the grounding's: m_o/(m_s + m_o) [–]. */
  scale: number;
}

/** What the contact with one other boat gave in a force evaluation, or the most of it during a step. */
export interface SubContactResult {
  /** Number of points in contact: the boat's own inside the other hull and the other's inside this one. */
  points: number;
  /** Largest penetration [m] and total normal force [N]. */
  penetration: number;
  normalForce: number;
  /** The largest speed [m/s] at which a point closes on the other hull along the normal. */
  closing: number;
  /**
   * The power the normal forces take out of the closing motion, Σ f_n·max(0, −v_n) over the points in contact [W]
   * (summed over the step with RK4's weights: the work [J]), as against a ship (shipContact.ts).
   */
  work: number;
  /** The contact's place along the boat [m, body x], weighted by the normal force. */
  x: number;
}

const emptyResult = (): SubContactResult => ({ points: 0, penetration: 0, normalForce: 0, closing: 0, work: 0, x: 0 });

/**
 * `subPenetration(hull, p)`: a point in the other boat's body axes inside its hull or sail: how deep [m] and the
 * outward normal in its body axes, or null.
 */
export function subPenetration(hull: SubmarineConfig['hull'], p: Vec3): { depth: number; normal: Vec3 } | null {
  const [x, y, z] = p;
  let best: { depth: number; normal: Vec3 } | null = null;
  // The hull: a body of revolution about the x axis. The normal leans with the radius's slope r′(x), so that a
  // blow on the bow or the tail pushes along the boat too.
  const half = hull.length / 2;
  if (Math.abs(x) <= half) {
    const r = hullRadius(hull, x);
    const d = Math.hypot(y, z);
    if (d < r) {
      const h = 0.05;
      const slope = (hullRadius(hull, Math.min(half, x + h)) - hullRadius(hull, Math.max(-half, x - h))) / (Math.min(half, x + h) - Math.max(-half, x - h));
      const [ry, rz] = d > 1e-9 ? [y / d, z / d] : [0, -1];
      const len = Math.hypot(1, slope);
      best = { depth: (r - d) / len, normal: [-slope / len, ry / len, rz / len] };
    }
  }
  // The sail: a box on top of the hull; its foot is inside the hull and has no face.
  const s = hull.sail;
  const dx = x - s.position[0];
  const dy = y - s.position[1];
  const top = s.position[2] - s.height / 2;
  const foot = s.position[2] + s.height / 2;
  if (Math.abs(dx) < s.length / 2 && Math.abs(dy) < s.thickness / 2 && z > top && z < foot) {
    const faces: [number, Vec3][] = [
      [z - top, [0, 0, -1]],
      [s.thickness / 2 - dy, [0, 1, 0]],
      [s.thickness / 2 + dy, [0, -1, 0]],
      [s.length / 2 - dx, [1, 0, 0]],
      [s.length / 2 + dx, [-1, 0, 0]],
    ];
    let face = faces[0]!;
    for (const f of faces) if (f[0] < face[0]) face = f;
    if (!best || face[0] > best.depth) best = { depth: face[0], normal: face[1] };
  }
  return best;
}

/**
 * `subContactForces(points, pos, R, nu, obstacles, hull, params, tau)`: adds the contact forces from the other boats
 * on this one to `tau` (body axes) and returns what each contact gave, in the order of `obstacles`.
 */
export function subContactForces(
  points: readonly Vec3[],
  pos: Vec3,
  R: Mat3,
  nu: ArrayLike<number>,
  obstacles: readonly SubObstacle[],
  hull: SubmarineConfig['hull'],
  params: SubmarineConfig['contact'],
  tau: Float64Array,
): SubContactResult[] {
  const vLin: Vec3 = [nu[0]!, nu[1]!, nu[2]!];
  const omega: Vec3 = [nu[3]!, nu[4]!, nu[5]!];
  const reach = hull.length + 2;
  const out: SubContactResult[] = [];
  for (const o of obstacles) {
    const res = emptyResult();
    out.push(res);
    if (Math.abs(o.pos[0] - pos[0]) > reach || Math.abs(o.pos[1] - pos[1]) > reach || Math.abs(o.pos[2] - pos[2]) > reach) continue;
    const k = params.stiffness * o.scale;
    const c = COLLISION.damping * o.scale;
    let xSum = 0;
    for (const pb of points) {
      const pw = mat3MulVec(R, pb);
      const rel: Vec3 = [pos[0] + pw[0] - o.pos[0], pos[1] + pw[1] - o.pos[1], pos[2] + pw[2] - o.pos[2]];
      const pen = subPenetration(hull, mat3TransposeMulVec(o.R, rel));
      if (!pen) continue;
      const nw = mat3MulVec(o.R, pen.normal);
      const vb = cross(omega, pb);
      const vs = mat3MulVec(R, [vLin[0] + vb[0], vLin[1] + vb[1], vLin[2] + vb[2]]);
      // The other boat's velocity at the same point.
      const vo = cross(o.omega, rel);
      const vw: Vec3 = [vs[0] - o.velocity[0] - vo[0], vs[1] - o.velocity[1] - vo[1], vs[2] - o.velocity[2] - vo[2]];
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
      res.points += 1;
      res.penetration = Math.max(res.penetration, pen.depth);
      res.normalForce += fn;
      res.closing = Math.max(res.closing, -vn);
      if (vn < 0) res.work -= fn * vn;
      xSum += fn * pb[0];
    }
    // The other boat's points inside this hull: the force on that point, with the sign reversed, acts on this boat
    // where the point is.
    for (const po of o.points) {
      const ow = mat3MulVec(o.R, po);
      const rel: Vec3 = [o.pos[0] + ow[0] - pos[0], o.pos[1] + ow[1] - pos[1], o.pos[2] + ow[2] - pos[2]];
      const q = mat3TransposeMulVec(R, rel);
      const pen = subPenetration(hull, q);
      if (!pen) continue;
      const nw = mat3MulVec(R, pen.normal);
      const vq = cross(omega, q);
      const vs = mat3MulVec(R, [vLin[0] + vq[0], vLin[1] + vq[1], vLin[2] + vq[2]]);
      const vo = cross(o.omega, ow);
      // The other point's velocity relative to this hull at the same place.
      const vw: Vec3 = [o.velocity[0] + vo[0] - vs[0], o.velocity[1] + vo[1] - vs[1], o.velocity[2] + vo[2] - vs[2]];
      const vn = vw[0] * nw[0] + vw[1] * nw[1] + vw[2] * nw[2];
      const fn = Math.max(0, k * pen.depth - c * vn);
      if (fn <= 0) continue;
      const vt: Vec3 = [vw[0] - vn * nw[0], vw[1] - vn * nw[1], vw[2] - vn * nw[2]];
      const vtLen = Math.hypot(vt[0], vt[1], vt[2]);
      const ff = vtLen > 1e-9 ? (params.friction * fn * Math.tanh(vtLen / params.frictionSmoothing)) / vtLen : 0;
      // The reaction on this boat: minus the force on the other boat's point.
      const fw: Vec3 = [-fn * nw[0] + ff * vt[0], -fn * nw[1] + ff * vt[1], -fn * nw[2] + ff * vt[2]];
      const fb = mat3TransposeMulVec(R, fw);
      const m = cross(q, fb);
      tau[0]! += fb[0];
      tau[1]! += fb[1];
      tau[2]! += fb[2];
      tau[3]! += m[0];
      tau[4]! += m[1];
      tau[5]! += m[2];
      res.points += 1;
      res.penetration = Math.max(res.penetration, pen.depth);
      res.normalForce += fn;
      res.closing = Math.max(res.closing, -vn);
      if (vn < 0) res.work -= fn * vn;
      xSum += fn * q[0];
    }
    if (res.normalForce > 0) res.x = xSum / res.normalForce;
  }
  return out;
}

/** The contact with the other boats as a force system in `forceOrder`. */
export class SubContact implements Subsystem {
  readonly name = 'subContact';
  /** Increases when `obstacles` change (the telemetry's key). */
  version = 0;
  /** The latest force evaluation's result, per boat in `obstacles`. */
  last: SubContactResult[] = [];
  /** The most of the step's force evaluations, per boat in `obstacles`. */
  touches: SubContactResult[] = [];
  private list: SubObstacle[] = [];
  private stage = 0;
  private dt = 0;

  constructor(private readonly sim: { readonly contactPoints: readonly Vec3[]; readonly cfg: SubmarineConfig }) {}

  /** The other boats this one can strike during the next step. The world sets them before every step. */
  get obstacles(): readonly SubObstacle[] {
    return this.list;
  }

  set obstacles(o: SubObstacle[]) {
    if (o.length !== 0 || this.list.length !== 0) this.version++;
    this.list = o;
  }

  /** Before the RK4 step: clears the step's record. */
  beginStep(dt: number): void {
    if (this.list.length === 0 && this.touches.length === 0) return;
    this.dt = dt;
    this.stage = 0;
    this.touches = this.list.map(emptyResult);
  }

  /** After a force evaluation in the RK4 step: keeps the most of it, and the work with RK4's weights. */
  accumulate(): void {
    if (this.list.length === 0) return;
    const w = ((this.stage === 0 || this.stage === 3 ? 1 : 2) / 6) * this.dt;
    this.stage++;
    for (let i = 0; i < this.touches.length && i < this.last.length; i++) {
      const r = this.last[i]!;
      const s = this.touches[i]!;
      if (r.points === 0) continue;
      if (r.normalForce > s.normalForce) s.x = r.x;
      s.points = Math.max(s.points, r.points);
      s.penetration = Math.max(s.penetration, r.penetration);
      s.normalForce = Math.max(s.normalForce, r.normalForce);
      s.closing = Math.max(s.closing, r.closing);
      s.work += w * r.work;
    }
  }

  forces(ctx: ForceContext, tau: Float64Array): void {
    if (this.list.length === 0) {
      this.last = [];
      return;
    }
    this.last = subContactForces(this.sim.contactPoints, ctx.pos, ctx.R, ctx.nu, this.list, this.sim.cfg.hull, this.sim.cfg.contact, tau);
  }
}
