/** Backing on the surface around 3 knots (see asternBand.long.test.ts): the speed the crew runs. */
import { describe, expect, it } from 'vitest';
import { DEG, KN, boat, off, run } from './asternBoat';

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
