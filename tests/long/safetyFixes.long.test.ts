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
const DEG = Math.PI / 180;
const said = (c: Controller, re: RegExp) => c.log.some((e) => re.test(e.text));
const run = (c: Controller, seconds: number, each?: () => void) => {
  for (let i = 0; i < seconds * 100; i++) {
    c.step();
    each?.();
  }
};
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
    expect(deepest).toBeLessThan(12);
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

describe('sinking past the target with land ahead', () => {
  /** Water 300 m deep up to `from` m north, shoaling by `slope` m per metre from there. */
  const wall = (from: number, slope: number) => (n: number) => (n < from ? 300 : Math.max(2, 300 - (n - from) * slope));

  // The safety net lifts the depth target for the land while a sound boat is still on its way down: it is below
  // the target and sinking for a while, with land ahead. The crew blew, the shaft stopped for the fast rise, and
  // the boat ran on into the land at 4 knots.
  it('a sound boat diving towards land is not blown: the crew stops it and it hovers', () => {
    const c = boat({ depth: 30, neutral: true, speed: 5.5 * KN, ground: wall(300, 1) });
    c.submit({ kind: 'setSpeed', knots: 5.5 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 120 }, 'touch');
    let grounded = false;
    run(c, 240, () => (grounded ||= c.sim.groundContacts > 0));
    expect(said(c, /land förut! Besättningen slår full back/)).toBe(true);
    expect(said(c, /blåser huvudballasten/)).toBe(false);
    expect(c.blowCommitted).toBe(false);
    expect(grounded).toBe(false);
    expect(Math.abs(c.sim.kinematics().u)).toBeLessThan(1 * KN);
  });

  // A leaking boat is blown, and the crew goes on braking for the land during the rise: with the shaft stopped
  // for the blow it came up making 7 knots, 60 m nearer the shore.
  it('a leaking boat making way towards land is blown, and still braked for the land', () => {
    const c = boat({ depth: 100, neutral: true, speed: 4 * KN, ground: wall(500, 1), leaks: { fore: 2e-3 } });
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 100 }, 'touch');
    let grounded = false;
    let deepest = 0;
    run(c, 420, () => {
      grounded ||= c.sim.groundContacts > 0;
      deepest = Math.max(deepest, c.sim.y[2]!);
    });
    expect(said(c, /med land förut kan maskinen inte bära den: besättningen blåser huvudballasten/)).toBe(true);
    expect(grounded).toBe(false);
    expect(deepest).toBeLessThan(140);
    expect(c.sim.y[2]!).toBeLessThan(3);
    // The land (the 8 m line) is at 792 m north.
    expect(c.sim.y[0]!).toBeLessThan(720);
  });
});

describe('an emergency blow with the bow far down', () => {
  // The player's rudder hard over at 19 knots at 240 m: the boat sinks in the turn, the safety net blows, and
  // the turn takes the bow 30° down. The shaft ran 200 rpm into the depth for a minute, until the rise passed 1 m/s.
  it('the crew takes the way off once the air carries the boat, not while it is still heavy', () => {
    const c = boat({ depth: 240, neutral: true, speed: 19 * KN });
    c.submit({ kind: 'setSpeed', knots: 19 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 240 }, 'touch');
    c.submit({ kind: 'setHeading', heading: 0 }, 'touch');
    run(c, 30);
    c.submit({ kind: 'rudder', angle: -25 }, 'touch');
    let driven = 0; // [s] with the bow more than 20° down and the shaft still turning ahead
    let stoppedHeavy = false;
    let deepest = 0;
    let s = 0;
    while (c.sim.y[2]! > 20 && s++ < 400) {
      run(c, 1);
      const t = c.sim.telemetry();
      deepest = Math.max(deepest, t.depth);
      if (c.blowCommitted && t.pitch < -20 * DEG && t.rps > 1) driven++;
      stoppedHeavy ||= c.conn.blowStopped && t.netBuoyancy < 0;
    }
    expect(said(c, /Assistent: nödblåsning!/)).toBe(true);
    expect(driven).toBeLessThan(15);
    expect(stoppedHeavy).toBe(false);
    expect(deepest).toBeLessThan(280);
    expect(c.sim.y[2]!).toBeLessThan(21);
  });
});

describe('after a grounding the engine stays stopped', () => {
  // Ordered Stopp at periscope depth in a rough sea: the crew keeps 4 knots (`Conn.seawayHeld`), and the stop after
  // a grounding did not cover that speed: it drove on over the ground at 4 and then 8 knots, hole after hole.
  it('the 4 knots kept in a seaway over an ordered Stopp end', () => {
    const c = boat({ sea: 'rough', depth: 13, speed: 4 * KN, neutral: true, ground: (n: number) => (n < 150 ? 200 : Math.max(10, 200 - (n - 150) * 2)) });
    c.submit({ kind: 'crew', system: 'safetyNet', crew: false }, 'touch');
    c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    run(c, 60);
    expect(c.conn.seawayHeld).toBe(true);
    expect(c.conn.runSpeed()).toBe(4);
    let s = 0;
    while (!said(c, /Grundstötning!/) && s++ < 120) run(c, 1);
    expect(said(c, /Stopp i maskin efter grundstötningen\./)).toBe(true);
    const north = c.sim.y[0]!;
    let held = 0;
    run(c, 60, () => (held = Math.max(held, Math.abs(c.conn.runSpeed()))));
    expect(held).toBe(0);
    expect(c.depthBoost).toBe(false);
    expect(c.sim.y[0]! - north).toBeLessThan(15);
  });

  // The boat touches while the crew works it off the ground it drifts onto: the stop for the grounding ended the
  // escape, and with the watch spent the boat lay stopped and drifted ashore.
  it('a grounding during the drift watch\'s escape does not end the watch: the crew tries again', () => {
    let rock = false;
    const c = boat({
      current: { speed: 0.4, toward: 0, decay: 5000 },
      ground: (n: number) => (rock ? 3 : n < 120 ? 60 : Math.max(2, 60 - (n - 120) * 0.6)),
    });
    let s = 0;
    while (c.setpoints.speed !== -2 && s++ < 400) run(c, 1);
    expect(said(c, /driver mot grundet .* Besättningen går back 2 knop\./)).toBe(true);
    run(c, 4);
    rock = true;
    s = 0;
    while (!said(c, /Grundstötning!/) && s++ < 20) run(c, 0.1);
    rock = false;
    run(c, 1);
    expect(said(c, /Stopp i maskin efter grundstötningen\./)).toBe(true);
    expect(c.setpoints.speed).toBe(0);
    const touches = c.sim.groundContacts;
    let again = false;
    run(c, 300, () => (again ||= c.setpoints.speed === -2));
    expect(again).toBe(true);
    expect(c.log.filter((e) => /Grundstötning!/.test(e.text))).toHaveLength(1);
    expect(c.sim.groundContacts).toBe(touches);
    expect(c.sim.y[0]!).toBeLessThan(140);
  });
});
