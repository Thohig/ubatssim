// The chart's depth shading (src/ui/navPanel.ts, `chartDepths`): from the Swift port, milestone 11.
import { describe, expect, it } from 'vitest';
import { AREAS } from '../src/sim/config/areas';
import { areaGround } from '../src/sim/simulation';
import { heightFunction, seabedDepth } from '../src/sim/terrain';
import { CHART_GRID, chartDepths } from '../src/ui/navPanel';

describe('the chart depths', () => {
  it("are read at the cells' middles, row by row from the north, from the area's sea bed", () => {
    const d = chartDepths('westCoast', 1000, -2000, 800, 4);
    expect(d.length).toBe(16);
    // Row 0 is the northern one, column 0 the western one: the cells' middles 300 and 100 m from the centre.
    expect(d[0]).toBe(seabedDepth(1300, -2300));
    expect(d[3]).toBe(seabedDepth(1300, -1700));
    expect(d[12]).toBe(seabedDepth(700, -2300));
    expect(d[5]).toBe(seabedDepth(1100, -2100));
    const h = heightFunction(AREAS.fjord.terrain);
    const f = chartDepths('fjord', 0, 0, 200, 2);
    expect(Array.from(f)).toEqual([-h(50, -50), -h(50, 50), -h(-50, -50), -h(-50, 50)]);
    // The same sea bed the contact uses (the 4 m grid), within a fraction of a metre.
    expect(Math.abs(d[5]! - areaGround('westCoast')(1100, -2100))).toBeLessThan(0.5);
  });

  it('are finer than before: 216 cells across', () => {
    expect(CHART_GRID).toBe(216);
  });
});

describe('the chart depths a few rows at a time', () => {
  it('give exactly the whole grid', () => {
    const whole = chartDepths('baltic', 300, -200, 1200, 24);
    const parts = new Float64Array(24 * 24);
    for (let r = 0; r < 24; r += 5) chartDepths('baltic', 300, -200, 1200, 24, [r, r + 5], parts);
    expect(Array.from(parts)).toEqual(Array.from(whole));
  });
});
