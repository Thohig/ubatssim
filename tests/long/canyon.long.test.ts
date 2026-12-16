import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import type { Order } from '../../src/control/orders';
import { SCENARIOS, ScenarioRunner } from '../scenarios';
import { AREAS } from '../../src/sim/config/areas';
import { Simulation } from '../../src/sim/simulation';
import { canyonAt } from '../../src/sim/terrain';

type Who = 'crew' | 'player';

const S = AREAS.shelf.terrain.params;

function start(who: Who) {
  const sc = SCENARIOS.find((s) => s.id === 'canyon')!;
  const c = new Controller(new Simulation(sc.initial));
  const runner = new ScenarioRunner(sc, c);
  c.crewTakesAll();
  if (who === 'player') c.submit({ kind: 'crew', system: 'all', crew: false }, 'keyboard');
  const send = (o: Order) => c.submit(o, 'keyboard');
  const run = (seconds: number, each?: (i: number) => void, until?: () => boolean) => {
    for (let i = 0; i < seconds * 100; i++) {
      each?.(i);
      c.step();
      runner.update();
      if (runner.status !== 'running' || until?.()) return;
    }
  };
  return { c, runner, send, run };
}

/** Steers for the canyon's centre line `ahead` metres further east, every two seconds. */
const follow = (c: Controller, send: (o: Order) => void, offset = 0, ahead = 160) => (i: number) => {
  if (i % 200 !== 0) return;
  const east = Math.min(4300, c.sim.y[1]! + ahead);
  const aim = canyonAt(east, S)!.centre + offset;
  const b = (Math.atan2(east - c.sim.y[1]!, aim - c.sim.y[0]!) * 180) / Math.PI;
  send({ kind: 'setHeading', heading: Math.round((b + 360) % 360) % 360 });
};

describe.each(['crew', 'player'] as const)('"Kanjonen" (%s)', (who) => {
  it('following the canyon deep reaches the buoy', () => {
    const { c, runner, send, run } = start(who);
    send({ kind: 'setDepth', depth: 215 });
    send({ kind: 'setSpeed', knots: 6 });
    run(2400, follow(c, send));
    expect(runner.message).toMatch(/slutfört/);
    expect(c.sim.telemetry().grounded).toBe(false);
  });

});

/** A fix from the playtest (November 2026) that needs minutes of game time. */
describe('playtest fixes', () => {
  it('Kanjonen without orders: the crew no longer backs into the canyon wall it drifts away from', () => {
    const s = start('crew');
    s.run(700);
    expect(s.runner.status).not.toBe('failed');
    expect(s.c.log.some((e) => /driver mot grundet/.test(e.text))).toBe(true);
  });
});
