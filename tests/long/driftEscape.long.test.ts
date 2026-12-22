import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { GameSession } from '../../src/game/session';
import type { InitialConditions } from '../../src/sim/simulation';

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const said = (c: Controller, re: RegExp) => c.log.some((e) => re.test(e.text));

/** The west coast as it is played, from a given place: the orders after 3 s, then `seconds` s. */
function westCoast(initial: InitialConditions, depth: number | null, knots: number, seconds: number) {
  const s = new GameSession({ initial: { area: 'westCoast', ...initial }, intro: '', conditions: 'day', helpHint: '' });
  const c = s.ctrl;
  for (let i = 0; i < 300; i++) s.step();
  if (depth !== null) c.submit({ kind: 'setDepth', depth }, 'touch');
  c.submit({ kind: 'setSpeed', knots }, 'touch');
  const from = [c.sim.y[0]!, c.sim.y[1]!] as const;
  let groundedAt = -1;
  for (let i = 0; i < seconds * 100; i++) {
    s.step();
    if (groundedAt < 0 && c.sim.groundContacts > 0) groundedAt = c.sim.t;
  }
  return { c, groundedAt, made: Math.hypot(c.sim.y[0]! - from[0], c.sim.y[1]! - from[1]) };
}

describe('the drift watch with no way that stays clear', () => {
  // Periscope depth in a moderate sea in the archipelago, stopped for land (147 s) and set towards a skerry. The
  // prediction along the track over the ground found neither way clear, so the crew only warned ("grunt både för
  // och akter") and the boat drifted aground at 0,2 knots (222 s), where it used to back out. It takes the way
  // that stays clear longest now.
  it('set towards a skerry with both ways foul in the end: the crew still backs, and comes clear', () => {
    const { c, groundedAt } = westCoast({ north: 755, east: 1851, heading: 110 * DEG, sea: 'moderate', depth: 13, speed: 4 * KN, neutral: true }, 13, 4, 400);
    expect(said(c, /land rätt förut! Besättningen stoppar\./)).toBe(true);
    expect(said(c, /driver mot grundet i \d+°\. Besättningen går back 2 knop\./)).toBe(true);
    expect(said(c, /grunt både för och akter/)).toBe(false);
    expect(groundedAt).toBe(-1);
  });
});

describe('a skerry down the current beside the track', () => {
  // Course 270 from the archipelago start, already on that heading: the boat passes the skerries clear, with no
  // land on its track. The crew stopped it (72 s, "strömmen sätter mot grund förut") because a boat stopped
  // there would be set onto ground, and left it lying in the sound for the drift watch: 257 m made good in 450 s.
  it('west coast, on course 270 at 4 knots: the crew does not stop a boat that passes clear', () => {
    const { c, groundedAt, made } = westCoast({ north: 0, east: 2560, heading: 270 * DEG }, null, 4, 450);
    expect(said(c, /Besättningen stoppar/)).toBe(false);
    expect(said(c, /driver mot grundet/)).toBe(false);
    expect(groundedAt).toBe(-1);
    expect(c.setpoints.speed).toBe(4);
    // 4 knots for 450 s is 926 m through the water.
    expect(made).toBeGreaterThan(800);
  });
});
