import { describe, expect, it } from 'vitest';
import { SHELF_TERRAIN } from '../src/sim/config/terrain';
import { canyonAt, shelfHeight } from '../src/sim/terrain';

const S = SHELF_TERRAIN;

/** Largest height change [m] over a 2 cm step east, scanning `east0..east1` at each north. */
function largestStepEast(norths: number[], east0: number, east1: number): number {
  let worst = 0;
  for (const n of norths) {
    let prev = shelfHeight(n, east0, S);
    for (let e = east0 + 0.02; e <= east1; e += 0.02) {
      const h = shelfHeight(n, e, S);
      worst = Math.max(worst, Math.abs(h - prev));
      prev = h;
    }
  }
  return worst;
}

/** Norths across the canyon (centre ± 1.5 half widths) at an east coordinate inside it. */
function acrossCanyon(inside: number): number[] {
  const c = canyonAt(inside, S)!;
  const out: number[] = [];
  for (let k = -1.5; k <= 1.5; k += 0.1) out.push(c.centre + k * c.halfWidth);
  return out;
}

describe('the shelf has no vertical steps', () => {
  it('the canyon tapers out at its head', () => {
    const edge = S.canyonHead + 400;
    const norths = acrossCanyon(edge - 1);
    // Measured before the fix: 10.5 m at the old cut-off.
    expect(largestStepEast(norths, edge - 2, edge + 2)).toBeLessThan(0.5);
  });

  it('the canyon tapers out at its mouth', () => {
    const edge = S.canyonMouth - 1500;
    const norths = acrossCanyon(edge + 1);
    // Measured before the fix: ~50 m at the old cut-off.
    expect(largestStepEast(norths, edge - 2, edge + 2)).toBeLessThan(0.5);
  });

  it('no steps anywhere along the canyon ends, including the new fades', () => {
    for (const [a, b] of [
      [S.canyonHead + 300, S.canyonHead + 1100],
      [S.canyonMouth - 3100, S.canyonMouth - 1400],
    ] as const) {
      const c = canyonAt((a + b) / 2, S) ?? canyonAt(a, S)!;
      const norths = [c.centre - c.halfWidth, c.centre - 0.5 * c.halfWidth, c.centre, c.centre + 0.5 * c.halfWidth];
      let prev = norths.map((n) => shelfHeight(n, a, S));
      for (let e = a + 0.5; e <= b; e += 0.5) {
        const h = norths.map((n) => shelfHeight(n, e, S));
        // A 0.5 m step: steep canyon walls and noise allow some metres, never a cliff.
        for (let i = 0; i < h.length; i++) expect(Math.abs(h[i]! - prev[i]!), `east ${e}`).toBeLessThan(2);
        prev = h;
      }
    }
  });

  it('sand waves fade out smoothly at the 260 m isobath', () => {
    // Measured before the fix: 1.08 m between east -1433.00 and -1432.98.
    expect(largestStepEast([4138], -1434, -1432)).toBeLessThan(0.1);
  });
});
