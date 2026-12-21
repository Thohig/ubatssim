import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { PERISCOPE_DEPTH } from '../../src/control/crew';
import { Simulation } from '../../src/sim/simulation';
import { periscopeInSeaway } from '../seaway';

const KN = 1852 / 3600;

// The crew hovered, but could not: on most courses the boat came up with the sail out for good (shallower than 8 m
// the hovering ended and nothing took it down), on others it sank to 19–24 m.
describe('Stopp at periscope depth in a moderate sea', () => {
  it.each([0, 90, 180, 270])('course %d°: the crew keeps 4 knots, holds the depth and says so', (heading) => {
    const { c, ...r } = periscopeInSeaway('moderate', 0, heading, 300);
    expect(r.min).toBeGreaterThan(11.5);
    expect(r.max).toBeLessThan(14.5);
    expect(r.sailOut).toBe(0);
    expect(c.crewSpeed()).toEqual({ knots: 4, reason: 'sjögången' });
    expect(c.conn.plan().text).toMatch(/^Kan inte stoppa i sjögången här: går 4 knop/);
    expect(c.log.some((e) => /^Sjögången är för stor för att ligga still på 13 m: besättningen går 4 knop\. Från 1\d m/.test(e.text))).toBe(true);
  });
});

// 1000 kg light on the way up is more than the pump takes back over the last metres: past 13 m to 5 m, and there the
// hovering had ended.
describe('Stopp on the way from 100 m to periscope depth', () => {
  it.each(['atlantic', 'westCoast'] as const)('%s: hovers up without going past it', (area) => {
    const c = new Controller(new Simulation({ area, depth: 100, neutral: true, speed: 8 * KN, ground: () => 300 }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 8 }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: PERISCOPE_DEPTH }, 'keyboard');
    let stopped = false;
    let shallowest = Infinity;
    for (let i = 0; i < 1000 * 100; i++) {
      c.step();
      const d = c.sim.y[2]!;
      shallowest = Math.min(shallowest, d);
      if (!stopped && d < 78) {
        stopped = true;
        c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
      }
    }
    expect(stopped).toBe(true);
    expect(shallowest).toBeGreaterThan(11);
    expect(c.sim.y[2]!).toBeLessThan(15);
  });
});
