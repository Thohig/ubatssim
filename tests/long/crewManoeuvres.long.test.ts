/**
 * The crew's own turns and depth changes at speed, with the measured values recorded as in manoeuvres.long.test.ts
 * (the table "Manöverprov" in docs/fysikmodell.md and "Manoeuvring trials" in docs/physics.md).
 */
import { describe, expect, it } from 'vitest';
import { ASSIST } from '../../src/control/trimAssist';
import { MAX_DIVE_DEPTH } from '../../src/control/crew';
import { crewBoat, crewTurn, depthChange, KN, recorded } from '../manoeuvres';

/** Largest loss of depth [m] and time until within 5° of the course [s]. */
const TURN = { 8: [1.0, 112], 12: [2.0, 105], 16: [1.8, 115], 19: [1.9, 120] } as const;
/** Time until the depth stays within 0.5 m [s] and overshoot [m], 50 → 80 m. */
const DEPTH = { 8: [110, 0.2], 12: [82, 0.4], 16: [92, 0.3], 19: [83, 0.4] } as const;

describe('the crew turns 175° at 100 m', () => {
  it.each([8, 12, 16, 19] as const)('at %d knots', (knots) => {
    const r = crewTurn(knots, 100, 175, 240);
    expect(r.time).toBeLessThan(200);
    expect(r.depthGain).toBeLessThan(2);
    expect(r.depthLoss).toBeLessThan(3);
    const [loss, time] = TURN[knots];
    expect.soft(recorded(r.depthLoss, loss, 0.3), `depth loss: ${r.depthLoss.toFixed(2)}, recorded ${loss}`).toBe(true);
    expect.soft(recorded(r.time, time, 3), `time: ${r.time.toFixed(1)}, recorded ${time}`).toBe(true);
  });
});

describe('the crew changes the depth from 50 to 80 m', () => {
  it.each([8, 12, 16, 19] as const)('at %d knots', (knots) => {
    const r = depthChange(knots, 50, 80, 240);
    expect(r.overshoot).toBeLessThan(1);
    expect(r.time).toBeLessThan(130);
    const [time, overshoot] = DEPTH[knots];
    expect.soft(recorded(r.time, time, 5), `time: ${r.time.toFixed(1)}, recorded ${time}`).toBe(true);
    expect.soft(recorded(r.overshoot, overshoot, 0.2), `overshoot: ${r.overshoot.toFixed(2)}, recorded ${overshoot}`).toBe(true);
  });
});

describe('a hard turn does not take the boat into danger', () => {
  // 23 m down in a turn at 19 knots: at 250 m the safety net blew the main ballast.
  it('at the deepest depth ordered, the loss is less than the margin to the emergency blow', () => {
    const margin = ASSIST.blowFraction * ASSIST.crushDepth - MAX_DIVE_DEPTH;
    const r = crewTurn(19, MAX_DIVE_DEPTH, 175, 240);
    expect(r.blown).toBe(false);
    expect(r.depthLoss).toBeLessThan(margin);
  });

  // Full ahead and a reversal ordered at once from 4 knots took the boat from 30 to 64 m.
  it.each([1000, 60])('full ahead and about, at 30 m with %d m of water', (bottom) => {
    const c = crewBoat({ depth: 30, neutral: true, speed: 4 * KN, ground: () => bottom });
    c.submit({ kind: 'setDepth', depth: 30 }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: 20 }, 'keyboard');
    c.submit({ kind: 'setHeading', heading: 180 }, 'keyboard');
    let deepest = 0;
    let grounded = false;
    for (let i = 0; i < 24000; i++) {
      c.step();
      deepest = Math.max(deepest, c.sim.y[2]!);
      grounded ||= c.sim.groundContacts > 0;
    }
    expect(deepest).toBeLessThan(33);
    expect(grounded).toBe(false);
    expect(Math.abs(c.sim.kinematics().heading * (180 / Math.PI) - 180)).toBeLessThan(2);
  });
});
