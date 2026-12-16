import { describe, expect, it } from 'vitest';
import { SharedWorld, VOTE, type Environment } from '../src/control/sharedWorld';
import { DT, areaGround } from '../src/sim/simulation';
import { snapshotFor, worldInfo } from '../src/net/snapshot';
import { WorldHost } from '../server/host';
import { PROTOCOL_VERSION } from '../src/net/protocol';

const ENV: Environment = { area: 'westCoast', sea: 'calm', conditions: 'day' };

const names = (w: SharedWorld) => w.players.map((p) => `${p.bot ? 'bot' : 'p'}:${p.name}`);
const bots = (w: SharedWorld) => w.players.filter((p) => p.bot);

function run(w: SharedWorld, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) w.step();
}

describe('bots', () => {
  it('come only while someone plays, give their place to a player, and come back when there is room', () => {
    const w = new SharedWorld(ENV, { bots: 3 });
    expect(w.players).toHaveLength(0);
    w.join('a', 'U Sälen');
    expect(names(w)).toEqual(['p:U Sälen', 'bot:U Gäddan', 'bot:U Gösen', 'bot:U Abborren']);
    // The bots start near the player, each clear of the others.
    for (const b of bots(w)) expect(Math.hypot(b.sim.y[0]! - w.players[0]!.sim.y[0]!, b.sim.y[1]! - w.players[0]!.sim.y[1]!)).toBeLessThan(2000);
    // A world of four with bots in it is not full to a player: the newest bot gives way.
    expect(w.full).toBe(false);
    w.join('b', 'U Valen');
    expect(names(w)).toEqual(['p:U Sälen', 'bot:U Gäddan', 'bot:U Gösen', 'p:U Valen']);
    w.join('c', 'U Torsken');
    w.join('d', 'U Hajen');
    expect(bots(w)).toHaveLength(0);
    expect(w.full).toBe(true);
    expect(w.join('e', 'U Mörten')).toBeNull();
    // A player leaves: a bot comes back; the last player leaves: the bots go too.
    w.leave('d');
    expect(bots(w)).toHaveLength(1);
    expect(w.players[0]!.ctrl.log.some((e) => /har kommit in i området/.test(e.text))).toBe(true);
    for (const id of ['a', 'b', 'c']) w.leave(id);
    expect(w.players).toHaveLength(0);
    // A bot cannot be told to leave by a player's id.
    w.join('a', 'U Sälen');
    w.leave(bots(w)[0]!.id);
    expect(bots(w)).toHaveLength(3);
  });

  it('do not vote, and the votes count only the players', () => {
    const w = new SharedWorld(ENV, { bots: 3 });
    w.join('a', 'U Sälen');
    expect(w.propose(bots(w)[0]!.id, { ...ENV, area: 'fjord' })).not.toBeNull();
    // One player of one: the proposer's yes decides it.
    expect(w.propose('a', { ...ENV, area: 'fjord' })).toBeNull();
    expect(w.vote!.changeAt).not.toBeNull();
    run(w, VOTE.delay + 0.1);
    expect(w.env.area).toBe('fjord');
    // The bots come along to the new environment, near the player, with drivers of their own.
    expect(bots(w)).toHaveLength(3);
    const fjord = areaGround('fjord');
    for (const b of bots(w)) {
      expect(fjord(b.sim.y[0]!, b.sim.y[1]!)).toBeGreaterThan(20);
      expect(b.bot!.sim).toBe(b.sim);
    }
  });

  it('give their first orders the same every time', () => {
    const make = () => {
      const w = new SharedWorld(ENV, { bots: 1 });
      w.join('a', 'U Sälen');
      return w;
    };
    const one = make();
    const two = make();
    // Past the bot's first leg (20 s after it came).
    for (let i = 0; i < Math.round(22 / DT); i++) {
      one.step();
      two.step();
    }
    expect(bots(one)[0]!.ctrl.log.some((e) => e.kind === 'ack' && /knop/.test(e.text))).toBe(true);
    expect(one.players.flatMap((p) => [...p.sim.y])).toEqual(two.players.flatMap((p) => [...p.sim.y]));
  });

  it('are other boats to the players: in the list as bots, and in the server only while someone plays', () => {
    const w = new SharedWorld(ENV, { bots: 2 });
    const a = w.join('a', 'U Sälen')!;
    const info = worldInfo(w, a);
    expect(info.players).toEqual([
      { name: 'U Sälen', you: true },
      { name: 'U Gäddan', you: false, bot: true },
      { name: 'U Gösen', you: false, bot: true },
    ]);
    // Near enough to be seen.
    expect(snapshotFor(w, a).others.map((o) => o.name).sort()).toEqual(['U Gäddan', 'U Gösen']);

    const t = 0;
    const host = new WorldHost({ env: ENV, now: () => t, newKey: () => `k${t}`, bots: 3, newName: (taken) => ['U Sälen', 'U Valen', 'U Gös', 'U Lax', 'U Sik'].find((n) => !taken.has(n))! });
    const sent: string[] = [];
    const r = host.hello(PROTOCOL_VERSION, undefined, (m) => sent.push(m.type));
    expect(r.ok).toBe(true);
    host.receive(r.ok ? r.visitor : '', { type: 'join' });
    // The health counts the players, not the bots; the bots' names are not a player's.
    expect(host.boats).toBe(1);
    expect(host.world.players).toHaveLength(4);
    expect(new Set(host.world.players.map((p) => p.name)).size).toBe(4);
  });
});
