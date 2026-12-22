import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';

const NO_CURRENT = { speed: 0, toward: 0, decay: 1 };

describe('hovering: the integral', () => {
  // A small leak by the target wound the integral to 188 kg light; the boat then rose 3,5 m above the target,
  // outside the integral's zone, and hung there for good (26,3–26,8 m against 30 m, also dry again).
  it('what a leak taught it is forgotten outside the zone: the boat comes back to the target', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', current: NO_CURRENT, ground: () => 1000, depth: 30, neutral: true, speed: 0, leaks: { engine: 0.002 } }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 30 }, 'touch');
    let worst = 0;
    for (let i = 0; i < 700 * 100; i++) {
      c.step();
      if (c.sim.t > 500) worst = Math.max(worst, Math.abs(c.sim.y[2]! - 30));
    }
    expect(c.hovering).toBe(true);
    expect(worst).toBeLessThan(2);
  });
});
