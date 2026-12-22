import { describe, expect, it } from 'vitest';
import { Controller } from '../src/control/controller';
import { Simulation, type InitialConditions } from '../src/sim/simulation';

const KN = 1852 / 3600;
const boat = (init: InitialConditions): Controller => {
  const c = new Controller(new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, ...init }));
  c.crewTakesAll();
  return c;
};
const run = (c: Controller, seconds: number) => {
  for (let i = 0; i < seconds * 100; i++) c.step();
};
const said = (c: Controller, start: string) => c.log.some((e) => e.text.startsWith(start));

describe('handing the depth to the crew on the surface', () => {
  it('says nothing about blown ballast for a boat that lies surfaced', () => {
    const c = boat({});
    expect(c.sim.y[2]!).toBeLessThan(3);
    run(c, 1);
    c.submit({ kind: 'setHeading', heading: 90 }, 'keyboard');
    run(c, 1);
    expect(c.log.map((e) => e.text)).toEqual(['Kurs 090, ja']);
    // …and not when the depth is handed back there either.
    c.submit({ kind: 'planes', angle: 0 }, 'keyboard');
    c.submit({ kind: 'crew', system: 'depth', crew: true }, 'keyboard');
    run(c, 1);
    expect(said(c, 'Huvudballasten är blåst')).toBe(false);
    expect(c.setpoints.depth).toBeLessThan(5);
  });

  it('still takes a boat rising on blown ballast to the surface', () => {
    const c = boat({ depth: 60, neutral: true, speed: 6 * KN });
    c.submit({ kind: 'mainBallast', group: 'all', action: 'blow' }, 'keyboard');
    c.submit({ kind: 'planes', angle: 0 }, 'keyboard');
    run(c, 5);
    c.submit({ kind: 'crew', system: 'depth', crew: true }, 'keyboard');
    run(c, 1);
    expect(c.setpoints.depth).toBe(0);
    expect(said(c, 'Huvudballasten är blåst: besättningen tar ubåten till ytan.')).toBe(true);
  });
});

describe('Håll kurs och djup during the crew\'s blow for the surface', () => {
  it('stops the blow and vents, as a depth order under water does', () => {
    const c = boat({ depth: 20, neutral: true, speed: 6 * KN });
    c.submit({ kind: 'setSpeed', knots: 6 }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: 0 }, 'keyboard');
    let s = 0;
    while (!(c.sim.tanks.some((t) => t.blowOpen) && c.sim.y[2]! < 12) && s++ < 90) run(c, 1);
    expect(c.sim.tanks.some((t) => t.blowOpen)).toBe(true);
    c.submit({ kind: 'holdCourse' }, 'keyboard');
    run(c, 1);
    expect(c.setpoints.depth).toBeGreaterThanOrEqual(5);
    expect(c.sim.tanks.some((t) => t.blowOpen)).toBe(false);
    expect(c.sim.tanks.some((t) => t.ventOpen)).toBe(true);
    expect(said(c, 'Blåsningen stoppas. Huvudballasten ventileras och fylls igen.')).toBe(true);
  });

  it('on the surface it changes nothing with the ballast', () => {
    const c = boat({});
    c.submit({ kind: 'holdCourse' }, 'keyboard');
    run(c, 2);
    expect(c.sim.tanks.some((t) => t.blowOpen || t.ventOpen)).toBe(false);
    expect(c.surfaceHold).toBe(true);
  });
});

describe('backing on the surface around 3 knots (`CONN.asternBand`)', () => {
  it('the crew backs at the nearest speed the rudder holds, and only while it steers on the surface', () => {
    for (const [knots, runs] of [[-2.6, -2.4], [-2.9, -2.4], [-3, -3.5], [-3.4, -3.5]] as const) {
      const c = boat({});
      c.submit({ kind: 'setSpeed', knots }, 'keyboard');
      run(c, 1);
      expect(c.conn.crewSpeed()).toEqual({ knots: runs, reason: 'för rodret' });
      expect(c.conn.runSpeed()).toBe(runs);
      expect(c.setpoints.speed).toBe(knots);
      expect(c.log.filter((e) => e.text.includes('håller rodret inte kursen'))).toHaveLength(1);
    }
    // The speeds on either side are run as ordered.
    for (const knots of [-2, -2.4, -3.5, -4, 3]) {
      const c = boat({});
      c.submit({ kind: 'setSpeed', knots }, 'keyboard');
      run(c, 1);
      expect(c.conn.crewSpeed()).toBeNull();
      expect(said(c, 'I ')).toBe(false);
    }
    // The player at the rudder: the speed is the ordered one.
    const hand = boat({});
    hand.submit({ kind: 'setSpeed', knots: -3 }, 'keyboard');
    hand.submit({ kind: 'rudder', angle: 5 }, 'keyboard');
    run(hand, 1);
    expect(hand.conn.crewSpeed()).toBeNull();
    // Submerged the sail is wet and the rudder holds: 3 knots astern is 3 knots.
    const deep = boat({ depth: 60, neutral: true });
    deep.submit({ kind: 'setSpeed', knots: -3 }, 'keyboard');
    run(deep, 1);
    expect(deep.conn.crewSpeed()).toBeNull();
  });

  it('not in a sea: there the ordered speed is run, and the slow turn astern keeps its 3 knots', () => {
    // Raised to 3.5 knots an ordered 3 got past the 3 knots of the turn astern in a sea (asternBand.long.test.ts).
    for (const knots of [-2.7, -3, -3.4]) {
      const c = boat({ sea: 'moderate' });
      c.submit({ kind: 'setSpeed', knots }, 'keyboard');
      run(c, 1);
      expect(c.conn.crewSpeed()).toBeNull();
      expect(c.conn.runSpeed()).toBe(knots);
      expect(c.log.some((e) => e.text.includes('håller rodret inte kursen'))).toBe(false);
    }
  });
});
