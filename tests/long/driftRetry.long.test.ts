import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';

const ESCAPE = /driver mot grundet .* Besättningen går (back|fram) 2 knop\./;
const STOPPED = /Stopp i maskin efter grundstötningen\./;
const GAVE_UP = /besättningen får inte ubåten fri från grundet i \d+°\. Ge själv fart och kurs bort från det\./;

/**
 * A boat stopped on the surface in a current of 0,4 m/s that sets it onto a shore (60 m of water to 120 m north,
 * shoaling to 2 m over 100 m), the crew on everything. The drift watch backs it off; `touch(seconds)` puts the
 * whole seabed at 3 m for that long, so that the boat touches the ground on its way off.
 */
function drifting(init: InitialConditions = {}, deep = 60, rockAt = 3) {
  let rock = false;
  const c = new Controller(
    new Simulation({
      area: 'atlantic',
      current: { speed: 0.4, toward: 0, decay: 5000 },
      ground: (n: number) => (rock ? rockAt : n < 120 ? deep : Math.max(2, deep - (n - 120) * 0.6)),
      ...init,
    }),
  );
  c.crewTakesAll();
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 100); i++) {
      c.step();
      each?.();
    }
  };
  const escapes = () => c.log.filter((e) => ESCAPE.test(e.text)).length;
  /** Runs until the drift watch has ordered its `n`th way off (2 knots astern here), at most `most` s. */
  const untilEscape = (n: number, most: number) => {
    let s = 0;
    while (escapes() < n && s++ < most) run(1);
  };
  const touch = (seconds: number) => {
    rock = true;
    let touched = false;
    run(seconds, () => (touched ||= c.sim.groundContacts > 0));
    rock = false;
    run(1);
    return touched;
  };
  /** The first way off, a touch on it, and the crew's new attempt, 4 s under way. */
  const toSecondAttempt = () => {
    untilEscape(1, 400);
    expect(escapes()).toBe(1);
    run(4);
    expect(touch(1)).toBe(true);
    expect(c.setpoints.speed).toBe(0);
    untilEscape(2, 120);
    expect(escapes()).toBe(2);
    expect(c.setpoints.speed).toBe(-2);
    run(4);
  };
  /** …a touch on that too, and the third attempt, 25 s under way (a new touch within 20 s of the last gives no new stop). */
  const toThirdAttempt = () => {
    toSecondAttempt();
    expect(touch(1)).toBe(true);
    expect(c.setpoints.speed).toBe(0);
    untilEscape(3, 120);
    expect(escapes()).toBe(3);
    expect(c.setpoints.speed).toBe(-2);
    run(25);
  };
  /** Runs `seconds` s: the greatest speed ordered, the time afloat [s] and whether the boat touched. */
  const watch = (seconds: number) => {
    let ordered = 0;
    let afloat = 0;
    let touched = false;
    run(seconds, () => {
      ordered = Math.max(ordered, Math.abs(c.setpoints.speed));
      if (c.sim.groundContacts === 0) afloat++;
      else touched = true;
    });
    return { ordered, afloat: afloat / 100, touched };
  };
  const said = (re: RegExp) => c.log.filter((e) => re.test(e.text)).length;
  return { c, run, escapes, touch, untilEscape, toSecondAttempt, toThirdAttempt, watch, said };
}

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
