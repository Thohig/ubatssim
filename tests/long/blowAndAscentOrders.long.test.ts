import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import type { Order } from '../../src/control/orders';
import { Simulation } from '../../src/sim/simulation';

const KN = 1852 / 3600;
const NO_CURRENT = { speed: 0, toward: 0, decay: 1 };

describe('a depth order in the final part of the ascent', () => {
  it('an arrow key to a new shallow depth ends the ascent there, and the crew leaves 6 knots', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', current: NO_CURRENT, depth: 48, speed: 0, neutral: true, heading: 0 }));
    c.crewTakesAll();
    c.setpoints.depth = 48;
    const send = (o: Order) => c.submit(o, 'touch');
    const run = (seconds: number, until?: () => boolean) => {
      for (let i = 0; i < seconds * 100; i++) {
        c.step();
        if (i % 10 === 0 && until?.()) return;
      }
    };
    run(5);
    send({ kind: 'setDepth', depth: 13 });
    run(200, () => c.ascent.phase === 'final');
    expect(c.ascent.phase).toBe('final');
    // The two Down arrows: 23 m, still shallower than the levelling depth.
    send({ kind: 'adjustDepth', deltaMetres: 5 });
    send({ kind: 'adjustDepth', deltaMetres: 5 });
    run(300, () => !c.ascent.active);
    expect(c.setpoints.depth).toBe(23);
    expect(c.ascent.active).toBe(false);
    expect(Math.abs(c.sim.kinematics().depth - 23)).toBeLessThan(1.5);
    run(60);
    expect(c.sim.kinematics().u / KN).toBeLessThan(3);
  });
});
