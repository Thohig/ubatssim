import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { GameSession, freePlaySpec } from '../../src/game/session';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';

const KN = 1852 / 3600;
const said = (c: Controller, re: RegExp) => c.log.some((e) => re.test(e.text));

/** The west coast's archipelago start as it is played (terrain, current 0,25 m/s north, traffic), a course and a speed ordered after 3 s. */
function archipelago(heading: number, knots: number, seconds: number) {
  const s = new GameSession(freePlaySpec('westCoast', 'archipelago', 'day', 'calm', '')!);
  const c = s.ctrl;
  for (let i = 0; i < 300; i++) s.step();
  c.submit({ kind: 'setHeading', heading }, 'touch');
  c.submit({ kind: 'setSpeed', knots }, 'touch');
  let groundedAt = -1;
  for (let i = 0; i < seconds * 100; i++) {
    s.step();
    if (groundedAt < 0 && c.sim.groundContacts > 0) groundedAt = c.sim.t;
  }
  return { c, groundedAt };
}

describe('the current sets a stopped boat: the crew does not stop up-current of a rock', () => {
  // Course 270 ordered in the sound, 4 knots on the surface: the crew stopped for land (112 s) with a skerry 16 m
  // off the starboard side, down the current, and its 2 knots astern came on too slowly: aground at 1 knot (175 s).
  it('west coast archipelago, course 270 at 4 knots: stops in open water and stays off the ground', () => {
    const { c, groundedAt } = archipelago(270, 4, 300);
    expect(said(c, /Besättningen stoppar\./)).toBe(true);
    expect(groundedAt).toBe(-1);
    // Stopped, or working its way off: not driving on.
    expect(c.setpoints.speed).toBeLessThanOrEqual(0);
  });

  // The same from 6 knots (slowed to 4 for the land on the new course): the turn is wider. This one came clear
  // before too; with the stop looked for along the heading's bent track only, it ended in the pocket beside the skerry.
  it('…and from 6 knots', () => {
    const { groundedAt } = archipelago(270, 6, 300);
    expect(groundedAt).toBe(-1);
  });

  // From 8 knots the crew stops with full astern in the middle of the sound. The drift watch then went ahead for a
  // minute, towards the skerry (by 4 m more clear water along the centre line than astern), stopped up-current of
  // it and backed too late: aground at 0,7 knots (199 s). The track over the ground of each way is looked along now.
  // (Since Stopp leaves the boat lying where it stopped, without the sternway it had, the drift watch has nothing to
  // do here for the first 12 minutes, and then backs out, 743 s: the test asks that it never goes ahead.)
  it('…and from 8 knots the boat lies stopped in the sound: the drift watch does not go ahead towards the skerry', () => {
    const { c, groundedAt } = archipelago(270, 8, 300);
    expect(said(c, /land förut! Besättningen slår full back/)).toBe(true);
    expect(said(c, /Besättningen går fram 2 knop\./)).toBe(false);
    expect(groundedAt).toBe(-1);
    expect(c.setpoints.speed).toBeLessThanOrEqual(0);
  });
});

describe('a pocket up-current of a rock', () => {
  // A current of 0,4 m/s across the course: the boat makes good a track 11° east of its heading (e = 0,194·n).
  // A shore lies across the course at 420 m, and before it a rock 100 m long whose near side is 20 m down the
  // current from that track: never ahead of the bow, and passed clear by a boat that goes on.
  const ground = (n: number, e: number) => (n > 420 ? 2 : n > 300 && n < 400 && e - 0.194 * n > 20 && e - 0.194 * n < 60 ? 2 : 60);
  const boat = (init: InitialConditions): Controller => {
    const c = new Controller(new Simulation({ area: 'atlantic', speed: 4 * KN, ground, ...init }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    return c;
  };
  const run = (c: Controller, seconds: number) => {
    let grounded = false;
    for (let i = 0; i < seconds * 100; i++) {
      c.step();
      grounded ||= c.sim.groundContacts > 0;
    }
    return grounded;
  };

  // The crew stopped for the shore (151 s) and lay 17 m up-current of the rock with ground ahead and the rock
  // beside the way astern: "grunt både för och akter", and aground 60 s later.
  it('the crew stops before the pocket, where the current carries the boat clear, and backs away', () => {
    const c = boat({ current: { speed: 0.4, toward: Math.PI / 2, decay: 5000 } });
    const grounded = run(c, 300);
    // (Said as the current's set while the crew reckoned with the old, longer stop, 53 m from 4 knots: it stopped
    // at 218 m and lay at 271 m. With the stop as it is now, 29 m, the crew stops at 241 m, where the rock is
    // also land on its track within the margin it stops for, lies at 270 m as before and backs away.)
    expect(said(c, /(strömmen sätter mot grund|land rätt) förut! Besättningen stoppar\./)).toBe(true);
    expect(said(c, /grunt både för och akter/)).toBe(false);
    expect(grounded).toBe(false);
    // The bow (30 m ahead of the middle) never came in beside the rock, which begins at 300 m.
    expect(c.sim.y[0]!).toBeLessThan(275);
  });

  it('without a current the crew goes on to the shore and stops for that, as before', () => {
    const c = boat({ current: { speed: 0, toward: 0, decay: 50 } });
    const grounded = run(c, 300);
    expect(said(c, /strömmen sätter/)).toBe(false);
    expect(said(c, /land rätt förut! Besättningen stoppar\./)).toBe(true);
    expect(grounded).toBe(false);
    expect(c.sim.y[0]!).toBeGreaterThan(300);
  });
});
