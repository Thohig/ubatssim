import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';

// Diving east towards the archipelago on the West Coast, the boat climbs over the rising ground as the safety net
// lifts the depth target, through the halocline (500 kg heavier 30 m up), and the crew stops for the land at the
// top of the slope with the bow 10° up and 5–10 m of water under the keel. Two things then put it on the bottom,
// for up to 46 s, in 7 of 12 runs at 5–10 knots from 60 and 80 m: nothing had been pumped on the way up (the target
// was never 20 m above the boat, and the boat never steady), and the fast reversal of the shaft with the bow up
// drove it down (rising 0,17 m/s to sinking 0,1 m/s in 15 s). Measured now: least water under the keel 3,0–8,2 m.
describe('stopped for land at the top of a climb over rising ground, the boat does not settle on the bottom', () => {
  it.each([
    [6, 60],
    [6, 80],
    [8, 80],
    [9, 80],
  ])('east at %d knots from %d m: no touch, and 2 m under the keel all the way', (knots, depth) => {
    const c = new Controller(new Simulation({}));
    c.crewTakesAll();
    c.submit({ kind: 'setHeading', heading: 90 }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots }, 'keyboard');
    c.submit({ kind: 'setDepth', depth }, 'keyboard');
    let least = Infinity;
    let touched = false;
    for (let i = 0; i < 1000 * 100; i++) {
      c.step();
      touched ||= c.sim.groundContacts > 0;
      if (i % 100 === 0) least = Math.min(least, c.sim.leastUnderKeel());
    }
    expect(c.log.some((e) => /land förut! Besättningen slår full back/.test(e.text))).toBe(true);
    expect(c.setpoints.speed).toBe(0);
    expect(touched).toBe(false);
    expect(c.log.some((e) => /Grundstötning/.test(e.text))).toBe(false);
    expect(least).toBeGreaterThan(2);
    // The crew pumped on the way up, before the stop.
    const stopAt = c.log.find((e) => /land förut! Besättningen slår full back/.test(e.text))!.t;
    expect(c.log.some((e) => /^Kompensera ut/.test(e.text) && e.t < stopAt - 30 && e.t > 300)).toBe(true);
  });
});
