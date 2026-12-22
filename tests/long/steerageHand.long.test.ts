/** Steerage way on the surface in a sea (see steerage.long.test.ts): the player's own speed, and a course that holds. */
import { describe, expect, it } from 'vitest';
import { KN, boat, off, run, said } from './steerageBoat';

describe('steerage way on the surface in a sea: the player with the speed, and the sea ahead', () => {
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
