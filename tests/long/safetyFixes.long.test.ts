import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { GameSession, freePlaySpec } from '../../src/game/session';
import type { AreaId } from '../../src/sim/config/areas';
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
/** A game as it is played (the area's terrain, current and traffic), from a start moved to `at`, with the orders given after 3 s. */
function play(area: AreaId, start: string, at: [number, number] | null, heading: number, knots: number, depth: number, seconds: number) {
  const spec = freePlaySpec(area, start, 'day', 'calm', '')!;
  if (at) spec.initial = { ...spec.initial, north: at[0], east: at[1] };
  const s = new GameSession(spec);
  const c = s.ctrl;
  for (let i = 0; i < 300; i++) s.step();
  c.submit({ kind: 'setHeading', heading }, 'touch');
  c.submit({ kind: 'setSpeed', knots }, 'touch');
  c.submit({ kind: 'setDepth', depth }, 'touch');
  let grounded = false;
  for (let i = 0; i < seconds * 100; i++) {
    s.step();
    grounded ||= c.sim.groundContacts > 0;
  }
  return { c, grounded };
}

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

describe('land dead ahead at the shoal speed or slower', () => {
  // A shore across the course: the water is 60 m deep up to `from` m north and shoals to 2 m over the next 100 m.
  const shore = (from: number) => (n: number) => (n < from ? 60 : Math.max(2, 60 - (n - from) * 0.6));

  // On the surface at 5 knots or less the crew only warned ("grunt förut") and ran aground at 4 knots, where
  // from 8 knots it stopped: Sakta fram was the dangerous bell.
  it('Sakta fram on the surface: the crew stops short of the shore', () => {
    const c = boat({ speed: 4 * KN, ground: shore(250) });
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    let grounded = false;
    run(c, 200, () => (grounded ||= c.sim.groundContacts > 0));
    expect(said(c, /Varning: land rätt förut! Besättningen stoppar\./)).toBe(true);
    // Stopped (or backing off the shore it glides towards, `watchDrift`), with the bow short of the 8 m line at 337 m.
    expect(c.setpoints.speed).toBeLessThanOrEqual(0);
    expect(c.sim.y[0]!).toBeLessThan(300);
    expect(grounded).toBe(false);
  });

  // After the crew's stop for land the same speed ordered again on the same course ran the boat aground: only
  // land met above 1 m/s counted.
  it('from rest with land close ahead a speed ahead is refused; astern is free', () => {
    const c = boat({ ground: shore(20) });
    run(c, 3);
    const north = c.sim.y[0]!;
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    c.step();
    expect(c.setpoints.speed).toBe(4);
    expect(c.conn.runSpeed()).toBe(0);
    expect(c.crewSpeed()).toEqual({ knots: 0, reason: 'land förut' });
    run(c, 30);
    expect(c.log.filter((e) => /Land rätt förut inom stoppsträckan: besättningen går inte fram\. Backa undan\./.test(e.text))).toHaveLength(1);
    expect(c.setpoints.speed).toBe(0);
    expect(Math.abs(c.sim.y[0]! - north)).toBeLessThan(3);
    c.submit({ kind: 'setSpeed', knots: -3 }, 'touch');
    run(c, 60);
    expect(c.setpoints.speed).toBe(-3);
    expect(c.sim.y[0]!).toBeLessThan(north - 20);
    expect(c.sim.groundContacts).toBe(0);
  });

  it('backing on the surface with land astern: the crew stops', () => {
    const c = boat({ ground: (n: number) => shore(200)(-n) });
    c.submit({ kind: 'setSpeed', knots: -3 }, 'touch');
    let grounded = false;
    run(c, 300, () => (grounded ||= c.sim.groundContacts > 0));
    expect(said(c, /Varning: land rätt akterut! Besättningen stoppar\./)).toBe(true);
    expect(c.setpoints.speed).toBe(0);
    expect(grounded).toBe(false);
  });

  // Land to the sides is not land ahead.
  it('a sound 50 m wide is still piloted at 4 knots', () => {
    const c = boat({ speed: 4 * KN, ground: (_n: number, e: number) => (Math.abs(e) < 25 ? 40 : 2) });
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    run(c, 200);
    expect(said(c, /land rätt förut/i)).toBe(false);
    expect(c.setpoints.speed).toBe(4);
    expect(c.crewSpeed()).toBeNull();
    expect(c.sim.kinematics().u).toBeGreaterThan(3.5 * KN);
    expect(c.sim.groundContacts).toBe(0);
  });

  it('the player on the shaft is warned, once', () => {
    const c = boat({ speed: 4 * KN, ground: shore(250) });
    c.submit({ kind: 'setRpm', rpm: 60 }, 'touch');
    run(c, 125);
    expect(c.log.filter((e) => /Varning: land rätt förut! Stoppa eller backa\./.test(e.text))).toHaveLength(1);
    expect(c.ap.speed).toBe(false);
  });

  // The cases from the playtest, on the west coast's own ground and current.
  it('west coast, Sakta fram on the surface straight at the land: no grounding', () => {
    const { c, grounded } = play('westCoast', 'surface', [-210, 2300], 90, 4, 0, 300);
    expect(said(c, /land rätt förut! Besättningen stoppar/)).toBe(true);
    expect(grounded).toBe(false);
  });

  // A dive ordered with the course: the warning for the new course used up the shoal warning, the boat was slow
  // and not yet under, and it ran aground at 3,8 knots at 103 s without a stop.
  it('the archipelago, Kurs 090 at 4 knots with a dive to 13 m from the surface: stopped, no grounding', () => {
    const { c, grounded } = play('westCoast', 'archipelago', null, 90, 4, 13, 200);
    expect(said(c, /land (rätt )?förut! Besättningen (stoppar|slår full back)/)).toBe(true);
    expect(grounded).toBe(false);
  });

  // After the stop at periscope depth the boat lay with the surface as its target and the main ballast full,
  // was worked off the ground it drifted onto, and the 4 knots for the planes then drove it ashore.
  it('stopped for land at periscope depth: the boat comes up and stays off the ground', () => {
    const { c, grounded } = play('westCoast', 'periscope', [-210, 2300], 90, 4, 13, 450);
    expect(said(c, /land (rätt )?förut/)).toBe(true);
    expect(said(c, /Djuprodren orkar inte/)).toBe(false);
    expect(grounded).toBe(false);
    expect(c.surfaceHold).toBe(true);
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
