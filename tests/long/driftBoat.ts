/** The boat of the drift watch's tests (driftRetry, driftClear): stopped in a current that sets it onto a shore. */
import { expect } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';

export const ESCAPE = /driver mot grundet .* Besättningen går (back|fram) 2 knop\./;
export const STOPPED = /Stopp i maskin efter grundstötningen\./;
export const GAVE_UP = /besättningen får inte ubåten fri från grundet i \d+°\. Ge själv fart och kurs bort från det\./;

/**
 * A boat stopped on the surface in a current of 0,4 m/s that sets it onto a shore (60 m of water to 120 m north,
 * shoaling to 2 m over 100 m), the crew on everything. The drift watch backs it off; `touch(seconds)` puts the
 * whole seabed at 3 m for that long, so that the boat touches the ground on its way off.
 */
export function drifting(init: InitialConditions = {}, deep = 60, rockAt = 3) {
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
