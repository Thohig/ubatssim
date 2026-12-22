import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';

const KN = 1852 / 3600;

/** Neutral and level in calm, deep water with the crew at everything, at `knots` on a straight course. */
const slowBoat = (knots: number, depth: number, to = depth) => {
  const c = new Controller(new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, depth, neutral: true, speed: knots * KN }));
  c.crewTakesAll();
  c.submit({ kind: 'setSpeed', knots }, 'keyboard');
  c.submit({ kind: 'setDepth', depth: to }, 'keyboard');
  c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
  return c;
};
const stalls = (c: Controller) => c.log.filter((e) => e.text.startsWith('Djuprodren orkar inte')).length;

describe('slow ahead under the reversal speed of the planes (1.5–2.5 knots)', () => {
  // The depth loop used to feed its own error here: the planes wound to 24° dive while the boat rose 2.3 m,
  // the crew ran 4 knots, came back, and the second time kept 4 knots for good.
  for (const [knots, depth] of [[2, 100], [2.5, 100], [1.5, 40]] as const) {
    it(`${knots} knots at ${depth} m holds the depth, and the ordered speed`, () => {
      const c = slowBoat(knots, depth);
      let most = 0;
      for (let i = 0; i < 60000; i++) {
        c.step();
        if (i % 10 === 0) most = Math.max(most, Math.abs(c.sim.y[2]! - depth));
      }
      expect(most).toBeLessThan(0.5);
      expect(stalls(c)).toBe(0);
      expect(c.conn.crewSpeed()).toBeNull();
      expect(c.sim.kinematics().u / KN).toBeCloseTo(knots, 1);
    });
  }

  // Just under the reversal speed (1.44–1.47 m/s). With the reference fading out from 1.3 m/s the planes lay
  // idle here, and the boat hung up to 1 m shallow for minutes.
  it('2.75 knots at 100 m holds the depth, and the ordered speed', () => {
    const c = slowBoat(2.75, 100);
    let most = 0;
    for (let i = 0; i < 120000; i++) {
      c.step();
      if (i % 10 === 0) most = Math.max(most, Math.abs(c.sim.y[2]! - 100));
    }
    expect(most).toBeLessThan(0.5);
    expect(stalls(c)).toBe(0);
    expect(c.conn.crewSpeed()).toBeNull();
    expect(c.sim.kinematics().u / KN).toBeCloseTo(2.75, 1);
  });

  it('a depth change at 2 knots ends at 2 knots on the depth (the crew borrows 4 knots once at most)', () => {
    const c = slowBoat(2, 60, 75);
    for (let i = 0; i < 60000; i++) c.step();
    let most = 0;
    for (let i = 0; i < 30000; i++) {
      c.step();
      if (i % 10 === 0) most = Math.max(most, Math.abs(c.sim.y[2]! - 75));
    }
    expect(most).toBeLessThan(1);
    expect(stalls(c)).toBeLessThanOrEqual(1);
    expect(c.log.some((e) => e.text.startsWith('Djuprodren orkar inte heller nu'))).toBe(false);
    expect(c.conn.crewSpeed()).toBeNull();
    expect(c.sim.kinematics().u / KN).toBeCloseTo(2, 1);
  });
});
