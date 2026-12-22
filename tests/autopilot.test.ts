import { describe, expect, it } from 'vitest';
describe('a course reversal', () => {
  it('a target 180° off turns the boat round (the wrapped error used to flip sign and hold it on its course)', async () => {
    const { Controller } = await import('../src/control/controller');
    const { Simulation } = await import('../src/sim/simulation');
    const c = new Controller(new Simulation({ depth: 30, neutral: true, heading: 0, speed: 2 }));
    c.crewTakesAll();
    c.submit({ kind: 'setHeading', heading: 180 }, 'keyboard');
    for (let i = 0; i < 18000; i++) c.step();
    const h = (c.sim.kinematics().heading * 180) / Math.PI;
    expect(Math.min(h, 360 - h)).toBeGreaterThan(60);
  });
});

describe('the depth autopilot under the reversal speed of the planes', () => {
  const KN = 1852 / 3600;
  /** Level, 1 m shallower than the target of 100 m. */
  const shallow = (knots: number) => ({ depth: 99, depthRate: 0, pitch: 0, pitchRate: 0, heading: 0, yawRate: 0, speed: knots * KN });

  it('works the planes the other way at 2 knots: their lift moves the boat, not the pitch they give it', async () => {
    const { Autopilot } = await import('../src/control/autopilot');
    // With speed on: bow down, dive planes. At 2 knots dive planes lift the stern and the whole boat with it.
    expect(new Autopilot().planes(100, shallow(4), 0.01)).toBeGreaterThan(0);
    expect(new Autopilot().planes(100, shallow(3), 0.01)).toBeGreaterThan(0);
    expect(new Autopilot().planes(100, shallow(2), 0.01)).toBeLessThan(0);
    expect(new Autopilot().planes(100, shallow(2.5), 0.01)).toBeLessThan(0);
  });

  it('is unchanged from 1.5 m/s and astern', async () => {
    const { Autopilot, AUTOPILOT_TUNING } = await import('../src/control/autopilot');
    const usual = { ...AUTOPILOT_TUNING, slowPlanes: { below: -2, above: -1 } } as unknown as typeof AUTOPILOT_TUNING;
    for (const knots of [2.92, 4, 12, -2, -3]) {
      expect(new Autopilot().planes(100, shallow(knots), 0.01)).toBe(new Autopilot(usual).planes(100, shallow(knots), 0.01));
    }
  });
});
