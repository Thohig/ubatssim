import { describe, expect, it } from 'vitest';
import { NO_POWER } from '../src/control/ascent';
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
});
