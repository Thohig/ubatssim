import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';

const KN = 1852 / 3600;

describe('a leak at Sakta fram', () => {
  // The sinking watch counted only speeds under 4 knots: at exactly Sakta fram the boat sank 60 m to the
  // bottom of the Baltic and grounded at 4,1 knots, while 3 and 5 knots came through.
  it('gets the 6 knots that carry it, like a slower boat: no grounding', () => {
    const c = new Controller(new Simulation({ area: 'baltic', depth: 50, speed: 4 * KN, neutral: true, leaks: { fore: 5e-3 } }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 50 }, 'touch');
    let deepest = 0;
    let grounded = false;
    for (let i = 0; i < 420 * 100; i++) {
      c.step();
      deepest = Math.max(deepest, c.sim.y[2]!);
      grounded ||= c.sim.groundContacts > 0;
    }
    expect(c.log.some((e) => /Ubåten sjunker förbi 50 m: 4 knop bär den inte\. Maskinen går 6 knop/.test(e.text))).toBe(true);
    expect(grounded).toBe(false);
    expect(deepest).toBeLessThan(80);
    // The ordered speed stands: the telegraph shows the crew's own.
    expect(c.setpoints.speed).toBe(4);
  });
});
