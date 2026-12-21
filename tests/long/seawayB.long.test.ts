import { describe, expect, it } from 'vitest';
import { periscopeInSeaway } from '../seaway';

// The waves travel towards 070°. At 4 knots the boat lay on 5,5–7 m (or 4 m) on the courses against them, with the
// hull out of the water up to a quarter of the time: the crew saw only the net buoyancy, not the waves' suction.
// The eight courses are split over two files (A and B).
describe('periscope depth in a rough sea at 4 knots', () => {
  it.each([45, 135, 225, 315])('course %d°: held, the hull never out of the water', (heading) => {
    const r = periscopeInSeaway('rough', 4, heading);
    expect(r.mean).toBeGreaterThan(10);
    expect(r.mean).toBeLessThan(14);
    expect(r.max).toBeLessThan(16.5);
    expect(r.hullOut).toBe(0);
    expect(r.sailOut).toBeLessThan(0.05);
  });
});
