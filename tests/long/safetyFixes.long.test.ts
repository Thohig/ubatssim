import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';

const KN = 1852 / 3600;
/** A boat on the Atlantic without current over a seabed of its own, the crew on everything. */
const boat = (init: InitialConditions): Controller => {
  const c = new Controller(new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, ...init }));
  c.crewTakesAll();
  return c;
};
const said = (c: Controller, re: RegExp) => c.log.some((e) => re.test(e.text));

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

describe('stopped for land with the surface as the target', () => {
  // A dive to a stop with a shore 150 m ahead: the safety net took the target to the surface and the crew
  // stopped for the land. No speed for the planes (land ahead), no hovering towards the surface, and nobody
  // blew: the boat sank from 8,6 to 18,4 m in six minutes under "Går upp till ytan", 0,8 m over the bottom.
  it('the crew blows the main ballast: the boat comes up instead of sinking', () => {
    const c = boat({ ground: (n: number) => (n < 150 ? 60 : Math.max(2, 60 - (n - 150) * 0.6)) });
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
    expect(deepest).toBeLessThan(10);
    expect(grounded).toBe(false);
    expect(c.surfaceHold).toBe(true);
    expect(c.sim.y[2]!).toBeLessThan(2.5);
  });
});

describe('sinking with a leak where land stops the engine', () => {
  // Stopped at 100 m with a leak, land 500 m ahead: the 6 knots for the planes ended at the land, and the
  // boat sank on to the bottom at 240 m; only the blow at 255 m saved it.
  it('the crew blows when the engine cannot carry the boat: no grounding, far from the depth limit', () => {
    const c = boat({ depth: 100, neutral: true, speed: 0, ground: (n: number) => (n < 500 ? 300 : Math.max(2, 300 - (n - 500) * 1.5)), leaks: { fore: 3e-3 } });
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 100 }, 'touch');
    let deepest = 0;
    let grounded = false;
    for (let i = 0; i < 450 * 100; i++) {
      c.step();
      deepest = Math.max(deepest, c.sim.y[2]!);
      grounded ||= c.sim.groundContacts > 0;
    }
    expect(said(c, /Maskinen går 6 knop så att djuprodren bär den/)).toBe(true);
    expect(said(c, /med land förut kan maskinen inte bära den: besättningen blåser huvudballasten/)).toBe(true);
    expect(said(c, /närmar sig krossdjupet/)).toBe(false);
    expect(grounded).toBe(false);
    expect(deepest).toBeLessThan(180);
    expect(c.sim.y[2]!).toBeLessThan(3);
  });
});
