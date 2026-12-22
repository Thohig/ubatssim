import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';

const KN = 1852 / 3600;
// A shore across the course: 60 m of water up to `from` m north, shoaling to 2 m over the next 100 m (the 8 m line 87 m in).
const shore = (from: number) => (n: number) => (n < from ? 60 : Math.max(2, 60 - (n - from) * 0.6));
/** Periscope depth in a moderate sea on the Atlantic without current, heading north for the shore, the crew on everything. */
const boat = (init: InitialConditions = {}): Controller => {
  const c = new Controller(
    new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, sea: 'moderate', depth: 13, speed: 4 * KN, neutral: true, ground: shore(200), ...init }),
  );
  c.crewTakesAll();
  c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
  return c;
};
const lines = (c: Controller, re: RegExp) => c.log.filter((e) => re.test(e.text));
// For land, or for water too shallow to go submerged in (the shoaling shore is that first, when the boat comes slowly).
const BARRED = /(Land|Grunt) förut: besättningen håller inte 4 knop i sjögången /;
const ESCAPE = /driver mot grundet .* Besättningen går (back|fram) 2 knop\./;

describe('the way the crew keeps in a seaway is not kept towards land', () => {
  // The crew's Stopp for the land was 4 knots in the seaway (`Conn.seawayHeld`): the boat drove on and grounded at
  // 3,8 knots 34 s later. Where the drift watch then backed it off, the 4 knots (and the 8 for a boat the waves had
  // lifted) took it back in: three rounds in ten minutes.
  it('4 knots ordered at periscope depth towards a shore: one stop, said once, and the boat stays off', () => {
    const c = boat();
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    let grounded = false;
    let stoppedAt = -1;
    let ranAhead = 0;
    for (let i = 0; i < 480 * 100; i++) {
      c.step();
      grounded ||= c.sim.groundContacts > 0;
      if (stoppedAt < 0 && c.setpoints.speed === 0) stoppedAt = c.sim.t;
      if (stoppedAt >= 0) ranAhead = Math.max(ranAhead, c.conn.runSpeed());
    }
    expect(lines(c, /land förut! Besättningen slår full back/)).toHaveLength(1);
    expect(grounded).toBe(false);
    // After the stop the engine never goes ahead again on its own: not the seaway's 4 knots, not 8 for the lift.
    expect(stoppedAt).toBeGreaterThan(0);
    expect(ranAhead).toBe(0);
    expect(c.conn.seawayHeld).toBe(false);
    expect(lines(c, /Sjögången är för stor för att ligga still/)).toHaveLength(0);
    expect(lines(c, /Sjögången lyfter ubåten\. Maskinen går/)).toHaveLength(0);
    expect(lines(c, BARRED)).toHaveLength(1);
    // The glide after the stop is backed off once (`watchDrift`); then the boat lies there, not round after round.
    expect(lines(c, ESCAPE).length).toBeLessThanOrEqual(1);
    expect(c.setpoints.speed).toBe(0);
    // Short of the 8 m line at 287 m by more than its own length.
    expect(c.sim.y[0]!).toBeLessThan(227);
  });

  // Stopp ordered in the open: the crew keeps 4 knots, as before, until the shore is inside the stopping distance.
  it('Stopp ordered in the seaway: the 4 knots end short of the shore', () => {
    const c = boat({ ground: shore(350) });
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    for (let i = 0; i < 30 * 100; i++) c.step();
    expect(c.conn.seawayHeld).toBe(true);
    expect(c.conn.runSpeed()).toBe(4);
    let grounded = false;
    for (let i = 0; i < 370 * 100; i++) {
      c.step();
      grounded ||= c.sim.groundContacts > 0;
    }
    expect(grounded).toBe(false);
    expect(c.conn.seawayHeld).toBe(false);
    expect(lines(c, BARRED)).toHaveLength(1);
    expect(c.sim.y[0]!).toBeLessThan(377);
  });

  // What the line asks for: backed off and given a new course, the boat has its way in the seaway again.
  it('backed off and given a new course, the crew keeps its 4 knots again and comes round', () => {
    const c = boat();
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    let grounded = false;
    const run = (seconds: number, each?: () => void) => {
      for (let i = 0; i < seconds * 100; i++) {
        c.step();
        grounded ||= c.sim.groundContacts > 0;
        each?.();
      }
    };
    run(200);
    expect(lines(c, BARRED)).toHaveLength(1);
    c.submit({ kind: 'setSpeed', knots: -3 }, 'touch');
    run(100);
    c.submit({ kind: 'setHeading', heading: 180 }, 'touch');
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    let held = false;
    let north = -Infinity;
    run(220, () => {
      held ||= c.conn.seawayHeld;
      north = Math.max(north, c.sim.y[0]!);
    });
    expect(held).toBe(true);
    expect(grounded).toBe(false);
    // Round to the south, well short of the 8 m line at 287 m.
    expect(north).toBeLessThan(257);
    const heading = (c.sim.kinematics().heading * 180) / Math.PI;
    expect(Math.abs(heading - 180)).toBeLessThan(30);
  });

  // The look for land ahead of a speed the crew would run went astern while the boat had sternway on.
  it('land ahead is looked for ahead also with sternway on', () => {
    const c = boat({ sea: 'calm', depth: 0, speed: -1.5, neutral: false, ground: shore(60) });
    c.step();
    expect(c.sim.kinematics().u).toBeLessThan(-1);
    expect(c.assist.landAheadAt(8)).toBe(true);
  });
});
