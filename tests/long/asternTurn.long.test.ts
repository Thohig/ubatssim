/**
 * Backing on the surface in a calm: an ordered course change is made and held. Stern first the rudder sits where
 * the boat pivots and gives a slide, not a turn, so the crew goes ahead for the turn and backs again
 * (`CONN.asternKick`), and holds the course with the slide and a gentle hand on the heading (`asternSurface`).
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

describe('an ordered course change while backing on the surface in a calm', () => {
  for (const [knots, turn] of [[-2, 30], [-2, 90], [-4, 30], [-4, 90]] as const) {
    it(`${turn}° at ${-knots} knots astern: backing on the course within 6 minutes, and still there 5 minutes later`, () => {
      const c = boat();
      c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
      c.submit({ kind: 'setSpeed', knots }, 'keyboard');
      run(c, 60);
      c.submit({ kind: 'setHeading', heading: turn }, 'keyboard');
      run(c, 360);
      // Backing again, at the ordered speed, on the new course.
      expect(c.conn.crewSpeed()).toBeNull();
      expect(c.sim.kinematics().u / KN).toBeLessThan(0.8 * knots);
      let most = 0;
      run(c, 300, () => (most = Math.max(most, off(c, turn))));
      expect(most).toBeLessThan(4);
      expect(off(c, turn)).toBeLessThan(3);
      expect(c.sim.kinematics().u / KN).toBeCloseTo(knots, 0);
      // One turn ahead, said once; the rudder is not left hard over.
      expect(kicks(c)).toBe(1);
      expect(Math.abs(c.sim.commands.rudder)).toBeLessThan(10 * DEG);
    });
  }

  it('a boat a few degrees off its course comes back to it at the bells astern, without going ahead', () => {
    for (const knots of [-2, -4, -7]) {
      const c = boat({ heading: 2 * DEG });
      c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
      c.submit({ kind: 'setSpeed', knots }, 'keyboard');
      let most = 0;
      run(c, 400, () => (most = Math.max(most, off(c, 0))));
      expect(most).toBeLessThan(5);
      expect(off(c, 0)).toBeLessThan(3);
      expect(kicks(c)).toBe(0);
      expect(c.conn.crewSpeed()).toBeNull();
    }
  });

  it('in a sea the crew does not go ahead for the turn: it would never lie still enough on the course to back again', () => {
    // It went ahead for good, 100° off the course: 3 knots ahead does not bring the boat round across a moderate sea.
    const c = boat({ sea: 'moderate' });
    c.submit({ kind: 'setHeading', heading: 70 }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: -2 }, 'keyboard');
    let ahead = 0;
    run(c, 120, () => {
      if (c.conn.crewSpeed()?.reason === 'fram för giren') ahead++;
    });
    expect(ahead).toBe(0);
    expect(kicks(c)).toBe(0);
    expect(c.sim.kinematics().u).toBeLessThan(-0.5);
  });

  it('land ahead of the bow ends the turn ahead: the crew backs again, says so once and does not try again', () => {
    // Backing south from a shore 150 m north of the boat.
    const c = boat({ ground: (n: number) => (n > 150 ? 1 : 300) });
    c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: -2 }, 'keyboard');
    run(c, 60);
    c.submit({ kind: 'setHeading', heading: 90 }, 'keyboard');
    let north = -Infinity;
    run(c, 400, () => (north = Math.max(north, c.sim.y[0]!)));
    expect(north).toBeLessThan(130);
    expect(c.log.filter((e) => e.text.startsWith('Land förut: besättningen backar igen'))).toHaveLength(1);
    expect(kicks(c)).toBe(1);
    expect(c.log.some((e) => e.text.startsWith('Grundstötning'))).toBe(false);
    expect(c.sim.kinematics().u).toBeLessThan(-0.5);
  });
});
