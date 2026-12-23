import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';
import { ESCAPE, GAVE_UP, drifting } from './driftBoat';

// After "besättningen får inte ubåten fri …" the drift watch said and did nothing more until the danger had been
// gone for 30 s, whatever the player then ordered: an order that did not get the boat clear left it drifting onto
// the ground without a word.
describe('the drift watch after it has given up: an order from the player starts it afresh', () => {
  const PLAIN = /driver mot grundet i \d+°\. Ge fart bort från det\./;

  // Against 1 m/s the 2 knots astern only hold the boat (driftClear.long.test.ts). The player answers the warning
  // with Stopp: the engine that held it stops. It was ashore at 2 knots, holed, 117 s later, in silence.
  it('Stopp after the warning against 1 m/s: the crew warns again and backs, and the boat is not put ashore', () => {
    const c = new Controller(
      new Simulation({ area: 'atlantic', current: { speed: 1, toward: 0, decay: 5000 }, ground: (n: number) => (n < 400 ? 60 : Math.max(2, 60 - (n - 400) * 0.6)) }),
    );
    c.crewTakesAll();
    const count = (re: RegExp) => c.log.filter((e) => re.test(e.text)).length;
    let s = 0;
    while (count(GAVE_UP) === 0 && s++ < 700) for (let i = 0; i < 100; i++) c.step();
    expect(count(GAVE_UP)).toBe(1);
    expect(count(ESCAPE)).toBe(1);
    c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
    const at = c.sim.t;
    let again = 0;
    let grounded = false;
    for (let i = 0; i < 200 * 100; i++) {
      c.step();
      grounded ||= c.sim.groundContacts > 0;
      if (again === 0 && count(ESCAPE) === 2) again = c.sim.t - at;
    }
    expect(again).toBeGreaterThan(0);
    expect(again).toBeLessThan(60);
    expect(c.setpoints.speed).toBe(-2);
    expect(grounded).toBe(false);
    // The crew's own orders do not: one warning that it cannot get clear per order from the player.
    expect(count(GAVE_UP)).toBe(1);
  });

  // Given up after three touches in a row (driftRetry.long.test.ts), still afloat and set towards the shore. The
  // player takes the shaft and leaves it stopped: the watch says where the boat drifts, as it does for any boat
  // whose speed the player handles.
  it('the shaft taken by the player after three touches: the plain warning comes again', () => {
    const { c, touch, toThirdAttempt, run, said, escapes } = drifting();
    toThirdAttempt();
    expect(touch(1)).toBe(true);
    run(40);
    expect(said(GAVE_UP)).toBe(1);
    expect(said(PLAIN)).toBe(0);
    c.submit({ kind: 'setRpm', rpm: 0 }, 'keyboard');
    run(40);
    expect(said(PLAIN)).toBe(1);
    expect(escapes()).toBe(3);
    expect(said(GAVE_UP)).toBe(1);
  });
});
