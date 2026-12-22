import { describe, expect, it } from 'vitest';
import { ENVIRONMENT } from '../src/sim/config/environment';
import { SEA_STATES } from '../src/sim/config/seaStates';
import { sliceSurface, submergedCircle } from '../src/sim/hydrostatics';
import { waterDensity } from '../src/sim/environment';
import type { Mat3 } from '../src/sim/math/mat';
import type { Vec3 } from '../src/sim/math/vec3';
import { Simulation } from '../src/sim/simulation';
import { waveInertiaForces } from '../src/sim/waveForces';
import { waveAcceleration, waveComponents, waveConvection, waveElevation, waveTotalAcceleration, waveVelocity } from '../src/sim/waves';

// A4, from the Swift port (VagkraftTests and SugkraftTests, milestone 9): the acceleration against numerical
// derivatives of `waveVelocity`, and the suction against the mean of the force. The bounds are the Swift tests'.
const comps = waveComponents(SEA_STATES.rough);
const POINTS: [number, number, number, number][] = [
  [0, 0, 5, 0],
  [37, -12, 13, 21.3],
  [-80, 44, 30, 140],
];
const I: Mat3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

describe("the waves' inertia force", () => {
  it('the local acceleration is the time derivative of waveVelocity', () => {
    const h = 1e-4;
    for (const [n, e, d, t] of POINTS) {
      const a = waveAcceleration(comps, n, e, d, t);
      const p = waveVelocity(comps, n, e, d, t + h);
      const m = waveVelocity(comps, n, e, d, t - h);
      for (let i = 0; i < 3; i++) expect(Math.abs(a[i]! - (p[i]! - m[i]!) / (2 * h))).toBeLessThan(1e-6);
    }
  });

  it('the convective part is (u·∇)u with the gradient from waveVelocity, and it points up on average', () => {
    const h = 1e-4;
    for (const [n, e, d, t] of POINTS) {
      const u = waveVelocity(comps, n, e, d, t);
      const du = (dn: number, de: number, dd: number): Vec3 => {
        const p = waveVelocity(comps, n + dn, e + de, d + dd, t);
        const m = waveVelocity(comps, n - dn, e - de, d - dd, t);
        return [(p[0] - m[0]) / (2 * h), (p[1] - m[1]) / (2 * h), (p[2] - m[2]) / (2 * h)];
      };
      const gn = du(h, 0, 0);
      const ge = du(0, h, 0);
      const gd = du(0, 0, h);
      const c = waveConvection(comps, n, e, d, t);
      for (let i = 0; i < 3; i++) expect(Math.abs(c[i]! - (u[0] * gn[i]! + u[1] * ge[i]! + u[2] * gd[i]!))).toBeLessThan(1e-7);
    }
    // The time mean at a point at 10 m: ∇(|u|²/2) points towards the surface (negative down).
    let mean = 0;
    for (let i = 0; i < 2000; i++) mean += waveConvection(comps, 0, 0, 10, i * 0.37)[2];
    expect(mean / 2000).toBeLessThan(0);
  });

  it('the one-pass total acceleration is exactly the local plus the convective part', () => {
    for (const [n, e, d, t] of [...POINTS, [12, 3, -0.4, 7] as [number, number, number, number]]) {
      const a = waveAcceleration(comps, n, e, d, t);
      const c = waveConvection(comps, n, e, d, t);
      expect(waveTotalAcceleration(comps, n, e, d, t)).toEqual([a[0] + c[0], a[1] + c[1], a[2] + c[2]]);
    }
  });

  it('on a hull floating half out the whole Froude–Krylov force acts on what is under water, sideways too', () => {
    // The hydrostatics gives nothing sideways, and upwards only the pressure as if it did not fade with the depth
    // (the rest is ρ·A·a_z, the Smith effect). Faded in from a half submerged slice, the coefficient followed the
    // wave up the hull, and that gave a mean force and yaw moment: no course across the sea under 5–6 knots.
    const sim = new Simulation({ area: 'atlantic', sea: 'moderate' });
    const pos: Vec3 = [sim.y[0]!, sim.y[1]!, sim.y[2]!];
    for (const t of [0, 3.1, 17.7]) {
      const elev = sliceSurface(sim.hull, pos, I, (a, b) => waveElevation(sim.waves, a, b, t));
      const tau = waveInertiaForces(sim.hull, pos, I, sim.waves, t, 1025, sim.waveAddedMass, elev);
      let fy = 0;
      let fz = 0;
      let part = 0;
      sim.hull.slices.forEach((sl, i) => {
        const area = submergedCircle(sl.r, pos[2] + elev[i]!).area;
        if (area > 0 && area < Math.PI * sl.r * sl.r) part++;
        const a = waveTotalAcceleration(sim.waves, pos[0] + sl.x, pos[1], pos[2], t);
        fy += 1025 * (1 + sim.waveAddedMass) * area * sl.dx * a[1];
        fz += 1025 * (1 + sim.waveAddedMass) * area * sl.dx * a[2];
      });
      // Most of the hull's length lies in the surface.
      expect(part).toBeGreaterThan(sim.hull.slices.length / 2);
      expect(Math.abs(fy)).toBeGreaterThan(1e4);
      expect(tau[1]! / fy).toBeCloseTo(1, 9);
      expect(tau[2]! / fz).toBeCloseTo(1, 9);
    }
  });

  it('gives no force in a calm sea', () => {
    const sim = new Simulation({ depth: 13, neutral: true });
    const tau = waveInertiaForces(sim.hull, [0, 0, 13], I, [], 0, 1025, sim.waveAddedMass, new Float64Array(sim.hull.slices.length));
    expect(Array.from(tau)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe("the waves' suction", () => {
  it('seaSuction is the mean of the wave force on a fixed hull, zero in a calm sea, and falls off with depth', () => {
    const sim = new Simulation({ depth: 13, neutral: true, area: 'atlantic', sea: 'rough' });
    const pos: Vec3 = [sim.y[0]!, sim.y[1]!, sim.y[2]!];
    const R = I;
    let sum = 0;
    const n = 12000;
    for (let i = 0; i < n; i++) {
      const t = i * 0.1;
      const elev = sliceSurface(sim.hull, pos, R, (a, b) => waveElevation(sim.waves, a, b, t));
      sum += waveInertiaForces(sim.hull, pos, R, sim.waves, t, waterDensity(13, sim.water), sim.waveAddedMass, elev)[2]!;
    }
    const mean = -sum / n / ENVIRONMENT.g; // up [kg]
    expect(Math.abs(mean / sim.seaSuction(13) - 1)).toBeLessThan(0.05);
    expect(sim.seaSuction(20)).toBeLessThan(sim.seaSuction(13) / 2);
    expect(new Simulation({ depth: 13, neutral: true }).seaSuction(13)).toBe(0);
  });
});
