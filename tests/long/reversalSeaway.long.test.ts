import { describe, expect, it } from 'vitest';
import { boat } from './reversalBoat';

describe('the weight at the reversal speed in a seaway', () => {
  // Led by the vertical speed as it is, heave and all, and with the share read from the speed with the waves'
  // surge in it, the wanted weight swung with every wave: 38 pump orders (990 l) in ten minutes at 30 m and 34
  // (1320 l) at 20 m, where there were 0 and 11 before the weight carried the depth.
  for (const [speed, depth, most] of [[1.45, 30, 8], [1.35, 20, 11]] as const) {
    it(`${speed} m/s at ${depth} m in a moderate sea: the pump does not go in and out with the waves`, () => {
      const c = boat(speed, depth, depth, 'moderate');
      let off = 0;
      for (let i = 0; i < 60000; i++) {
        c.step();
        if (i >= 30000 && i % 10 === 0) off = Math.max(off, Math.abs(c.sim.y[2]! - depth));
      }
      const orders = c.log.filter((e) => e.text.includes('ompens'));
      expect(orders.length).toBeLessThanOrEqual(most);
      // And the depth is still held (the boat lay 0.55 and 1.04 m off without the weight).
      expect(off).toBeLessThan(0.5);
    });
  }
});
