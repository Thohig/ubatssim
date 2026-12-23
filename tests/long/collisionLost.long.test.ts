// The collision's outcome when nothing is done (tests/long/collisionBoat.ts): the same square hit at 10 knots that
// the crew survives (collisionSurvive.long.test.ts) loses a boat under the surface over deep water, and the player's
// own Nödblåsning saves it. On the surface it does not (collisionElsewhere.long.test.ts).
import { describe, expect, it } from 'vitest';
import { COLLISION } from '../../src/sim/config/collision';
import { cameThrough, freighter, reserve, struck } from './collisionBoat';

describe('a square hit at 10 knots when nothing is done', () => {
  it('the hull struck at 8 m: the boat is lost within minutes', () => {
    // Measured: lost after 180 s (it sinks with the water, and the hull collapses).
    const o = struck(freighter(120, 10), 8, 'nothing', 6);
    expect(o.energy).toBeGreaterThan(20e6);
    expect(o.lostAfter).not.toBeNull();
    expect(o.lostAfter!).toBeLessThan(360);
  });

  it('the hull struck at periscope depth by the 200 m ship: lost', () => {
    const o = struck(freighter(200, 10), 13, 'nothing', 6);
    expect(o.lostAfter).not.toBeNull();
    expect(o.lostAfter!).toBeLessThan(360);
  });

  it('the crew without the safety net shuts the doors, but nobody blows: lost', () => {
    // Measured: lost after 219 s.
    const o = struck(freighter(120, 10), 8, 'noNet', 6);
    expect(o.c.log.some((e) => e.text === 'Vattentäta dörrar stängs.')).toBe(true);
    expect(o.c.log.some((e) => /nödblåsning/.test(e.text))).toBe(false);
    expect(o.lostAfter).not.toBeNull();
    expect(o.lostAfter!).toBeLessThan(360);
  });
});

describe('a square hit at 10 knots and the player blows', () => {
  it('Nödblåsning half a minute after the blow, without the safety net: the boat comes up and stays up', () => {
    // Measured: 29 m³ in at the most, down to 26 m.
    const o = struck(freighter(120, 10), 8, 'playerBlows', 7);
    expect(o.maxWater).toBeLessThan(reserve(o.c) / 3);
    expect(o.maxDepth).toBeLessThan(100);
    expect(cameThrough(o)).toBe(true);
  });
});

describe('the margin', () => {
  it('with twice the hole the crew still brings the boat up', () => {
    // Measured with 30 cm² per MJ: 848 cm², 54 m³ in at the most. (The crew loses the boat from 90 cm² per MJ.)
    const c = COLLISION as { referenceHole: number; maxHole: number };
    const before = { ...c };
    try {
      c.referenceHole = 2 * before.referenceHole;
      c.maxHole = 2 * before.maxHole;
      const o = struck(freighter(120, 10), 8, 'crew', 10);
      expect(o.hole).toBeGreaterThan(0.07);
      expect(o.maxWater).toBeLessThan(reserve(o.c) / 2);
      expect(cameThrough(o)).toBe(true);
    } finally {
      c.referenceHole = before.referenceHole;
      c.maxHole = before.maxHole;
    }
  });
});
