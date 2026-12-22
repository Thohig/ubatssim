/**
 * Backing on the surface in a calm, the two things the turn ahead (`CONN.asternKick`, asternTurn.long.test.ts) left:
 * land that ends it (the crew tries again when it has backed clear, `CONN.asternKickRoom`), and the speeds around
 * 3 knots where the rudder does not hold the course (the crew backs at the nearest speed where it does,
 * `CONN.asternBand`).
 */
import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const boat = (init: InitialConditions = {}): Controller => {
  const c = new Controller(new Simulation({ area: 'atlantic', sea: 'calm', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, ...init }));
  c.crewTakesAll();
  return c;
};
const off = (c: Controller, to: number) => Math.abs(((c.sim.kinematics().heading / DEG - to + 540) % 360) - 180);
const run = (c: Controller, seconds: number, each?: () => void) => {
  for (let i = 1; i <= seconds * 100; i++) {
    c.step();
    if (each && i % 100 === 0) each();
  }
};
const kicks = (c: Controller) => c.log.filter((e) => e.text.startsWith('Akterut i ytläge vänder rodret inte ubåten')).length;

describe('land ahead of the bow ends the turn ahead made while backing on the surface', () => {
  it('land ahead of the bow ends the turn ahead: the crew backs again, says so once, and turns when it has backed clear', () => {
    // Backing south from a shore 150 m north of the boat.
    const c = boat({ ground: (n: number) => (n > 150 ? 1 : 300) });
    c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: -2 }, 'keyboard');
    run(c, 60);
    c.submit({ kind: 'setHeading', heading: 90 }, 'keyboard');
    let north = -Infinity;
    let ahead = 0;
    let was = false;
    const each = () => {
      north = Math.max(north, c.sim.y[0]!);
      const now = c.conn.crewSpeed()?.reason === 'fram för giren';
      if (now && !was) ahead++;
      was = now;
    };
    run(c, 400, each);
    expect(north).toBeLessThan(130);
    expect(c.log.filter((e) => e.text.startsWith('Land förut: besättningen backar igen'))).toHaveLength(1);
    expect(kicks(c)).toBe(1);
    expect(c.log.some((e) => e.text.startsWith('Grundstötning'))).toBe(false);
    expect(c.sim.kinematics().u).toBeLessThan(-0.5);
    // No new turn while the land is still close: it backs clear first (it used to back on for good with the
    // rudder hard over, coming round at 0.03°/s: 19° off after 400 s, and no new turn until the course was changed).
    expect(ahead).toBe(1);
    run(c, 300, each);
    // 250 m from where it gave up it went ahead once more, made the turn, and backs on the course.
    expect(ahead).toBe(2);
    expect(off(c, 90)).toBeLessThan(4);
    expect(c.conn.crewSpeed()).toBeNull();
    expect(c.sim.kinematics().u).toBeLessThan(-0.5);
    expect(north).toBeLessThan(130);
    expect(c.log.filter((e) => e.text.startsWith('Land förut: besättningen backar igen'))).toHaveLength(1);
    expect(c.log.some((e) => e.text.startsWith('Grundstötning'))).toBe(false);
  });

  it('land ends the second turn ahead too: the crew backs clear again, and comes to the course', () => {
    // The shore 150 m north as above, and a second one across the bow 175 m east of where the second turn ahead
    // starts: just outside the look for land then, and inside it as soon as the boat has way on.
    let east = Infinity;
    const c = boat({ ground: (n: number, e: number) => (n > 150 || e > east ? 1 : 300) });
    c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: -2 }, 'keyboard');
    run(c, 60);
    c.submit({ kind: 'setHeading', heading: 120 }, 'keyboard');
    const started: [number, number][] = [];
    const gaveUp: [number, number][] = [];
    let was = false;
    let said = 0;
    run(c, 1400, () => {
      const now = c.conn.crewSpeed()?.reason === 'fram för giren';
      if (now && !was) {
        started.push([c.sim.y[0]!, c.sim.y[1]!]);
        if (started.length === 2) east = c.sim.y[1]! + 175;
      }
      was = now;
      const n = c.log.filter((e) => e.text.startsWith('Land förut: besättningen backar igen')).length;
      if (n > said) gaveUp.push([c.sim.y[0]!, c.sim.y[1]!]);
      said = n;
    });
    const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    expect(gaveUp).toHaveLength(2);
    // The second try 250 m from where it first gave up; a third only with twice the room (here the rudder has
    // brought the boat the last degrees to the course before that).
    expect(dist(started[1]!, gaveUp[0]!)).toBeGreaterThan(245);
    expect(dist(started[1]!, gaveUp[0]!)).toBeLessThan(300);
    expect(started.length).toBeLessThanOrEqual(3);
    if (started.length === 3) expect(dist(started[2]!, gaveUp[1]!)).toBeGreaterThan(495);
    // On the course (backing on 120 it then comes to the northern shore, where the safety net stops it).
    expect(off(c, 120)).toBeLessThan(4);
    expect(c.log.some((e) => e.text.startsWith('Grundstötning'))).toBe(false);
  });
});

describe('backing on the surface around 3 knots, where the rudder does not hold the course', () => {
  for (const [knots, runs] of [[-2.9, -2.4], [-3.2, -3.5]] as const) {
    it(`ordered ${-knots} knots astern the crew backs at ${-runs}, and stays on its course for 10 minutes without going ahead`, () => {
      // At the ordered speed the boat left a straight course in a dead calm: 5° off within 5–8 minutes, then
      // the rudder from side to side, and a turn ahead to straighten up about every 15 minutes.
      const c = boat();
      c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
      c.submit({ kind: 'setSpeed', knots }, 'keyboard');
      let most = 0;
      let ahead = 0;
      run(c, 600, () => {
        most = Math.max(most, off(c, 0));
        if (c.conn.crewSpeed()?.reason === 'fram för giren') ahead++;
      });
      expect(most).toBeLessThan(2);
      expect(ahead).toBe(0);
      expect(c.conn.crewSpeed()).toEqual({ knots: runs, reason: 'för rodret' });
      expect(c.sim.kinematics().u / KN).toBeCloseTo(runs, 1);
      // The order stands, and the crew has said it once.
      expect(c.setpoints.speed).toBe(knots);
      expect(c.log.filter((e) => e.text.includes('håller rodret inte kursen'))).toHaveLength(1);
    });
  }

  it('in a moderate sea an ordered 3 knots astern is run as ordered: the boat stays near its course, and the rudder is not given up', () => {
    // Waves towards 070, backing on 070. Sent to 3.5 knots (the band, measured in a calm only) the boat was past the
    // 3 knots of the turn astern in a sea: 28° off, and "Rodret räcker inte när ubåten backar i sjön" three times.
    const c = boat({ sea: 'moderate', heading: 70 * DEG, speed: -3 * KN });
    c.submit({ kind: 'setHeading', heading: 70 }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: -3 }, 'keyboard');
    let most = 0;
    let fastest = 0;
    let other = 0;
    run(c, 600, () => {
      most = Math.max(most, off(c, 70));
      fastest = Math.max(fastest, c.conn.runSpeed() === undefined ? 0 : -c.conn.runSpeed());
      if (c.conn.crewSpeed() !== null) other++;
    });
    expect(most).toBeLessThan(16);
    expect(fastest).toBe(3);
    expect(other).toBe(0);
    expect(c.log.some((e) => e.text.includes('håller rodret inte kursen'))).toBe(false);
    expect(c.log.some((e) => e.text.startsWith('Rodret räcker inte när ubåten backar i sjön'))).toBe(false);
  });
});
