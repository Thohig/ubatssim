// The collision's outcome away from the square hit under water (tests/long/collisionBoat.ts): forward of amidships, and
// on the surface.
//
// Forward of amidships the blow has a third of the square hit's energy (collisionSurvive.long.test.ts), but it is the harder one for the crew alone: the
// smaller hole in the fore room takes two minutes to give the 15 t of water the safety net blows at, and all that time
// the boat sinks, bow heavy.
import { describe, expect, it } from 'vitest';
import { cameThrough, freighter, reserve, struck } from './collisionBoat';

describe('a hit at 10 knots 25 m forward of amidships, the boat at 8 m', () => {
  it('the crew alone: the safety net blows late and the boat goes deep before it comes up, but it comes up', () => {
    // Measured: 9.4 MJ, 141 cm² in the fore room, the safety net's blow 138 s after the hit, down to 98 m, 21 m³ in at
    // the most, on the surface after 3.5 min. (20–27 m forward: 74–108 m. The square hit: 32 m.)
    const o = struck(freighter(120, 10), 8, 'crew', 8, 25);
    expect(o.energy).toBeGreaterThan(5e6);
    expect(o.energy).toBeLessThan(15e6);
    expect(o.c.sim.systems.flooding.compartments.find((x) => x.id === 'fore')!.water).toBeGreaterThan(0);
    expect(o.netBlew).not.toBeNull();
    // Far later than after the square hit (37 s), and far deeper (32 m).
    expect(o.netBlew!).toBeGreaterThan(90);
    expect(o.maxDepth).toBeGreaterThan(60);
    // Survived: half the crush depth (300 m) at the most, and a fraction of what the main ballast can carry.
    expect(o.lostAfter).toBeNull();
    expect(o.maxDepth).toBeLessThan(150);
    expect(o.maxWater).toBeLessThan(reserve(o.c) / 3);
    expect(cameThrough(o)).toBe(true);
  });

  it('the player who orders Nödblåsning half a minute after the hit never goes deep', () => {
    // Measured: down to 13 m, 5 m³ in at the most.
    const o = struck(freighter(120, 10), 8, 'playerBlows', 6, 25);
    expect(o.maxDepth).toBeLessThan(30);
    expect(o.maxWater).toBeLessThan(15);
    expect(o.lostAfter).toBeNull();
    expect(o.c.sim.y[2]!).toBeLessThan(3);
  });
});

describe('where nothing done does not lose the boat', () => {
  it('on the surface the hole is barely under water: the same harmless leak as with the crew', () => {
    // Measured: 26.1 MJ, 391 cm², 12 m³ in at the most, with the crew or with nothing done. (In coastal water a boat
    // struck under the surface with nothing done ends on the bottom, flooded but short of the 220 m³ that loses it.)
    const o = struck(freighter(120, 10), null, 'nothing', 7);
    expect(o.energy).toBeGreaterThan(20e6);
    expect(o.lostAfter).toBeNull();
    expect(o.maxWater).toBeLessThan(25);
    expect(o.maxDepth).toBeLessThan(4);
  });
});
