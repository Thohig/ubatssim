/**
 * The manoeuvring trials: turning circles, stops and the heel of a hard turn on the surface. Two kinds of checks:
 * wide limits for what a boat of this size may do, and the values as measured (`RECORDED`, the table "Manöverprov"
 * in docs/fysikmodell.md and "Manoeuvring trials" in docs/physics.md). The recorded values are no requirement: when
 * a change means to move them, they are updated here and in both tables.
 */
import { describe, expect, it } from 'vitest';
import { recorded, stoppingDistance, turningCircle } from '../manoeuvres';

const TURN = {
  4: { advance: 2.78, tacticalDiameter: 3.77, steadyDiameter: 3.79, speedLoss: 0.172, time180: 211, heelIn: 0.64, depthLoss: 0.12 },
  10: { advance: 2.89, tacticalDiameter: 3.6, steadyDiameter: 3.62, speedLoss: 0.213, time180: 84.3, heelIn: 4.65, depthLoss: 1.91 },
  18: { advance: 3.08, tacticalDiameter: 3.5, steadyDiameter: 3.55, speedLoss: 0.236, time180: 47.6, heelIn: 15.6, depthLoss: 20.5 },
} as const;
const SURFACED = {
  6: { steadyDiameter: 3.9, speedLoss: 0.163, time180: 143, heelIn: 0.26 },
  10: { steadyDiameter: 3.82, speedLoss: 0.181, time180: 86.3, heelIn: 0.78 },
  15: { steadyDiameter: 3.78, speedLoss: 0.192, time180: 58.3, heelIn: 1.84 },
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
