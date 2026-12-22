import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { PERISCOPE_DEPTH } from '../../src/control/crew';
import { Simulation } from '../../src/sim/simulation';

describe('the trim assistant in a seaway', () => {
  // Rough Atlantic, a dive to a stop at periscope depth: the crew keeps 4 knots in the seaway and never hovers.
  // The heaviness kept for the hovering (`divingToStop`) then stopped all compensation for good: 400 l more
  // water inside (as from a leak) was never pumped out.
  it('a dive to a stop held at way in the seaway is still compensated', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', sea: 'rough' }));
    c.crewTakesAll();
    const later: number[] = [];
    const submit = c.submit.bind(c);
    c.submit = ((order, source) => {
      if (order.kind === 'compensate' && source === 'assist' && c.sim.t > 130) later.push(order.litres);
      return submit(order, source);
    }) as Controller['submit'];
    c.submit({ kind: 'setDepth', depth: PERISCOPE_DEPTH }, 'keyboard');
    let flooded = false;
    for (let i = 0; i < 380 * 100; i++) {
      c.step();
      if (!flooded && c.sim.t >= 130) {
        flooded = true;
        // Straight into the tank: taken in with the pump, the crew's next order stopped it before it was in.
        c.sim.tankById('comp')!.s.water += 0.4;
      }
    }
    expect(c.conn.seawayHeld).toBe(true);
    expect(c.hovering).toBe(false);
    expect(later.some((l) => l < 0)).toBe(true);
  }, 120_000);
});
