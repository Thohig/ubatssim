/**
 * The crew's own turns and depth changes at speed, with the measured values recorded as in manoeuvres.long.test.ts
 * (the table "Manöverprov" in docs/fysikmodell.md and "Manoeuvring trials" in docs/physics.md).
 */
import { describe, expect, it } from 'vitest';
import { crewTurn, depthChange, recorded } from '../manoeuvres';

/** Largest loss of depth [m] and time until within 5° of the course [s]. */
const TURN = { 8: [0.7, 137], 12: [4.8, 110], 16: [15, 106], 19: [22.8, 106] } as const;
/** Time until the depth stays within 0.5 m [s] and overshoot [m], 50 → 80 m. */
const DEPTH = { 8: [111, 0.3], 12: [165, 1.3], 19: [384, 1] } as const;

describe('the crew turns 175° at 100 m', () => {
  it.each([8, 12, 16, 19] as const)('at %d knots', (knots) => {
    const r = crewTurn(knots, 100, 175, 240);
    expect(r.time).toBeLessThan(200);
    expect(r.depthGain).toBeLessThan(2);
    expect(r.depthLoss).toBeLessThan(30);
    const [loss, time] = TURN[knots];
    expect.soft(recorded(r.depthLoss, loss, 0.3), `depth loss: ${r.depthLoss.toFixed(2)}, recorded ${loss}`).toBe(true);
    expect.soft(recorded(r.time, time, 3), `time: ${r.time.toFixed(1)}, recorded ${time}`).toBe(true);
  });
});

describe('the crew changes the depth from 50 to 80 m', () => {
  it.each([8, 12, 19] as const)('at %d knots', (knots) => {
    const r = depthChange(knots, 50, 80, 420);
    expect(r.overshoot).toBeLessThan(3);
    const [time, overshoot] = DEPTH[knots];
    expect.soft(recorded(r.time, time, 5), `time: ${r.time.toFixed(1)}, recorded ${time}`).toBe(true);
    expect.soft(recorded(r.overshoot, overshoot, 0.2), `overshoot: ${r.overshoot.toFixed(2)}, recorded ${overshoot}`).toBe(true);
  });
});
