/**
 * Hydrodynamic added mass and damping [F21 ch. 6–7].
 */
import { ENVIRONMENT as E } from './config/environment';
import type { SubmarineConfig } from './config/submarine';
import type { HullGeometry } from './hull';
import { MatN, type Mat3 } from './math/mat';
import type { Vec3 } from './math/vec3';

/**
 * Lamb's k-factors for a prolate spheroid with semi-axes a > b [F21 §6.3.2].
 */
export function lambFactors(a: number, b: number): { k1: number; k2: number; kRot: number } {
  const e = Math.sqrt(1 - (b / a) ** 2);
  const l = Math.log((1 + e) / (1 - e));
  const alpha0 = ((2 * (1 - e * e)) / e ** 3) * (0.5 * l - e);
  const beta0 = 1 / (e * e) - ((1 - e * e) / (2 * e ** 3)) * l;
  const k1 = alpha0 / (2 - alpha0);
  const k2 = beta0 / (2 - beta0);
  const kRot = (e ** 4 * (beta0 - alpha0)) / ((2 - e * e) * (2 * e * e - (2 - e * e) * (beta0 - alpha0)));
  return { k1, k2, kRot };
}

/**
 * Diagonal added-mass matrix M_A (positive entries, added to M_RB).
 * The hull is approximated by a prolate spheroid of the same length and
 * beam, scaled to the actual displaced mass.
 */
export function addedMassMatrix(cfg: SubmarineConfig, hull: HullGeometry, rho: number, dryRollInertia: number): MatN {
  const a = cfg.hull.length / 2;
  const b = cfg.hull.radius;
  const { k1, k2, kRot } = lambFactors(a, b);
  const mf = rho * hull.volume;
  const If = (mf * (a * a + b * b)) / 5;
  const M = new MatN(6);
  M.set(0, 0, k1 * mf);
  M.set(1, 1, k2 * mf);
  M.set(2, 2, k2 * mf);
  M.set(3, 3, cfg.hydro.rollAddedInertiaFraction * dryRollInertia);
  M.set(4, 4, kRot * If);
  M.set(5, 5, kRot * If);
  return M;
}

/**
 * `sailWetness(cfg, pos, R, elevation)`: how much of the sail's height is under water, 0 (on the surface) … 1, along
 * the middle of the sail with the local water surface at `elevation` [m, up] above still water.
 */
export function sailWetness(cfg: SubmarineConfig, pos: Vec3, R: Mat3, elevation = 0): number {
  const s = cfg.hull.sail;
  const foot = pos[2] + elevation + R[6] * s.position[0] - R[8] * cfg.hull.radius;
  const rise = R[8] * s.height;
  if (Math.abs(rise) < 1e-6) return foot > 0 ? 1 : 0;
  // Upright: the foot is the deepest, the top at foot − rise. On its side or over, the same line the other way.
  const wet = foot / rise;
  return rise > 0 ? Math.min(1, Math.max(0, wet)) : Math.min(1, Math.max(0, 1 - wet));
}

/**
 * `sailAddedMassMatrix(cfg, rho)`: the sail's added mass. The sail is a thin plate that only pushes water
 * sideways: with its mirror image in the hull a plate 2h × c, m = C_A·ρ·(π/4)·c²·2h / 2 [DNV-RP-C205 table D-2].
 * The mass acts at the sail's point, whose sideways velocity is v + r·x − p·z, so M_A gains m·JᵀJ with
 * J = (0, 1, 0, −z, 0, x): the couplings Y_ṗ, Y_ṙ and K_ṙ, and K_ṗ and N_ṙ. The pressure over the plate's height is
 * elliptic (as on a wing): the centroid lies 4h/(3π) above the hull, and the second moment about the hull's axis is
 * r² + 2r·4h/(3π) + h²/4. Symmetric and positive semidefinite. From the Swift port (milestone 9).
 * `wet`: the part of the sail's height under water (`sailWetness`), counted from its foot; the wet part is a lower
 * plate of the same kind.
 */
export function sailAddedMassMatrix(cfg: SubmarineConfig, rho: number, wet = 1): MatN {
  const s = { ...cfg.hull.sail, height: cfg.hull.sail.height * wet };
  const r = cfg.hull.radius;
  const c = Math.min(s.length, 2 * s.height);
  const a = Math.max(s.length, 2 * s.height);
  const m = (cfg.hydro.sailAddedMass * rho * (Math.PI / 4) * c * c * a) / 2;
  const arm = (4 * s.height) / (3 * Math.PI);
  const z = -(r + arm); // up is negative in the body frame
  const zz = r * r + 2 * r * arm + (s.height * s.height) / 4;
  const x = s.position[0];
  const M = new MatN(6);
  M.set(1, 1, m);
  M.set(1, 3, -m * z);
  M.set(3, 1, -m * z);
  M.set(1, 5, m * x);
  M.set(5, 1, m * x);
  M.set(3, 3, m * zz);
  M.set(3, 5, -m * z * x);
  M.set(5, 3, -m * z * x);
  M.set(5, 5, m * x * x);
  return M;
}

/**
 * The Munk moment's coefficients from the hull's added mass [kg]: (Z_ẇ − X_u̇) in pitch and (Y_v̇ − X_u̇) in yaw,
 * with the negative derivatives written as M_A's positive entries, m₃₃ − m₁₁ and m₂₂ − m₁₁ [F21 §6.3, C_A(ν)ν].
 * The hull alone, without the sail.
 */
export interface Munk {
  pitch: number;
  yaw: number;
}

/** `munkFromAddedMass(MA)`: the Munk coefficients from a hull's added-mass matrix. */
export function munkFromAddedMass(MA: MatN): Munk {
  return { pitch: MA.get(2, 2) - MA.get(0, 0), yaw: MA.get(1, 1) - MA.get(0, 0) };
}

/** `hullMunk(cfg, hull, rho)`: the hull's Munk coefficients in water of surface density `rho` [kg/m³]. */
export function hullMunk(cfg: SubmarineConfig, hull: HullGeometry, rho: number): Munk {
  return munkFromAddedMass(addedMassMatrix(cfg, hull, rho, 0));
}

/**
 * `angleOfAttackMoments(cfg, nu, rho, munk)`: the pitch moment from w and the yaw moment from v [N·m]. The
 * config's M′w and N′v are the whole moment ahead; the Munk part (Kirchhoff's term from the added mass) goes
 * with u·w and −u·v, the rest (the fins and the hull's viscous lift) with |u|·w and |u|·v. Ahead the pitch
 * moment is the earlier ½ρL³M′w·u·w; astern only the Munk part changes sign, and with no way ahead or astern
 * both vanish (a boat rising straight up, or drifting sideways).
 */
export function angleOfAttackMoments(cfg: SubmarineConfig, nu: ArrayLike<number>, rho: number, munk: Munk): { pitch: number; yaw: number } {
  const h = cfg.hydro;
  const L = cfg.hull.length;
  const k = 0.5 * rho * L * L * L;
  const u = nu[0]!;
  const v = nu[1]!;
  const w = nu[2]!;
  const au = Math.abs(u);
  return {
    pitch: munk.pitch * u * w + (k * h.Mw - munk.pitch) * au * w,
    yaw: -munk.yaw * u * v + (k * h.Nv + munk.yaw) * au * v,
  };
}

/**
 * The resistance of the waves the boat itself makes [N], against the speed `u` through the water: zero from
 * `hydro.waves.depth` m down (the axis below still water), in full with the back of the hull awash or dry, and in
 * between less the deeper it goes and the shorter the waves (e^(−2gz/u²), as the square of their height).
 */
export function waveResistance(cfg: SubmarineConfig, rho: number, u: number, depth: number): number {
  const w = cfg.hydro.waves;
  if (depth >= w.depth || u === 0) return 0;
  const L = cfg.hull.length;
  const x2 = (u * u) / (w.froude * w.froude * E.g * L);
  const x6 = x2 * x2 * x2;
  let fade = 1;
  const under = depth - cfg.hull.radius;
  if (under > 0) {
    // The last half of the way down it goes smoothly to nothing, however fast the boat is.
    const s = Math.min(1, (w.depth - depth) / (0.5 * w.depth));
    fade = Math.exp((-2 * E.g * under) / (u * u)) * s * s * (3 - 2 * s);
  }
  return 0.5 * rho * L * L * w.Xww * (x6 / (1 + x6)) * fade * u * Math.abs(u);
}

/**
 * Hull damping forces (linear + quadratic + cross-flow) in body frame.
 * Returned as a generalized force (negative = opposing motion). `munk`: the hull's Munk coefficients
 * (`hullMunk`), computed here when not given.
 */
export function hullDamping(cfg: SubmarineConfig, hull: HullGeometry, nu: ArrayLike<number>, rho: number, munk?: Munk, sailWet = 1): Float64Array {
  const h = cfg.hydro;
  const L = cfg.hull.length;
  const [u, v, w, p, q, r] = [nu[0]!, nu[1]!, nu[2]!, nu[3]!, nu[4]!, nu[5]!];
  const U = Math.hypot(u, v, w);
  const k = 0.5 * rho;
  const L2 = L * L;
  const L3 = L2 * L;
  const L4 = L3 * L;
  const ls = h.lowSpeed;
  // The extra sway and heave damping with way on (config hydro.way): in full from way.speed ahead or astern.
  const wayFade = Math.min(1, (u / h.way.speed) ** 2);
  const Yv = ls.Yv + wayFade * h.way.Yv;
  const Zw = ls.Zw + wayFade * h.way.Zw;
  const tau = new Float64Array(6);

  // …and ahead the yaw damping of a boat lying still goes: N′r has it (180° at 4 knots took 330 s). Astern it stays:
  // without it a surfaced boat, its sail dry, stands only 0.1–0.2°/s before it swings round.
  tau[0] = k * L2 * h.Xuu * u * Math.abs(u) + ls.Xu * u;
  tau[1] = k * L2 * h.Yv * U * v + k * L3 * h.Yr * U * r + Yv * v;
  tau[2] = k * L2 * h.Zw * U * w + k * L3 * h.Zq * U * q + Zw * w;
  tau[3] = k * L4 * h.Kp * U * p + (ls.KpSurfaced + (ls.Kp - ls.KpSurfaced) * sailWet) * p + h.Kpp * p * Math.abs(p);
  // The moments from the angle of attack: the Munk part with u, the fin part with |u| (angleOfAttackMoments).
  // Earlier the whole M′w went with u·w and the whole N′v with U·v, so that the fins' part changed sign astern
  // in pitch and the Munk part did not in yaw. Both vanish without way, for a boat rising straight up: with
  // U·w a boat blowing its ballast with little way pitched bow down however it moved.
  const aoa = angleOfAttackMoments(cfg, nu, rho, munk ?? hullMunk(cfg, hull, rho));
  tau[4] = aoa.pitch + k * L4 * h.Mq * U * q + ls.Mq * q;
  tau[5] = aoa.yaw + k * L4 * h.Nr * U * r + ls.Nr * (1 - (u > 0 ? wayFade : 0)) * r;

  // Cross-flow drag integrated along the hull [F21 §6.4].
  for (const sl of hull.slices) {
    const vl = v + sl.x * r;
    const wl = w - sl.x * q;
    const vc = Math.hypot(vl, wl);
    if (vc === 0) continue;
    const c = -k * h.crossFlowCd * 2 * sl.r * sl.dx * vc;
    const dY = c * vl;
    const dZ = c * wl;
    tau[1] += dY;
    tau[2] += dZ;
    tau[4] += -sl.x * dZ;
    tau[5] += sl.x * dY;
  }
  return tau;
}
