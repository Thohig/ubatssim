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
    // The 8 m line 67 m ahead: inside the 87 m from rest.
    const c = boat({ ground: shore(-20) });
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

  // Refused within the whole 113 m from rest, a boat lying across a sound 200 m wide could go neither ahead nor
  // astern, and without the expert mode the player could not move it at all.
  it('across a sound 200 m wide the boat is not caught: the crew creeps both ways and stops short of the land', () => {
    const c = boat({ ground: (n: number) => (Math.abs(n) < 100 ? 40 : 2) });
    let grounded = false;
    const go = (seconds: number) => run(c, seconds, () => (grounded ||= c.sim.groundContacts > 0));
    go(3);
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    go(10);
    // Land 100 m off the middle: between the two distances the crew goes ahead at 2 knots.
    expect(c.setpoints.speed).toBe(4);
    expect(c.crewSpeed()).toEqual({ knots: 2, reason: 'land förut' });
    let s = 0;
    while (c.setpoints.speed !== 0 && s++ < 120) go(1);
    expect(said(c, /Varning: land rätt förut! Besättningen stoppar\./)).toBe(true);
    go(40);
    const ahead = c.sim.y[0]!;
    expect(ahead).toBeGreaterThan(10);
    // The bow (35 m ahead of the middle) well short of the land at 100 m.
    expect(ahead).toBeLessThan(50);
    c.submit({ kind: 'setSpeed', knots: -3 }, 'touch');
    go(60);
    expect(c.sim.y[0]!).toBeLessThan(ahead - 15);
    go(120);
    expect(c.sim.y[0]!).toBeGreaterThan(-50);
    expect(grounded).toBe(false);
  });

  // Set onto a rock by the current in a pocket, the boat was refused both ahead and astern, and lay there for good.
  it('land close both ways: refused while there is no room, but not a boat that is aground', () => {
    let rock = false;
    const c = boat({ ground: (n: number) => (rock ? 3 : Math.abs(n) < 55 ? 40 : 2) });
    run(c, 3);
    // 20 m of water off the bow and off the stern: no room to go either way.
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    run(c, 2);
    expect(c.setpoints.speed).toBe(0);
    c.submit({ kind: 'setSpeed', knots: -3 }, 'touch');
    run(c, 2);
    expect(c.setpoints.speed).toBe(0);
    expect(c.log.filter((e) => /besättningen (går inte fram|backar inte)/.test(e.text))).toHaveLength(2);
    rock = true;
    let s = 0;
    while (c.sim.groundContacts === 0 && s++ < 50) run(c, 0.1);
    rock = false;
    expect(c.sim.groundContacts).toBeGreaterThan(0);
    run(c, 1);
    // Aground: the crew goes the way it is ordered, creeping.
    c.submit({ kind: 'setSpeed', knots: -3 }, 'touch');
    run(c, 3);
    expect(c.setpoints.speed).toBe(-3);
    expect(c.conn.runSpeed()).toBe(-2);
    expect(c.crewSpeed()).toEqual({ knots: -2, reason: 'land akterut' });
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
    // The current runs across the course here: the crew stops where it would not be set onto the land (`setsOnto`).
    expect(said(c, /(land rätt förut|strömmen sätter mot grund förut)! Besättningen stoppar/)).toBe(true);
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
