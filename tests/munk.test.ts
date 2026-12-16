import { describe, expect, it } from 'vitest';
import { SUBMARINE } from '../src/sim/config/submarine';
import { buildHull } from '../src/sim/hull';
import { addedMassMatrix, angleOfAttackMoments, hullMunk, lambFactors } from '../src/sim/hydrodynamics';
import { Simulation } from '../src/sim/simulation';

// A1, from the Swift port (AnfallsvinkelTests, milestone 9): the moments from the angle of attack split into
// the Munk part and the fin part. Tested against the formula; the bounds are the Swift tests'.
const cfg = SUBMARINE;
const hull = buildHull(cfg.hull);
const rho = 1025;
const munk = hullMunk(cfg, hull, rho);
const k = 0.5 * rho * cfg.hull.length ** 3;
const nu = (u: number, v: number, w: number) => [u, v, w, 0, 0, 0];

describe('moments from the angle of attack', () => {
  it("the Munk part is Kirchhoff's term from Lamb's factors: M′ ≈ 0.013 in pitch, −0.013 in yaw", () => {
    const { k1, k2 } = lambFactors(cfg.hull.length / 2, cfg.hull.radius);
    const mf = rho * hull.volume;
    expect(Math.abs(munk.pitch - (k2 - k1) * mf)).toBeLessThan(1e-6 * munk.pitch);
    expect(munk.yaw).toBe(munk.pitch); // axisymmetric hull
    const prim = munk.pitch / k;
    expect(prim).toBeGreaterThan(0.012);
    expect(prim).toBeLessThan(0.014);
  });

  it("ahead the same moment as the earlier ½ρL³M′w·u·w, and close to ½ρL³N′v·U·v", () => {
    for (const [u, v, w] of [
      [4, 0.2, -0.3],
      [8, -0.5, 0.4],
      [1, 0.05, 0.02],
    ] as const) {
      const m = angleOfAttackMoments(cfg, nu(u, v, w), rho, munk);
      const pitch = k * cfg.hydro.Mw * u * w;
      expect(Math.abs(m.pitch - pitch)).toBeLessThanOrEqual(1e-9 * Math.abs(pitch));
      const yaw = k * cfg.hydro.Nv * u * v;
      expect(Math.abs(m.yaw - yaw)).toBeLessThanOrEqual(1e-9 * Math.abs(yaw));
      const U = Math.hypot(u, v, w);
      const yawU = k * cfg.hydro.Nv * U * v;
      expect(Math.abs(m.yaw - yawU)).toBeLessThan(0.02 * Math.abs(yawU));
    }
  });

  it('astern the Munk part changes sign, the fin part does not', () => {
    const [v, w] = [0.3, -0.2];
    for (const u of [0.5, 3]) {
      const ahead = angleOfAttackMoments(cfg, nu(u, v, w), rho, munk);
      const astern = angleOfAttackMoments(cfg, nu(-u, v, w), rho, munk);
      // The odd part in u is Munk, the even part the fins.
      const mp = Math.abs(munk.pitch * u * w);
      const my = Math.abs(munk.yaw * u * v);
      expect(Math.abs((ahead.pitch - astern.pitch) / 2 - munk.pitch * u * w)).toBeLessThan(1e-6 * mp);
      expect(Math.abs((ahead.pitch + astern.pitch) / 2 - (k * cfg.hydro.Mw - munk.pitch) * u * w)).toBeLessThan(1e-6 * mp);
      expect(Math.abs((ahead.yaw - astern.yaw) / 2 + munk.yaw * u * v)).toBeLessThan(1e-6 * my);
      expect(Math.abs((ahead.yaw + astern.yaw) / 2 - (k * cfg.hydro.Nv + munk.yaw) * u * v)).toBeLessThan(1e-6 * my);
    }
  });

  it('no moment without way ahead or astern: a straight rise and a pure sideways drift', () => {
    const m = angleOfAttackMoments(cfg, nu(0, 0.4, -0.6), rho, munk);
    expect(m.pitch).toBe(0);
    expect(m.yaw).toBe(0);
  });

  it('the fin part stabilizes ahead: the pitch moment of the fin part alone opposes the angle of attack', () => {
    // Fin part = M′w − Munk ≈ −0.0075 (stabilizing), and in yaw N′v + Munk ≈ +0.005.
    const finPitch = cfg.hydro.Mw - munk.pitch / k;
    const finYaw = cfg.hydro.Nv + munk.yaw / k;
    expect(finPitch).toBeLessThan(-0.006);
    expect(finPitch).toBeGreaterThan(-0.009);
    expect(finYaw).toBeGreaterThan(0.004);
    expect(finYaw).toBeLessThan(0.006);
  });

  it('the Munk moment comes from the hull alone, at the surface density', () => {
    const sim = new Simulation({ depth: 50 });
    const own = hullMunk(cfg, sim.hull, sim.water.rhoSurface);
    expect(sim.munk.pitch).toBe(own.pitch);
    expect(sim.munk.yaw).toBe(own.yaw);
    const MA = addedMassMatrix(cfg, sim.hull, sim.water.rhoSurface, 0);
    expect(sim.munk.pitch).toBe(MA.get(2, 2) - MA.get(0, 0));
  });
});
