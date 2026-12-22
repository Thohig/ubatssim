// The collision's outcome with the crew (tests/long/collisionBoat.ts): a ship striking the hull square at 10 knots is
// an emergency, and the boat survives it when the crew shuts the doors and blows. What nothing done gives is in
// collisionLost.long.test.ts.
import { describe, expect, it } from 'vitest';
import { cameThrough, freighter, reserve, struck } from './collisionBoat';

const logged = (o: ReturnType<typeof struck>, part: string) => o.c.log.some((e) => e.text.includes(part));

describe('a square hit at 10 knots with the crew on everything', () => {
  it('the hull struck at 8 m by the 120 m cargo ship: the crew shuts the doors and blows by itself, and the boat comes up and stays up', () => {
    // Measured: 28.3 MJ, 424 cm², 33 m³ in at the most, down to 32 m; on the surface after ~3 min, and there 20 min
    // after the blow with 18 m³ left.
    const o = struck(freighter(120, 10), 8, 'crew', 8);
    expect(o.energy).toBeGreaterThan(20e6);
    expect(o.hole).toBeGreaterThan(0.03);
    expect(logged(o, 'Vattentäta dörrar stängs.')).toBe(true);
    expect(logged(o, 'Assistent: nödblåsning! Ubåten tar in vatten.')).toBe(true);
    expect(o.lostAfter).toBeNull();
    // An emergency: more water in than the safety net lets pass, and the boat went down before it came up.
    expect(o.maxWater).toBeGreaterThan(15);
    expect(o.maxDepth).toBeGreaterThan(15);
    // Survived with a margin: under a third of what the main ballast can carry, far above the crush depth.
    expect(o.maxWater).toBeLessThan(reserve(o.c) / 3);
    expect(o.maxDepth).toBeLessThan(100);
    expect(cameThrough(o)).toBe(true);
  });

  it('the hull struck at periscope depth by the 200 m ship (12 m draft): the same', () => {
    // Measured: 32.9 MJ, 494 cm², 39 m³ in at the most, down to 33 m; on the surface 20 min after the blow with 25 m³ left.
    const o = struck(freighter(200, 10), 13, 'crew', 8);
    expect(o.energy).toBeGreaterThan(20e6);
    expect(o.maxWater).toBeGreaterThan(15);
    expect(logged(o, 'Assistent: nödblåsning! Ubåten tar in vatten.')).toBe(true);
    expect(o.lostAfter).toBeNull();
    expect(o.maxWater).toBeLessThan(reserve(o.c) / 3);
    expect(o.maxDepth).toBeLessThan(100);
    expect(cameThrough(o)).toBe(true);
  });

  it('on the surface the hole is barely under water: the boat stays up, and the pump gains on the leak', () => {
    // Measured: 26.1 MJ, 391 cm², 12 m³ in at the most (the hole lies 1.7 m under the surface), dry after 19 min.
    const o = struck(freighter(120, 10), null, 'crew', 7);
    expect(o.energy).toBeGreaterThan(20e6);
    expect(o.lostAfter).toBeNull();
    expect(o.maxWater).toBeGreaterThan(5);
    expect(o.maxWater).toBeLessThan(25);
    expect(o.maxDepth).toBeLessThan(4);
    expect(o.water).toBeLessThan(o.waterBefore);
  });
});
