import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';

const ESCAPE = /driver mot grundet .* Besättningen går (back|fram) 2 knop\./;
const STOPPED = /Stopp i maskin efter grundstötningen\./;

/**
 * A boat stopped on the surface in a current of 0,4 m/s that sets it onto a shore (60 m of water to 120 m north,
 * shoaling to 2 m over 100 m), the crew on everything. The drift watch backs it off; `touch(seconds)` puts the
 * whole seabed at 3 m for that long, so that the boat touches the ground on its way off.
 */
function drifting() {
  let rock = false;
  const c = new Controller(
    new Simulation({ area: 'atlantic', current: { speed: 0.4, toward: 0, decay: 5000 }, ground: (n: number) => (rock ? 3 : n < 120 ? 60 : Math.max(2, 60 - (n - 120) * 0.6)) }),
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
  /** The first way off, a touch on it, and the crew's one new attempt (`driftTouched`, `driftRetried`), 4 s under way. */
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
  return { c, run, escapes, touch, toSecondAttempt };
}

describe('the drift watch after a grounding on its way off: one new attempt', () => {
  // The first touch ends the way off (the crew's stop for the grounding) and the watch tries once more, 10 s later
  // at the earliest (tested in safetyFixes). A second touch ends it: where the boat touches again there is no room
  // to work it off, and every touch can hole it.
  it('a second touch ends it: no third attempt, the engine stays stopped', () => {
    const { c, run, escapes, touch, toSecondAttempt } = drifting();
    toSecondAttempt();
    expect(touch(1)).toBe(true);
    expect(c.log.filter((e) => STOPPED.test(e.text))).toHaveLength(2);
    expect(c.setpoints.speed).toBe(0);
    // Still set towards the shore, afloat, for the 100 s that follow (the retry came 34 s after the first touch).
    let ordered = 0;
    let afloat = 0;
    run(100, () => {
      ordered = Math.max(ordered, Math.abs(c.setpoints.speed));
      if (c.sim.groundContacts === 0) afloat++;
    });
    expect(escapes()).toBe(2);
    expect(ordered).toBe(0);
    // …although it was afloat and still set towards the shore, where the watch would otherwise have gone again.
    expect(afloat).toBeGreaterThan(90 * 100);
    expect(c.sim.telemetry().speedOverGround).toBeGreaterThan(0.2);
  });

  // Aground for more than the 30 s that re-arm the watch (aground there is no drift to see), and then afloat and
  // drifting again: still no third attempt while the grounding is recent (`ASSIST.driftTime`, 120 s).
  it('nor when the boat has lain aground long enough to re-arm the watch and floats off again', () => {
    const { c, run, escapes, touch, toSecondAttempt } = drifting();
    toSecondAttempt();
    expect(touch(35)).toBe(true);
    expect(c.setpoints.speed).toBe(0);
    let ordered = 0;
    let afloat = 0;
    // To 110 s after the boat last touched.
    run(110, () => {
      ordered = Math.max(ordered, Math.abs(c.setpoints.speed));
      if (c.sim.groundContacts === 0) afloat++;
    });
    expect(escapes()).toBe(2);
    expect(ordered).toBe(0);
    expect(afloat).toBeGreaterThan(100 * 100);
    expect(c.sim.telemetry().speedOverGround).toBeGreaterThan(0.2);
  });
});
