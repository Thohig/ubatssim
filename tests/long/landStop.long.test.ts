import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';

/** A boat on the Atlantic without current over a seabed of its own, the crew on everything. */
const boat = (init: InitialConditions): Controller => {
  const c = new Controller(new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, ...init }));
  c.crewTakesAll();
  return c;
};
const said = (c: Controller, re: RegExp) => c.log.some((e) => re.test(e.text));
const run = (c: Controller, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 100; i++) {
    c.step();
    each?.();
  }
};
describe('stopped for land with the surface as the target', () => {
  // A dive to a stop with a shore 140 m ahead: the safety net took the target to the surface and the crew
  // stopped for the land. No speed for the planes (land ahead), no hovering towards the surface, and nobody
  // blew: the boat sank from 8,6 to 18,4 m in six minutes under "Går upp till ytan", 0,8 m over the bottom.
  // (The shore was 150 m ahead while the stop from 6 knots took the boat 96 m on, to 185 m, in over the rising
  // ground. With the shaft reversing faster it takes 56 m: from the same place the boat stops at 144 m, short of
  // the slope, in 60 m of water where the 13 m ordered are free. With the slope 10 m nearer it ends over it again.)
  it('the crew blows the main ballast: the boat comes up instead of sinking', () => {
    const c = boat({ ground: (n: number) => (n < 140 ? 60 : Math.max(2, 60 - (n - 140) * 0.6)) });
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
    let deepest = 0;
    let grounded = false;
    for (let i = 0; i < 300 * 100; i++) {
      c.step();
      deepest = Math.max(deepest, c.sim.y[2]!);
      grounded ||= c.sim.groundContacts > 0;
    }
    expect(said(c, /land förut/)).toBe(true);
    expect(said(c, /Ingen fart att stiga på: huvudballasten blåses för ytläge\./)).toBe(true);
    expect(deepest).toBeLessThan(12);
    expect(grounded).toBe(false);
    expect(c.surfaceHold).toBe(true);
    expect(c.sim.y[2]!).toBeLessThan(2.5);
  });
});

describe('stopped for land with the depth limited to less than the crew hovers to', () => {
  // The same dive towards a gentler slope (0,3) from 100 m: stopped for the land at 180 m with the safety net's
  // limit at 7 m, between the surface (where the crew blows) and the 8 m it hovers to: no speed for the planes, no
  // hovering and no blow, and the boat sank from 6 to 21 m in five minutes and on to the bottom at 26 m (576 s).
  it('the crew hovers as high as it can: the boat is held at 8 m instead of sinking', () => {
    const c = boat({ ground: (n: number) => (n < 100 ? 60 : Math.max(2, 60 - (n - 100) * 0.3)) });
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
    let deepest = 0;
    let grounded = false;
    run(c, 600, () => {
      deepest = Math.max(deepest, c.sim.y[2]!);
      grounded ||= c.sim.groundContacts > 0;
    });
    expect(said(c, /land förut/)).toBe(true);
    expect(c.setpoints.depth).toBeGreaterThanOrEqual(5);
    expect(c.setpoints.depth).toBeLessThan(8);
    expect(c.hovering).toBe(true);
    expect(grounded).toBe(false);
    // It sinks to 13,3 m before the compensation has it, and lies between 8,4 and 9,1 m from 450 s.
    expect(deepest).toBeLessThan(16);
    expect(Math.abs(c.sim.y[2]! - 8)).toBeLessThan(2);
  });
});
