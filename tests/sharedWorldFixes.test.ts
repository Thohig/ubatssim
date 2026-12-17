import { describe, expect, it, vi } from 'vitest';
import { BOT } from '../src/control/bot';
import { Patrol } from '../src/control/patrol';
import { SharedWorld } from '../src/control/sharedWorld';
import { DT, areaAcousticGround } from '../src/sim/simulation';
import { World } from '../src/sim/world';

/** Steps the shared world for a time [s]. */
function run(w: SharedWorld, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) w.step();
}

const newShips = (world: World) => world.vessels.filter((v) => v.def.id.startsWith('ny-')).map((v) => v.def.id);

describe('a patrol started late', () => {
  it('counts the clock and the traffic from its start, not from world time 0', () => {
    const world = new World({ acousticGround: areaAcousticGround('westCoast'), t: 10000 });
    const lines: string[] = [];
    const patrol = new Patrol(world, (text) => lines.push(text), 'westCoast', 'day');
    const tick = (t: number) => {
      world.t = t;
      for (let i = 0; i < Math.round(1 / DT); i++) patrol.update();
    };
    for (let s = 0; s < 10; s++) tick(10000 + s);
    expect(patrol.conditions).toBe('day');
    expect(world.night).toBe(false);
    expect(lines).toEqual([]);
    expect(newShips(world)).toEqual([]);
    tick(10000 + 1199);
    expect(newShips(world)).toEqual([]);
    tick(10000 + 1200);
    expect(newShips(world)).toEqual(['ny-0']);
  });

  it('a vote after a long world time gives the light voted for and no burst of ships', () => {
    const w = new SharedWorld({ area: 'westCoast', sea: 'calm', conditions: 'fog' });
    w.world.t = 10000;
    w.join('a', 'A');
    expect(w.propose('a', { area: 'westCoast', sea: 'calm', conditions: 'day' })).toBeNull();
    const before = w.generation;
    run(w, 15);
    expect(w.generation).toBe(before + 1);
    run(w, 5);
    expect(w.conditions).toBe('day');
    expect(w.world.night).toBe(false);
    expect(newShips(w.world)).toEqual([]);
  });
});

describe('bots made late', () => {
  it('give their first leg within seconds, however many bots came before', () => {
    const w = new SharedWorld({ area: 'westCoast', sea: 'calm', conditions: 'day' }, { bots: 3 });
    for (let i = 0; i < 10; i++) {
      w.join('a', 'A');
      w.leave('a');
    }
    w.join('a', 'A');
    const bots = w.players.filter((p) => p.bot);
    expect(bots).toHaveLength(3);
    const ordered = new Set<string>();
    for (const p of bots) {
      const submit = p.ctrl.submit.bind(p.ctrl);
      vi.spyOn(p.ctrl, 'submit').mockImplementation((order, source) => {
        if (order.kind === 'setSpeed' && source === 'assist') ordered.add(p.id);
        submit(order, source);
      });
    }
    run(w, BOT.firstLeg + BOT.firstLegGap * 2 + 2);
    expect(ordered.size).toBe(3);
  });
});
