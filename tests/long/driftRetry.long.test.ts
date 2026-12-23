import { describe, expect, it } from 'vitest';
import { GAVE_UP, STOPPED, drifting } from './driftBoat';

describe('the drift watch after a grounding on its way off: new attempts while they help, three at most', () => {
  // The first touch ends the way off (the crew's stop for the grounding) and the watch tries again, 10 s later at
  // the earliest (tested in safetyFixes). It used to try once more only: after a second touch the boat was left
  // stopped, afloat, and drifted ashore at 1,1 knots two minutes later, where a third attempt backs it clear.
  it('a second touch does not end it: the third attempt backs the boat clear', () => {
    const { c, escapes, touch, toSecondAttempt, watch, said } = drifting();
    toSecondAttempt();
    expect(touch(1)).toBe(true);
    expect(said(STOPPED)).toBe(2);
    expect(c.setpoints.speed).toBe(0);
    // The shore (the 5 m line a surfaced boat grounds on) is at 212 m north; left stopped the boat struck at 185 m.
    const { touched } = watch(300);
    const north = c.sim.y[0]!;
    expect(escapes()).toBeGreaterThanOrEqual(3);
    expect(said(GAVE_UP)).toBe(0);
    expect(touched).toBe(false);
    expect(north).toBeLessThan(150);
  });

  // A closed pocket, as the watch meets it: every attempt ends in a touch. Three attempts in a row, then one
  // warning to the player and no more orders, however long the boat stays afloat and set towards the ground.
  it('touching on every attempt: three attempts, then one warning and the engine stays stopped', () => {
    const { c, escapes, touch, toThirdAttempt, watch, said } = drifting();
    toThirdAttempt();
    expect(touch(1)).toBe(true);
    expect(said(STOPPED)).toBe(3);
    expect(c.setpoints.speed).toBe(0);
    const { ordered, afloat } = watch(100);
    expect(escapes()).toBe(3);
    expect(said(GAVE_UP)).toBe(1);
    expect(ordered).toBe(0);
    // …although it was afloat and still set towards the shore, where the watch would otherwise have gone again.
    expect(afloat).toBeGreaterThan(90);
    expect(c.sim.telemetry().speedOverGround).toBeGreaterThan(0.2);
  });

  // Aground for more than the 30 s that re-arm the watch (aground there is no drift to see), and then afloat and
  // drifting again: still no fourth attempt while the grounding is recent (`ASSIST.driftTime`, 120 s).
  it('nor a fourth when the boat has lain aground long enough to re-arm the watch and floats off again', () => {
    const { c, escapes, touch, toThirdAttempt, watch, said } = drifting();
    toThirdAttempt();
    expect(touch(35)).toBe(true);
    expect(c.setpoints.speed).toBe(0);
    // To 90 s after the boat last touched (it reaches the shore soon after).
    const { ordered, afloat } = watch(90);
    expect(escapes()).toBe(3);
    expect(said(GAVE_UP)).toBe(1);
    expect(ordered).toBe(0);
    expect(afloat).toBeGreaterThan(80);
    expect(c.sim.telemetry().speedOverGround).toBeGreaterThan(0.2);
  });

  // An attempt that had the time to make its way back against the set (140 s per m/s: 56 s against 0,4 m/s) and
  // still left the boat nearer the ground: no new attempt after its touch. Here the battery is flat and the boat
  // under water, so the shaft does not turn: 57 s of "back 2 knop" and the boat is 23 m nearer.
  it('an attempt that took the boat nearer the ground is the last: the warning after the first touch', () => {
    const { c, escapes, touch, untilEscape, watch, said, run } = drifting({ depth: 30, neutral: true, speed: 0, battery: 0 }, 100, 11);
    c.submit({ kind: 'setDepth', depth: 30 }, 'touch');
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    untilEscape(1, 600);
    expect(escapes()).toBe(1);
    const north = c.sim.y[0]!;
    run(57);
    expect(c.setpoints.speed).toBe(-2);
    expect(c.sim.y[0]! - north).toBeGreaterThan(15);
    expect(touch(1)).toBe(true);
    expect(said(STOPPED)).toBe(1);
    const { ordered } = watch(60);
    expect(escapes()).toBe(1);
    expect(said(GAVE_UP)).toBe(1);
    expect(ordered).toBe(0);
  });
});
