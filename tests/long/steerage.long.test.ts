/**
 * Steerage way on the surface in a sea (`CONN.steerTime`): the waves' yaw moment and the leeway they give do not
 * grow with the boat's speed, the rudder's moment does. Where the ordered speed leaves the rudder hard over and the
 * boat off its course, the crew runs 6 knots for the turn, and keeps them where the course cannot be held slower.
 */
import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';
import type { SeaStateId } from '../../src/sim/config/seaStates';

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const boat = (sea: SeaStateId, knots: number): Controller => {
  const c = new Controller(new Simulation({ area: 'atlantic', sea, current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, speed: knots * KN }));
  c.crewTakesAll();
  c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
  c.submit({ kind: 'setSpeed', knots }, 'keyboard');
  return c;
};
const off = (c: Controller, to: number) => Math.abs(((c.sim.kinematics().heading / DEG - to + 540) % 360) - 180);
const run = (c: Controller, seconds: number, each?: () => void) => {
  for (let i = 1; i <= seconds * 100; i++) {
    c.step();
    if (each && i % 100 === 0) each();
  }
};
const said = (c: Controller, part: string) => c.log.filter((e) => e.text.includes(part)).length;

describe('steerage way on the surface in a sea', () => {
  it('in a rough sea at 3 knots across the waves the crew runs 6 knots, and keeps them when the course is lost again', () => {
    // Waves towards 070, the course 000: at 3 knots the boat lay 27–36° off with the rudder hard over, for good.
    const c = boat('rough', 3);
    run(c, 300);
    expect(said(c, 'besättningen går 6 knop tills ubåten ligger på kursen')).toBe(1);
    run(c, 150);
    // Back at 3 knots the bow fell off once more: 6 knots now until the player changes something.
    expect(said(c, 'besättningen håller 6 knop tills kursen eller farten ändras')).toBe(1);
    expect(c.conn.crewSpeed()).toEqual({ knots: 6, reason: 'styrfart' });
    let mean = 0;
    run(c, 150, () => (mean += off(c, 0) / 150));
    expect(mean).toBeLessThan(10);
    expect(c.conn.crewSpeed()).toEqual({ knots: 6, reason: 'styrfart' });
    expect(c.setpoints.speed).toBe(3);
    expect(said(c, 'Rodret räcker inte i sjön')).toBe(2);
    // A new course is turned to at that speed (measured ~70 s for 70°; at 3 knots it never came round)…
    c.submit({ kind: 'setHeading', heading: 70 }, 'keyboard');
    let done = -1;
    run(c, 200, () => {
      if (done < 0 && off(c, 70) < 3) done = c.sim.t;
    });
    expect(done).toBeGreaterThan(0);
    // …and with the sea astern the ordered 3 knots hold it.
    run(c, 150);
    expect(c.conn.crewSpeed()).toBeNull();
    expect(off(c, 70)).toBeLessThan(8);
    expect(c.sim.kinematics().u / KN).toBeLessThan(5);
    expect(said(c, 'Rodret räcker inte i sjön')).toBe(2);
  });

  it('in a moderate sea at 2 knots the crew runs 6 knots for a turn of 70°, and 2 knots again on the course', () => {
    // At 2 knots the boat was still 60° off after five minutes.
    const c = boat('moderate', 2);
    c.submit({ kind: 'setHeading', heading: 70 }, 'keyboard');
    let done = -1;
    run(c, 240, () => {
      if (done < 0 && off(c, 70) < 3) done = c.sim.t;
    });
    expect(done).toBeGreaterThan(0);
    expect(said(c, 'besättningen går 6 knop tills ubåten ligger på kursen')).toBe(1);
    run(c, 160);
    expect(c.conn.crewSpeed()).toBeNull();
    expect(c.setpoints.speed).toBe(2);
    expect(c.sim.kinematics().u / KN).toBeLessThan(3.5);
    expect(off(c, 70)).toBeLessThan(6);
    expect(said(c, 'Rodret räcker inte i sjön')).toBe(1);
  });

  it('the player with the speed is told, and the speed is left alone', () => {
    const c = boat('rough', 3);
    c.submit({ kind: 'setRpm', rpm: 40 }, 'keyboard');
    let fastest = 0;
    run(c, 200, () => (fastest = Math.max(fastest, c.sim.commands.rps)));
    expect(said(c, 'Rodret räcker inte i sjön i den här farten: fören viker av. Öka farten till 6 knop för giren.')).toBe(1);
    expect(fastest).toBeCloseTo(40 / 60, 6);
    expect(c.conn.crewSpeed()).toBeNull();
  });

  it('the player with the speed is told whatever the last speed order was', () => {
    // Stopp, then revolutions by hand: the speed target is 0, the boat makes 3–4 knots. (It was told nothing:
    // the watch went by the stale target. 31° off in the mean, the rudder hard over 266 of 300 s.)
    const c = boat('rough', 3);
    c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
    c.submit({ kind: 'setRpm', rpm: 40 }, 'keyboard');
    run(c, 200);
    expect(c.setpoints.speed).toBe(0);
    expect(c.sim.kinematics().u / KN).toBeGreaterThan(2);
    expect(said(c, 'Rodret räcker inte i sjön i den här farten: fören viker av. Öka farten till 6 knop för giren.')).toBe(1);
    expect(c.sim.commands.rps).toBeCloseTo(40 / 60, 6);
    expect(c.conn.crewSpeed()).toBeNull();
  });

  it('with the sea ahead 3 knots hold the course in a rough sea, and the crew keeps them', () => {
    const c = boat('rough', 3);
    c.submit({ kind: 'setHeading', heading: 250 }, 'keyboard');
    // (Turning to 250 from 000 goes through the beam sea: the crew may run up for it. Then it holds at 3 knots.)
    run(c, 420);
    let most = 0;
    run(c, 120, () => (most = Math.max(most, off(c, 250))));
    expect(most).toBeLessThan(6);
    expect(c.conn.crewSpeed()).toBeNull();
  });
});
