import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { GameSession } from '../../src/game/session';
import { Simulation } from '../../src/sim/simulation';

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const lines = (c: Controller, re: RegExp) => c.log.filter((e) => re.test(e.text));
const HELD = /Sjögången är för stor för att ligga still/;
const LIFT = /Sjögången lyfter ubåten\. Maskinen går/;

describe('the way the crew keeps in a seaway is not kept into water too shallow to go submerged in', () => {
  // A bank without land: 60 m of water up to 300 m north, shoaling to 12 m over the next 80 m. Stopp ordered at
  // periscope depth in a rough sea: the crew keeps 4 knots, on the course it has.
  const bank = (n: number) => (n < 300 ? 60 : Math.max(12, 60 - (n - 300) * 0.6));
  it('Stopp ordered in a rough sea towards a 12 m bank: the 4 knots end before it, said once', () => {
    const c = new Controller(
      new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, sea: 'rough', depth: 13, speed: 4 * KN, neutral: true, ground: bank }),
    );
    c.crewTakesAll();
    c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    for (let i = 0; i < 30 * 100; i++) c.step();
    expect(c.conn.seawayHeld).toBe(true);
    let grounded = false;
    let north = -Infinity;
    for (let i = 0; i < 400 * 100; i++) {
      c.step();
      grounded ||= c.sim.groundContacts > 0;
      north = Math.max(north, c.sim.y[0]!);
    }
    expect(grounded).toBe(false);
    // The middle of the boat stays short of the bank's top, which begins at 380 m (it went on to 425 m, onto it,
    // before the crew gave the way up for ground it could not climb over).
    expect(north).toBeLessThan(380);
    expect(c.conn.seawayHeld).toBe(false);
    expect(c.conn.runSpeed()).toBeLessThanOrEqual(0);
    expect(lines(c, /Grunt förut: besättningen håller inte 4 knop i sjögången/)).toHaveLength(1);
  });

  // The Baltic, a rough sea, 4 knots ordered at periscope depth towards the archipelago: the crew stopped for land
  // with a turn to 011° (78 s), and four seconds into the turn the 4 knots were back, as the land was no longer
  // ahead on another course. They took the boat on, with 8 knots for the lift, onto a 12 m bank: aground at
  // 3,8 knots (437 s) with a leak. The crew's own turn does not give the way back now.
  it('the Baltic towards the archipelago: after the stop for land the crew does not go on at 4 knots', () => {
    const s = new GameSession({
      initial: { area: 'baltic', north: -685, east: 1790, heading: 70 * DEG, sea: 'rough', depth: 13, speed: 4 * KN, neutral: true },
      intro: '',
      conditions: 'day',
      helpHint: '',
    });
    const c = s.ctrl;
    for (let i = 0; i < 300; i++) s.step();
    c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
    c.submit({ kind: 'setSpeed', knots: 4 }, 'touch');
    let grounded = false;
    let stoppedAt = -1;
    let ranAhead = 0;
    for (let i = 0; i < 480 * 100; i++) {
      s.step();
      grounded ||= c.sim.groundContacts > 0;
      if (stoppedAt < 0 && c.setpoints.speed === 0) stoppedAt = c.sim.t;
      if (stoppedAt >= 0) ranAhead = Math.max(ranAhead, c.conn.runSpeed());
    }
    expect(lines(c, /land förut! Besättningen slår full back/)).toHaveLength(1);
    expect(stoppedAt).toBeGreaterThan(0);
    expect(grounded).toBe(false);
    expect(ranAhead).toBe(0);
    const after = (re: RegExp) => lines(c, re).filter((e) => e.t > stoppedAt);
    expect(after(HELD)).toHaveLength(0);
    expect(after(LIFT)).toHaveLength(0);
    expect(lines(c, /(Land|Grunt) förut: besättningen håller inte 4 knop i sjögången/)).toHaveLength(1);
  });
});
