import { describe, expect, it } from 'vitest';
import { NO_POWER, NO_POWER_HAND } from '../src/control/ascent';
import { Controller } from '../src/control/controller';
import type { Order } from '../src/control/orders';
import { Simulation, type InitialConditions } from '../src/sim/simulation';

const NO_CURRENT = { speed: 0, toward: 0, decay: 1 };

function start(initial: InitialConditions) {
  const c = new Controller(new Simulation({ area: 'atlantic', current: NO_CURRENT, ...initial }));
  c.crewTakesAll();
  c.setpoints.depth = Math.round(c.sim.y[2]!);
  const send = (o: Order) => c.submit(o, 'touch');
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 100; i++) c.step();
  };
  return { c, send, run };
}

describe('the stepped ascent: when it does not start', () => {
  // Back, then a shallow depth: the ascent started anyway and ran 8 knots ahead for five minutes (900 m)
  // against the telegraph, where the same two orders the other way round rose astern.
  it('a standing astern order: a shallow depth order starts no ascent ahead', () => {
    const { c, send, run } = start({ depth: 60, speed: 0, neutral: true });
    send({ kind: 'setSpeed', knots: -4 });
    run(5);
    send({ kind: 'setDepth', depth: 14 });
    run(30);
    expect(c.ascent.active).toBe(false);
    expect(c.crewSpeed()?.reason).not.toBe('stiger');
    expect(c.sim.kinematics().u).toBeLessThan(0);
  });

  // An empty battery: the rise never reached 35 m, and the ascent kept the crew from hovering up.
  it('no power to the motor: no ascent; the crew hovers up', () => {
    const { c, send, run } = start({ depth: 150, speed: 0, neutral: true, battery: 0 });
    send({ kind: 'setSpeed', knots: 6 });
    run(5);
    send({ kind: 'setDepth', depth: 14 });
    run(5);
    expect(c.ascent.active).toBe(false);
    expect(c.hovering).toBe(true);
  });

  it('the battery runs flat while rising: the ascent ends and says so', () => {
    const { c, send, run } = start({ depth: 150, speed: 0, neutral: true });
    send({ kind: 'setSpeed', knots: 6 });
    send({ kind: 'setDepth', depth: 14 });
    run(2);
    expect(c.ascent.phase).toBe('rise');
    c.sim.systems.electrics.soc = 0;
    run(2);
    expect(c.ascent.active).toBe(false);
    expect(c.log.some((e) => e.text === NO_POWER)).toBe(true);
  });

  // The line promised that the crew hovers up, also when the player has the trim and nobody pumps.
  it('the battery runs flat with the player on the trim: the line does not promise the hovering', () => {
    const { c, send, run } = start({ depth: 150, speed: 0, neutral: true });
    send({ kind: 'setSpeed', knots: 6 });
    send({ kind: 'setDepth', depth: 14 });
    send({ kind: 'crew', system: 'trim', crew: false });
    run(2);
    expect(c.ascent.phase).toBe('rise');
    c.sim.systems.electrics.soc = 0;
    run(2);
    expect(c.ascent.active).toBe(false);
    expect(c.log.some((e) => e.text === NO_POWER_HAND)).toBe(true);
    expect(c.log.some((e) => e.text === NO_POWER)).toBe(false);
    expect(c.hovering).toBe(false);
  });
});

describe('the turn away from land', () => {
  // Land 300 m ahead and to starboard, open water to port, but an islet 140 m off, 20° on the port bow: the lines
  // looked along (dead ahead and 60° to each side) miss it, and the bow sweeps over it on the way round.
  it('not to a side where the bow sweeps over ground on the way to the stop', () => {
    const KN = 1852 / 3600;
    const islet = { n: 140 * Math.cos((20 * Math.PI) / 180), e: -140 * Math.sin((20 * Math.PI) / 180) };
    const turn = (withIslet: boolean) => {
      const ground = (n: number, e: number) => (withIslet && Math.hypot(n - islet.n, e - islet.e) < 15 ? 2 : n > 300 || e > 100 ? 20 : 500);
      const c = new Controller(new Simulation({ area: 'atlantic', designTrim: true, depth: 50, heading: 0, speed: 8 * KN, ground }));
      c.crewTakesAll();
      return (c.assist as unknown as { turnAway(reach: number): { side: string; heading: number } | null }).turnAway(400);
    };
    expect(turn(false)).toEqual({ side: 'babord', heading: 300 });
    expect(turn(true)).toBeNull();
  });
});

describe('the depth limit while the crew stops for land', () => {
  // The turning bow's look-ahead sweeps the slope: the limit comes and goes every second or two, and each time
  // the log said "djupet begränsas till …" and "tillbaka till 100 m" (thirteen lines in a minute in the fjord).
  // Here the slope ahead itself comes and goes, a second at a time, 120 m ahead of the boat.
  it('a limit that comes and goes is said once, and given back once', () => {
    const KN = 1852 / 3600;
    let shallow = false;
    let north = 0;
    const ground = (n: number) => (shallow && n > north + 120 ? 60 : 500);
    const c = new Controller(new Simulation({ area: 'atlantic', designTrim: true, depth: 100, heading: 0, speed: 8 * KN, ground }));
    c.crewTakesAll();
    c.setpoints.depth = 100;
    c.submit({ kind: 'setSpeed', knots: 8 }, 'touch');
    let limited = 0;
    for (let second = 0; second < 14; second++) {
      shallow = second >= 2 && second % 2 === 0;
      north = c.sim.y[0]!;
      for (let i = 0; i < 100; i++) c.step();
      if (c.setpoints.depth < 100) limited++;
    }
    expect(c.log.some((e) => /land förut!/.test(e.text))).toBe(true);
    // The target itself still follows the limit, at once both ways…
    expect(limited).toBeGreaterThanOrEqual(5);
    expect(c.setpoints.depth).toBe(100);
    // …but the log says it once.
    expect(c.log.filter((e) => /djupet begränsas till/.test(e.text)).length).toBe(1);
    expect(c.log.filter((e) => /tillbaka till 100 m/.test(e.text)).length).toBe(1);
  });
});
