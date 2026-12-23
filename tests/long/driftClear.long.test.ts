import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';
import { ESCAPE, GAVE_UP, drifting } from './driftBoat';

describe('the drift watch works the boat off until the ground is clear, not for a fixed time', () => {
  const FREE = /Ubåten är fri från grundet\. Stopp i maskin\./;

  // 60 s of 2 knots astern against 0,4 m/s left the boat 4 m nearer the shore than it started (the first 50 s go
  // to getting back to where it was), "fri från grundet" was said, and the watch went again 27 s later. It backs
  // until the ground it was drifting onto is twice the watch's look away (2 × 50 m), 132 s here.
  it('against 0,4 m/s: free is said 50 m further from the shore, and the boat lies clear for two minutes', () => {
    const { c, run, untilEscape, said, watch } = drifting();
    untilEscape(1, 400);
    const north = c.sim.y[0]!;
    let s = 0;
    while (said(FREE) === 0 && s++ < 240) run(1);
    expect(said(FREE)).toBe(1);
    expect(north - c.sim.y[0]!).toBeGreaterThan(40);
    const { ordered, touched } = watch(120);
    expect(ordered).toBe(0);
    expect(touched).toBe(false);
    expect(said(ESCAPE)).toBe(1);
  });

  // A current the 2 knots astern only just hold (1 m/s; the shore from 400 m north): after 240 s the boat is 16 m
  // nearer than it started. Stopped there it was ashore two minutes later at 2 knots. The crew says, once, that it
  // does not get the boat clear, and keeps the engine going: it holds the boat where it is.
  it('against 1 m/s: when the time is up the crew says that it cannot get clear, once, and holds the boat', () => {
    const c = new Controller(
      new Simulation({ area: 'atlantic', current: { speed: 1, toward: 0, decay: 5000 }, ground: (n: number) => (n < 400 ? 60 : Math.max(2, 60 - (n - 400) * 0.6)) }),
    );
    c.crewTakesAll();
    const count = (re: RegExp) => c.log.filter((e) => re.test(e.text)).length;
    let grounded = false;
    let north = 0;
    for (let i = 0; i < 800 * 100; i++) {
      c.step();
      grounded ||= c.sim.groundContacts > 0;
      if (north === 0 && count(GAVE_UP) > 0) north = c.sim.y[0]!;
    }
    expect(count(ESCAPE)).toBe(1);
    expect(count(GAVE_UP)).toBe(1);
    expect(count(FREE)).toBe(0);
    expect(c.setpoints.speed).toBe(-2);
    expect(grounded).toBe(false);
    // Held: no nearer the shore three and a half minutes after the warning than at it.
    expect(c.sim.y[0]!).toBeLessThan(north + 5);
  });
});
