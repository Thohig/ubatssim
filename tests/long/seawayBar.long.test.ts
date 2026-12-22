/**
 * The bar on the seaway's own speed (`Conn.watchSeawayLand`) together with the other things the crew does with
 * the speed: found when the fixes for the seaway towards land and for steerage way in a sea met.
 */
import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const BARRED = /Grunt förut: besättningen håller inte 4 knop i sjögången/;
const count = (c: Controller, re: RegExp) => c.log.filter((e) => re.test(e.text)).length;
const off = (c: Controller, to: number) => Math.abs(((c.sim.kinematics().heading / DEG - to + 540) % 360) - 180);
/** Periscope depth in a rough sea, course 000, towards a bank that shoals from 60 m at 300 m north to `top` m. */
const boat = (top: number, knots: number): Controller => {
  const ground = (n: number) => (n < 300 ? 60 : Math.max(top, 60 - (n - 300) * 0.6));
  const c = new Controller(
    new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, sea: 'rough', depth: 13, speed: 4 * KN, neutral: true, ground }),
  );
  c.crewTakesAll();
  c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
  c.submit({ kind: 'setSpeed', knots }, 'touch');
  return c;
};

describe('the bar on the seaway speed and the other speeds of the crew', () => {
  // The bar was set again in the step of the order, from the look along the old course: the new course was
  // acknowledged, the warning said again, and the boat lay where it was (200 s, heading 041 → 063 by drift) until
  // the same order was given a second time.
  it('one new course away from the bank is turned to at once', () => {
    const c = boat(12, 0);
    for (let i = 0; i < 430 * 100; i++) c.step();
    expect(count(c, BARRED)).toBe(1);
    expect(c.conn.seawayHeld).toBe(false);
    c.submit({ kind: 'setHeading', heading: 180 }, 'touch');
    for (let i = 0; i < 5 * 100; i++) c.step();
    expect(c.conn.seawayHeld).toBe(true);
    let grounded = false;
    for (let i = 0; i < 175 * 100; i++) {
      c.step();
      grounded ||= c.sim.groundContacts > 0;
    }
    expect(off(c, 180)).toBeLessThan(30);
    expect(grounded).toBe(false);
    expect(count(c, BARRED)).toBe(1);
  });

  // A 15 m bank, 2 knots ordered: too shallow to lie submerged over, not shallow enough for the stop for land. The
  // crew gave up its 4 knots (133 s), the waves lifted the slow boat to the surface, the rudder did not hold the
  // course there, and the steerage watch ran 6 knots on the barred course, over the bank (488 s, a minute).
  it('no 6 knots for steerage on a course the 4 knots were given up for', () => {
    const c = boat(15, 2);
    let boosted = false;
    for (let i = 0; i < 600 * 100; i++) {
      c.step();
      if (i % 100 === 0) boosted ||= c.conn.crewSpeed()?.reason === 'styrfart';
    }
    expect(count(c, BARRED)).toBe(1);
    expect(boosted).toBe(false);
    expect(count(c, /besättningen går 6 knop tills ubåten ligger på kursen/)).toBe(0);
    expect(c.setpoints.speed).toBe(2);
  });
});
