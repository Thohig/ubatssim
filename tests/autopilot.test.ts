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

  it('works the planes in full on either side of a narrow band at the reversal speed (1.42–1.48 m/s)', async () => {
    const { Autopilot, AUTOPILOT_TUNING } = await import('../src/control/autopilot');
    const usual = { ...AUTOPILOT_TUNING, slowPlanes: { below: -2, above: -1 } } as unknown as typeof AUTOPILOT_TUNING;
    const reversed = { ...AUTOPILOT_TUNING, slowPlanes: { below: 8, above: 9 } } as unknown as typeof AUTOPILOT_TUNING;
    // 2.6 and 2.75 knots (1.34 and 1.41 m/s): the other way, in full. With the band from 1.3 m/s the reference
    // was 0.6 and 0.15 of that, and the planes lay idle while the boat hung off its depth.
    for (const knots of [2.6, 2.75]) {
      expect(new Autopilot().planes(100, shallow(knots), 0.01)).toBe(new Autopilot(reversed).planes(100, shallow(knots), 0.01));
    }
    // 2.9 knots (1.49 m/s): the usual way, in full.
    expect(new Autopilot().planes(100, shallow(2.9), 0.01)).toBe(new Autopilot(usual).planes(100, shallow(2.9), 0.01));
  });

  // In a seaway the speed through the water swings with each wave. At 2.7 knots ± 0.3 that took it across the band
  // and back every 6 s, and the planes went from rise to dive and back each time.
  it('a wave that takes the speed across the band and back does not turn the planes over', async () => {
    const { Autopilot } = await import('../src/control/autopilot');
    const ap = new Autopilot();
    let turns = 0;
    let last = 0;
    for (let i = 0; i < 6000; i++) {
      const speed = 1.4 + 0.15 * Math.sin((2 * Math.PI * i * 0.01) / 6);
      const sign = Math.sign(ap.planes(100, { ...shallow(0), speed }, 0.01));
      if (last !== 0 && sign !== 0 && sign !== last) turns++;
      if (sign !== 0) last = sign;
    }
    expect(turns).toBe(0);
    // Under the reversal speed on average: the other way, as at 2 knots.
    expect(last).toBe(-1);
  });
});

describe('a new course after an earlier turn', () => {
  it('turns the short way round, whatever side the last turn overshot to', async () => {
    const { Autopilot } = await import('../src/control/autopilot');
    const DEG = Math.PI / 180;
    const at = (heading: number) => ({ depth: 100, depthRate: 0, pitch: 0, pitchRate: 0, heading: heading * DEG, yawRate: 0, speed: 4 });
    for (const side of [1, -1]) {
      const ap = new Autopilot();
      // The end of a turn to 090 (270): 1.5° past the course, so the error points back.
      const first = side === 1 ? 90 : 270;
      expect(Math.sign(ap.rudder(first * DEG, at(first + side * 1.5), 0.01))).toBe(-side);
      // A new course 175° to the same side as the earlier turn: the short way is that side.
      const next = first + side * 175;
      expect(Math.sign(ap.rudder(next * DEG, at(first), 0.01))).toBe(side);
      // …and the turn keeps its direction when the wrapped error flips past the far side.
      expect(Math.sign(ap.rudder(next * DEG, at(first - side * 8), 0.01))).toBe(side);
    }
  });
});

describe('the rudder stern first on the surface', () => {
  it('steers gently by the course and firmly by the slide (2 rad/rad on the course drove the boat round)', async () => {
    const { Autopilot } = await import('../src/control/autopilot');
    const DEG = Math.PI / 180;
    const KN = 1852 / 3600;
    const at = (knots: number, off: number, sway = 0) => ({ depth: 3, depthRate: 0, pitch: 0, pitchRate: 0, heading: -off * DEG, yawRate: 0, speed: knots * KN, sway });
    // 3° to starboard of the bow to go: a degree or two of rudder at half and full astern, not six.
    for (const knots of [-4, -6.5]) {
      const rudder = new Autopilot().rudder(0, at(knots, 3), 0.01) / DEG;
      expect(rudder).toBeGreaterThan(0);
      expect(rudder).toBeLessThan(1.5);
    }
    // The slide counts the other way below the speed where the rudder's hold on the slow swing changes sign.
    const slid = (knots: number) => {
      const ap = new Autopilot();
      let rudder = 0;
      for (let i = 0; i < 2000; i++) rudder = ap.rudder(0, at(knots, 0, 0.005), 0.01);
      return rudder / DEG;
    };
    expect(slid(-4)).toBeGreaterThan(5);
    expect(slid(-2)).toBeLessThan(-5);
    // A large error counts as `near` at most: the crew makes the turn going ahead.
    const ap = new Autopilot();
    expect(ap.rudder(0, at(-4, 60), 0.01)).toBeCloseTo(new Autopilot().rudder(0, at(-4, 6), 0.01), 12);
  });
});
