/**
 * The manoeuvring trials: turning circles, stops and the heel of a hard turn on the surface. Two kinds of checks:
 * wide limits for what a boat of this size may do, and the values as measured (`RECORDED`, the table "Manöverprov"
 * in docs/fysikmodell.md and "Manoeuvring trials" in docs/physics.md). The recorded values are no requirement: when
 * a change means to move them, they are updated here and in both tables.
 */
import { describe, expect, it } from 'vitest';
import { recorded, stoppingDistance, turningCircle } from '../manoeuvres';

const TURN = {
  4: { advance: 3.98, tacticalDiameter: 6.35, steadyDiameter: 6.45, speedLoss: 0.126, time180: 334, heelIn: 0.6, depthLoss: 0.05 },
  10: { advance: 3.33, tacticalDiameter: 4.56, steadyDiameter: 4.65, speedLoss: 0.178, time180: 103, heelIn: 4.57, depthLoss: 1.59 },
  18: { advance: 3.32, tacticalDiameter: 3.99, steadyDiameter: 4.24, speedLoss: 0.208, time180: 53, heelIn: 15.6, depthLoss: 34.7 },
} as const;
const SURFACED = {
  6: { steadyDiameter: 5.59, speedLoss: 0.124, time180: 195, heelIn: 1.32 },
  10: { steadyDiameter: 4.8, speedLoss: 0.143, time180: 104, heelIn: 4.03 },
  15: { steadyDiameter: 4.44, speedLoss: 0.157, time180: 65.9, heelIn: 9.53 },
} as const;
const STOP = { 4: [55, 40], 8: [147, 58], 12: [256, 72], 19: [461, 90] } as const;

/** How far a value may move before the record counts as changed, where 5 % is less. */
const ABS: Record<string, number> = { advance: 0.1, tacticalDiameter: 0.1, steadyDiameter: 0.1, speedLoss: 0.01, time180: 2, heelIn: 0.2, depthLoss: 0.3 };

function check(measured: Record<string, number>, record: Record<string, number>): void {
  for (const [name, reference] of Object.entries(record)) {
    const value = measured[name]!;
    expect.soft(recorded(value, reference, ABS[name]!), `${name}: ${value.toFixed(3)}, recorded ${reference}`).toBe(true);
  }
}

describe('the turning circle, 25° of rudder at a constant shaft speed', () => {
  it.each([4, 10, 18] as const)('submerged at %d knots', (knots) => {
    const r = turningCircle(knots, 100);
    // Three to seven lengths, a fall in speed of a tenth to a half, and a heel into the turn (the sail).
    expect(r.steadyDiameter).toBeGreaterThan(3);
    expect(r.steadyDiameter).toBeLessThan(8);
    expect(r.tacticalDiameter).toBeLessThan(8);
    expect(r.speedLoss).toBeGreaterThan(0.05);
    expect(r.speedLoss).toBeLessThan(0.5);
    expect(r.heelIn).toBeLessThan(25);
    expect(r.heelIn).toBeGreaterThan(r.heelOut);
    check({ ...r }, TURN[knots]);
  });

  it.each([6, 10, 15] as const)('on the surface at %d knots', (knots) => {
    const r = turningCircle(knots, undefined, 360);
    expect(r.steadyDiameter).toBeGreaterThan(3);
    expect(r.steadyDiameter).toBeLessThan(8);
    expect(Math.max(r.heelIn, r.heelOut)).toBeLessThan(15);
    check({ ...r }, SURFACED[knots]);
  });
});

describe('Stopp, full astern by the crew', () => {
  it.each([4, 8, 12, 19] as const)('from %d knots', (knots) => {
    const r = stoppingDistance(knots);
    // One to ten hull lengths.
    expect(r.distance).toBeGreaterThan(30);
    expect(r.distance).toBeLessThan(600);
    const [distance, time] = STOP[knots];
    expect.soft(recorded(r.distance, distance, 5), `distance: ${r.distance.toFixed(1)}, recorded ${distance}`).toBe(true);
    expect.soft(recorded(r.time, time, 2), `time: ${r.time.toFixed(1)}, recorded ${time}`).toBe(true);
  });
});
