/**
 * The waves' inertia force on the hull: Morison's inertia term per slice, ρ·(C_FK + C_a)·A·dx·a_n, a_n being the
 * water's total acceleration Du/Dt normal to the hull's axis. Before, the waves acted only through the
 * hydrostatics slice by slice and the orbital velocity: a submerged hull felt no wave. The Froude–Krylov part
 * (C_FK = 1, the pressure gradient in the undisturbed wave) and the added mass's part (C_a = k₂ from Lamb's
 * factors, the same as in M_A, so that a neutral boat without way follows the water) [Morison et al. 1950;
 * DNV-RP-C205 §6].
 *
 * At the surface the hydrostatics already takes the wave's pressure through the waterline slice by slice. The
 * Froude–Krylov part is therefore faded in from half to fully submerged slice, so that the same pressure is not
 * counted twice; the added mass's part applies to the submerged area all the way. APPROX. From the Swift port
 * (milestone 9).
 */
import { submergedCircle } from './hydrostatics';
import type { HullGeometry } from './hull';
import type { Mat3 } from './math/mat';
import type { Vec3 } from './math/vec3';
import { waveTotalAcceleration, type WaveComponent } from './waves';

/**
 * `waveInertiaForces(hull, pos, R, comps, t, rho, ca, surface)`: the generalized force [N, N·m] in the body.
 * `surface` is the waves' elevation at the slices (`sliceSurface`), the same as the hydrostatics gets.
 */
export function waveInertiaForces(
  hull: HullGeometry,
  pos: Vec3,
  R: Mat3,
  comps: readonly WaveComponent[],
  t: number,
  rho: number,
  ca: number,
  surface: ArrayLike<number>,
): Float64Array {
  const tau = new Float64Array(6);
  if (comps.length === 0) return tau;
  const s = Math.hypot(R[7], R[8]);
  const slices = hull.slices;
  for (let i = 0; i < slices.length; i++) {
    const sl = slices[i]!;
    // The slice centre in the world and its depth below the local water surface (as in restoringForces).
    const n = pos[0] + R[0] * sl.x;
    const e = pos[1] + R[3] * sl.x;
    const z = pos[2] + R[6] * sl.x;
    const zc = z + surface[i]!;
    const full = Math.PI * sl.r * sl.r;
    const area = s > 1e-9 ? submergedCircle(sl.r, zc / s).area : zc > 0 ? full : 0;
    if (area <= 0) continue;
    const f = area / full;
    const fk = Math.min(1, Math.max(0, (f - 0.5) / 0.5));
    // The total acceleration Du/Dt: the local and the convective part.
    const a = waveTotalAcceleration(comps, n, e, z, t);
    // The acceleration in body axes: Rᵀ·a.
    const ay = R[1] * a[0] + R[4] * a[1] + R[7] * a[2];
    const az = R[2] * a[0] + R[5] * a[1] + R[8] * a[2];
    const c = rho * (fk + ca) * area * sl.dx;
    const fy = c * ay;
    const fz = c * az;
    tau[1]! += fy;
    tau[2]! += fz;
    // The force at (x, 0, 0): r × F = (0, −x·F_z, x·F_y).
    tau[4]! -= sl.x * fz;
    tau[5]! += sl.x * fy;
  }
  return tau;
}
