import { describe, expect, it } from 'vitest';
import { FIN_FLOW, SUBMARINE, type FinDef } from '../src/sim/config/submarine';
import { axialShare, finForce, liftCoefficient } from '../src/sim/controlSurfaces';

const RHO = 1025;
const DEG = Math.PI / 180;
const fin = (actuator: FinDef['actuator']): FinDef => SUBMARINE.fins.find((f) => f.actuator === actuator)!;
const planes = fin('sternPlanes');
const rudder = fin('rudder');
const sail = fin(null);

describe('a fin deflected across the flow', () => {
  it('gives no force with no way on: a boat rising straight up gets nothing from its planes', () => {
    // 3 m/s straight up, planes hard over either way: the planes' force used to be 67 kN along the motion.
    for (const delta of [30 * DEG, -30 * DEG]) {
      const tau = finForce(planes, [0, 0, -3, 0, 0, 0], delta, RHO);
      expect(Math.abs(tau[2]!)).toBeLessThan(1e-6);
      expect(Math.abs(tau[4]!)).toBeLessThan(1e-6);
    }
    // Drifting sideways, rudder over.
    expect(Math.abs(finForce(rudder, [0, 1, 0, 0, 0, 0], 0.5, RHO)[1]!)).toBeLessThan(1e-6);
  });

  it('is continuous through no way: nothing jumps as the speed changes sign', () => {
    for (const [f, nu, delta] of [[planes, [0, 0, -3, 0, 0, 0], 0.5], [rudder, [0, 1, 0, 0, 0, 0], 0.5], [sail, [0, 1, 0, 0, 0, 0], 0]] as const) {
      const at = (u: number) => finForce(f, [u, nu[1], nu[2], 0, 0, 0], delta, RHO);
      const [ahead, astern] = [at(1e-6), at(-1e-6)];
      for (let i = 0; i < 6; i++) expect(Math.abs(ahead[i]! - astern[i]!)).toBeLessThan(1);
    }
    // Step by step from astern to ahead, deep in a cross flow: no step larger than the slope allows.
    let last = finForce(planes, [-2, 0, 1.5, 0, 0, 0], 0.4, RHO)[2]!;
    for (let u = -2 + 0.001; u <= 2; u += 0.001) {
      const z = finForce(planes, [u, 0, 1.5, 0, 0, 0], 0.4, RHO)[2]!;
      expect(Math.abs(z - last)).toBeLessThan(400);
      last = z;
    }
  });

  it('counts in full, exactly as before, up to the full angle, ahead and astern', () => {
    expect(axialShare(4, 1)).toBe(1);
    expect(axialShare(-4, -3.9)).toBe(-1);
    expect(axialShare(1, Math.tan(FIN_FLOW.fullAngle - 1e-6))).toBe(1);
    for (const u of [5, -3]) {
      const w = 0.8;
      const delta = 12 * DEG;
      const dir = Math.sign(u);
      const alpha = Math.atan2(w, Math.abs(u));
      const q = 0.5 * RHO * (u * u + w * w);
      const cl = liftCoefficient(planes, dir * delta + alpha) - liftCoefficient(planes, alpha);
      const tau = finForce(planes, [u, 0, w, 0, 0, 0], delta, RHO);
      expect(tau[2]).toBe(-q * planes.area * cl);
      const total = liftCoefficient(planes, dir * delta + alpha);
      expect(tau[0]).toBeCloseTo((-dir * q * planes.area * total * total) / (Math.PI * planes.aspectRatio), 6);
    }
  });

  it('fades smoothly from the full angle to the water straight across, with the sign of the axial flow', () => {
    let last = 1;
    for (let deg = 45; deg <= 90; deg += 1) {
      const s = axialShare(Math.cos(deg * DEG), Math.sin(deg * DEG));
      expect(s).toBeLessThanOrEqual(last + 1e-12);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(axialShare(-Math.cos(deg * DEG), Math.sin(deg * DEG))).toBeCloseTo(-s, 12);
      last = s;
    }
    expect(last).toBeLessThan(1e-12);
  });

  it("the sail's induced drag goes with the axial flow to nothing (it was ±1 kN on either side of no way)", () => {
    expect(Math.abs(finForce(sail, [1e-6, 1, 0, 0, 0, 0], 0, RHO)[0]!)).toBeLessThan(1e-3);
    expect(Math.abs(finForce(sail, [-1e-6, 1, 0, 0, 0, 0], 0, RHO)[0]!)).toBeLessThan(1e-3);
    // With way on it still acts against the flow, either way.
    expect(finForce(sail, [3, 0.5, 0, 0, 0, 0], 0, RHO)[0]!).toBeLessThan(0);
    expect(finForce(sail, [-3, 0.5, 0, 0, 0, 0], 0, RHO)[0]!).toBeGreaterThan(0);
  });
});
