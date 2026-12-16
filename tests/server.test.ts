// The world's server: the protocol's checks, the drawn names, the host with made-up clients in the same process,
// and the service over WebSocket (Origin, limits, health).
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { BOAT_LOST } from '../src/control/plantWatch';
import { VOTE } from '../src/control/sharedWorld';
import { parseClientMessage, parseOrder, PROTOCOL_VERSION, type ServerMessage, type Snapshot } from '../src/net/protocol';
import { DT } from '../src/sim/simulation';
import { BOATS_PER_IP, DEFAULT_LIMITS, ipKey, startServer, type RunningServer } from '../server/app';
import { LOST_STAYS, NEW_PAGE, OLD_PAGE, SNAP_STEPS, WorldHost } from '../server/host';
import { BOAT_NAMES, randomBoatName } from '../server/names';

const ENV = { area: 'westCoast', sea: 'calm', conditions: 'day' } as const;

describe('the protocol', () => {
  it('lets through only orders with the right fields, and nothing else', () => {
    expect(parseOrder({ kind: 'setDepth', depth: 40 })).toEqual({ kind: 'setDepth', depth: 40 });
    expect(parseOrder({ kind: 'rudder', angle: 10, relative: true })).not.toBeNull();
    expect(parseOrder({ kind: 'rudder', angle: 10 })).not.toBeNull();
    expect(parseOrder({ kind: 'ping' })).toEqual({ kind: 'ping' });
    expect(parseOrder({ kind: 'drain', compartment: null })).not.toBeNull();
    expect(parseOrder({ kind: 'crew', system: 'all', crew: true })).not.toBeNull();
    for (const bad of [
      { kind: 'setDepth', depth: Number.NaN },
      { kind: 'setDepth', depth: 'deep' },
      { kind: 'setDepth' },
      { kind: 'setDepth', depth: 40, extra: 1 },
      { kind: 'setDepth', depth: 1e9 },
      { kind: 'fireTorpedo' },
      { kind: 'mainBallast', action: 'explode', group: 'all' },
      { kind: 'drain', compartment: 'kitchen' },
      { kind: 'crew', system: 'galley', crew: true },
      { kind: '__proto__' },
      null,
      [],
      'setDepth',
    ]) {
      expect(parseOrder(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('checks every message from a client', () => {
    expect(parseClientMessage('{"type":"hello","version":1}')).toEqual({ type: 'hello', version: 1 });
    expect(parseClientMessage('{"type":"join"}')).toEqual({ type: 'join' });
    expect(parseClientMessage('{"type":"order","seq":3,"order":{"kind":"setSpeed","knots":6}}')).toEqual({ type: 'order', seq: 3, order: { kind: 'setSpeed', knots: 6 } });
    expect(parseClientMessage('{"type":"propose","env":{"area":"fjord","sea":"rough","conditions":"night"}}')).not.toBeNull();
    expect(parseClientMessage('{"type":"answer","yes":true}')).toEqual({ type: 'answer', yes: true });
    for (const bad of [
      'not json',
      '{"type":"order","seq":-1,"order":{"kind":"ping"}}',
      '{"type":"order","seq":1.5,"order":{"kind":"ping"}}',
      '{"type":"order","seq":1,"order":{"kind":"ping"},"x":1}',
      '{"type":"propose","env":{"area":"mars","sea":"calm","conditions":"day"}}',
      '{"type":"propose","env":{"area":"fjord","sea":"calm","conditions":"day","x":1}}',
      '{"type":"join","name":"Kapten"}',
      '{"type":"chat","text":"hej"}',
      '{"type":"hello","version":"1"}',
    ]) {
      expect(parseClientMessage(bad), bad).toBeNull();
    }
  });
});

describe('the names', () => {
  it('draws a name no one has, and numbers them when all are taken', () => {
    const taken = new Set<string>();
    for (let i = 0; i < BOAT_NAMES.length; i++) taken.add(randomBoatName(taken, () => 0));
    expect(taken.size).toBe(BOAT_NAMES.length);
    expect(randomBoatName(taken, () => 0)).toBe(`U ${BOAT_NAMES[0]} 2`);
  });
});

/** A made-up client: everything the host sends it, kept. */
function client(host: WorldHost, key?: string) {
  const got: ServerMessage[] = [];
  const r = host.hello(PROTOCOL_VERSION, key, (m) => got.push(m));
  if (!r.ok) throw new Error(r.text);
  const of = <T extends ServerMessage['type']>(type: T) => got.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  return { id: r.visitor, got, of, last: <T extends ServerMessage['type']>(type: T) => of(type).at(-1) };
}

function makeHost(clock = { t: 0 }) {
  let k = 0;
  let n = 0;
  return new WorldHost({ env: ENV, now: () => clock.t, newKey: () => `key-${++k}`, newName: () => `U Båt ${++n}` });
}

describe('the host', () => {
  it('takes four players, and a fifth gets full', () => {
    const host = makeHost();
    const cs = [0, 1, 2, 3, 4].map(() => client(host));
    expect(cs.map((c) => c.of('welcome')[0]!.name)).toEqual(['U Båt 1', 'U Båt 2', 'U Båt 3', 'U Båt 4', 'U Båt 5']);
    for (const c of cs) host.receive(c.id, { type: 'join' });
    for (const c of cs.slice(0, 4)) expect(c.last('joined')).toBeTruthy();
    expect(cs[4]!.last('full')).toBeTruthy();
    expect(cs[4]!.last('joined')).toBeUndefined();
    expect(host.boats).toBe(4);
    // Everyone knows who is in the world, and which is themselves.
    const players = cs[0]!.last('world')!.players;
    expect(players.map((p) => p.name)).toEqual(['U Båt 1', 'U Båt 2', 'U Båt 3', 'U Båt 4']);
    expect(players.filter((p) => p.you).map((p) => p.name)).toEqual(['U Båt 1']);
    // The fifth can join when one leaves.
    host.receive(cs[1]!.id, { type: 'leave' });
    host.receive(cs[4]!.id, { type: 'join' });
    expect(cs[4]!.last('joined')).toBeTruthy();
  });

  it('acknowledges each order with its seq, and sends snapshots ten times a second', () => {
    const host = makeHost();
    const a = client(host);
    const b = client(host);
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    host.receive(a.id, { type: 'order', seq: 7, order: { kind: 'setSpeed', knots: 6 } });
    host.receive(a.id, { type: 'order', seq: 8, order: { kind: 'setDepth', depth: 9999 } });
    host.receive(a.id, { type: 'order', seq: 9, order: { kind: 'periscope', up: true } });
    for (let i = 0; i < SNAP_STEPS * 10; i++) host.step();
    const lines = a.of('log').flatMap((m) => m.entries);
    const acked = lines.filter((e) => e.seq !== undefined);
    expect(acked.map((e) => e.seq)).toEqual([7, 8, 9]);
    expect(acked.map((e) => e.kind)).toEqual(['ack', 'ack', 'ack']);
    // The other player's log has none of it.
    expect(b.of('log').flatMap((m) => m.entries).some((e) => e.seq !== undefined)).toBe(false);
    const snaps = a.of('snap');
    expect(snaps).toHaveLength(10);
    const s = snaps.at(-1)!;
    expect(s.t).toBeCloseTo(SNAP_STEPS * 10 * DT, 6);
    expect(s.own!.setpoints.speed).toBeGreaterThan(0);
    expect(s.own!.plan.text.length).toBeGreaterThan(0);
    // The other boat lies on the surface a few hundred metres away: seen, with its name.
    expect(s.others.map((o) => o.name)).toEqual(['U Båt 2']);
    // A snapshot is a few kilobytes.
    const bytes = JSON.stringify(s).length;
    expect(bytes).toBeLessThan(8000);
  });

  it('keeps a dropped boat for a minute, gives it back with the key, and takes it away after', () => {
    const clock = { t: 0 };
    const host = makeHost(clock);
    const a = client(host);
    const b = client(host);
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    const key = a.of('welcome')[0]!.key;
    host.drop(a.id);
    clock.t = 30_000;
    host.advance(1);
    expect(host.boats).toBe(2);
    expect(host.connections).toBe(1);
    // A wrong key is a new visitor; the right one is the same boat.
    const stranger = client(host, 'key-wrong');
    expect(stranger.of('welcome')[0]!.name).not.toBe('U Båt 1');
    const back = client(host, key);
    expect(back.id).toBe(a.id);
    expect(back.of('welcome')[0]!.name).toBe('U Båt 1');
    expect(back.last('joined')).toBeTruthy();
    // Gone too long: the boat goes, and the others are told.
    host.drop(a.id);
    clock.t = 30_000 + 61_000;
    host.advance(DT);
    expect(host.boats).toBe(1);
    expect(b.last('world')!.players.map((p) => p.name)).toEqual(['U Båt 2']);
    expect(client(host, key).of('welcome')[0]!.name).not.toBe('U Båt 1');
  });

  it('a visitor without a boat goes at once, and nothing steps without players', () => {
    const host = makeHost();
    const a = client(host);
    expect(host.advance(1)).toBe(0);
    host.drop(a.id);
    expect(host.known(a.id)).toBe(false);
  });

  it('refuses a page of another protocol version', () => {
    const host = makeHost();
    expect(host.hello(PROTOCOL_VERSION - 1, undefined, () => {})).toEqual({ ok: false, text: OLD_PAGE });
    expect(host.hello(PROTOCOL_VERSION + 1, undefined, () => {})).toEqual({ ok: false, text: NEW_PAGE });
  });

  it('tells a player whose boat is lost, takes the boat away after a while, and lets them join again', () => {
    const host = makeHost();
    const a = client(host);
    const b = client(host);
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    host.step();
    host.world.players[0]!.ctrl.addLog(BOAT_LOST, 'error');
    host.step();
    expect(a.of('lost')).toHaveLength(1);
    expect(a.last('lost')!.text).toMatch(/sjönk/);
    // Orders to a lost boat are not taken.
    host.receive(a.id, { type: 'order', seq: 1, order: { kind: 'ping' } });
    for (let i = 0; i < LOST_STAYS / DT + 1; i++) host.step();
    expect(a.of('lost')).toHaveLength(1);
    expect(host.boats).toBe(1);
    expect(a.of('log').flatMap((m) => m.entries).some((e) => e.seq === 1)).toBe(false);
    expect(a.last('snap')!.own).toBeNull();
    host.receive(a.id, { type: 'join' });
    expect(host.boats).toBe(2);
    expect(a.of('joined')).toHaveLength(2);
  });

  it('carries the vote: the proposal to all, the change for all, and the new world', () => {
    const host = makeHost();
    const cs = [0, 1, 2].map(() => client(host));
    for (const c of cs) host.receive(c.id, { type: 'join' });
    host.receive(cs[0]!.id, { type: 'propose', env: { area: 'fjord', sea: 'calm', conditions: 'night' } });
    expect(cs[2]!.last('vote')!.vote).toMatchObject({ by: 'U Båt 1', yes: 1, no: 0, youAnswered: false, changeAt: null });
    expect(cs[0]!.last('vote')!.vote!.youAnswered).toBe(true);
    // A second proposal is refused with a reason.
    host.receive(cs[1]!.id, { type: 'propose', env: { area: 'baltic', sea: 'calm', conditions: 'day' } });
    expect(cs[1]!.last('error')!.text).toMatch(/redan ett förslag/);
    host.receive(cs[1]!.id, { type: 'answer', yes: true });
    expect(cs[2]!.last('vote')!.vote!.changeAt).not.toBeNull();
    for (let i = 0; i < (VOTE.delay + 1) / DT; i++) host.step();
    for (const c of cs) {
      const w = c.last('world')!;
      expect(w.generation).toBe(1);
      expect(w.env).toEqual({ area: 'fjord', sea: 'calm', conditions: 'night' });
      expect(c.last('vote')!.vote).toBeNull();
    }
    // The new boats are listened to: an order is acknowledged.
    host.receive(cs[2]!.id, { type: 'order', seq: 42, order: { kind: 'ping' } });
    for (let i = 0; i < SNAP_STEPS; i++) host.step();
    expect(cs[2]!.of('log').flatMap((m) => m.entries).some((e) => e.seq === 42)).toBe(true);
    expect(cs[2]!.last('snap')!.conditions).toBe('night');
  });

  it('shows another boat under the water only close by', () => {
    const host = makeHost();
    const a = client(host);
    const b = client(host);
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    host.step();
    const [pa, pb] = host.world.players;
    expect(pa && pb).toBeTruthy();
    // Under the water, 400 m off: not seen; 200 m off: seen.
    const put = (north: number, depth: number) => {
      const y = pb!.sim.y.slice();
      y[0] = pa!.sim.y[0]! + north;
      y[1] = pa!.sim.y[1]!;
      y[2] = depth;
      pb!.sim.y = y;
    };
    put(400, 30);
    host.flush();
    expect(a.last('snap')!.others).toHaveLength(0);
    put(200, 30);
    host.flush();
    expect(a.last('snap')!.others).toHaveLength(1);
  });
});

describe('the service', () => {
  let server: RunningServer | null = null;
  const open: WebSocket[] = [];
  afterEach(async () => {
    for (const ws of open.splice(0)) ws.terminate();
    await server?.close();
    server = null;
  });

  const start = async (limits = DEFAULT_LIMITS) => {
    server = await startServer({ port: 0, hostname: '127.0.0.1', path: '/ubatssim', origins: ['https://thohig.github.io'], env: ENV, limits, tickMs: 10 });
    return server;
  };

  /** A WebSocket client that keeps what it gets. */
  const connect = (port: number, origin = 'https://thohig.github.io') =>
    new Promise<{ ws: WebSocket; got: ServerMessage[]; send: (m: unknown) => void; wait: (type: string, n?: number) => Promise<ServerMessage> }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ubatssim`, { origin });
      open.push(ws);
      const got: ServerMessage[] = [];
      const waiting: { type: string; n: number; done: (m: ServerMessage) => void }[] = [];
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMessage;
        got.push(m);
        for (const w of waiting.splice(0)) {
          const of = got.filter((x) => x.type === w.type);
          if (of.length >= w.n) w.done(of[w.n - 1]!);
          else waiting.push(w);
        }
      });
      ws.on('open', () =>
        resolve({
          ws,
          got,
          send: (m) => ws.send(JSON.stringify(m)),
          wait: (type, n = 1) =>
            new Promise((done) => {
              const of = got.filter((x) => x.type === type);
              if (of.length >= n) done(of[n - 1]!);
              else waiting.push({ type, n, done });
            }),
        }),
      );
      ws.on('unexpected-response', (_req, res) => reject(new Error(String(res.statusCode))));
      ws.on('error', reject);
    });

  it('answers the health without changing anything, "rum":0 when nobody plays', async () => {
    const s = await start();
    const r = await fetch(`http://127.0.0.1:${s.port}/ubatssim/halsa`);
    expect(await r.json()).toEqual({ ok: true, rum: 0, anslutningar: 0 });
    const c = await connect(s.port);
    c.send({ type: 'hello', version: PROTOCOL_VERSION });
    await c.wait('welcome');
    c.send({ type: 'join' });
    await c.wait('joined');
    const r2 = await fetch(`http://127.0.0.1:${s.port}/ubatssim/halsa`);
    expect(await r2.json()).toEqual({ ok: true, rum: 1, anslutningar: 1 });
  });

  it('refuses another Origin', async () => {
    const s = await start();
    await expect(connect(s.port, 'https://example.com')).rejects.toThrow('403');
  });

  it('plays over WebSocket: welcome, world, join, an acknowledged order and snapshots', async () => {
    const s = await start();
    const c = await connect(s.port);
    c.send({ type: 'hello', version: PROTOCOL_VERSION });
    const welcome = await c.wait('welcome');
    expect(welcome.type === 'welcome' && welcome.name.startsWith('U ')).toBe(true);
    await c.wait('world');
    c.send({ type: 'join' });
    await c.wait('joined');
    c.send({ type: 'order', seq: 5, order: { kind: 'setSpeed', knots: 4 } });
    const snap = (await c.wait('snap', 3)) as Snapshot;
    expect(snap.own).not.toBeNull();
    const log = c.got.flatMap((m) => (m.type === 'log' ? m.entries : []));
    expect(log.some((e) => e.seq === 5)).toBe(true);
    // A message the server does not understand gets an error, not a closed connection.
    c.send({ type: 'chat', text: 'hej' });
    const err = await c.wait('error');
    expect(err.type === 'error' && err.text).toBeTruthy();
    expect(c.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('lets one address have at most two boats, and four players in all', async () => {
    const s = await start({ ...DEFAULT_LIMITS, perIp: 10 });
    const cs = [];
    for (let i = 0; i < 3; i++) {
      const c = await connect(s.port);
      c.send({ type: 'hello', version: PROTOCOL_VERSION });
      await c.wait('welcome');
      c.send({ type: 'join' });
      cs.push(c);
    }
    await cs[0]!.wait('joined');
    await cs[1]!.wait('joined');
    const err = await cs[2]!.wait('error');
    expect(err.type === 'error' && err.text).toBe(BOATS_PER_IP);
    expect(s.host.boats).toBe(2);
  });

  it('four players and a fifth that gets full, over the network', async () => {
    const s = await start({ ...DEFAULT_LIMITS, perIp: 10, boatsPerIp: 10 });
    const cs = [];
    for (let i = 0; i < 5; i++) {
      const c = await connect(s.port);
      c.send({ type: 'hello', version: PROTOCOL_VERSION });
      await c.wait('welcome');
      c.send({ type: 'join' });
      cs.push(c);
    }
    for (const c of cs.slice(0, 4)) await c.wait('joined');
    await cs[4]!.wait('full');
    // Every boat's snapshots come, and each sees the others' names in the world.
    for (const c of cs.slice(0, 4)) await c.wait('snap', 2);
    const names = cs.map((c) => (c.got.find((m) => m.type === 'welcome') as { name: string }).name);
    expect(new Set(names).size).toBe(5);
    expect(s.host.boats).toBe(4);
  });

  it('gives the boat back to a connection that comes back with the key', async () => {
    const s = await start();
    const a = await connect(s.port);
    a.send({ type: 'hello', version: PROTOCOL_VERSION });
    const w = (await a.wait('welcome')) as { name: string; key: string };
    a.send({ type: 'join' });
    await a.wait('joined');
    s.dropConnections();
    await new Promise((r) => setTimeout(r, 50));
    expect(s.host.boats).toBe(1);
    const b = await connect(s.port);
    b.send({ type: 'hello', version: PROTOCOL_VERSION, key: w.key });
    const w2 = (await b.wait('welcome')) as { name: string };
    expect(w2.name).toBe(w.name);
    await b.wait('joined');
    expect(s.host.boats).toBe(1);
  });

  it('keys the limits per IPv4 address and per IPv6 /64', () => {
    expect(ipKey('::ffff:10.0.0.1')).toBe('10.0.0.1');
    expect(ipKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64');
    expect(ipKey('2001:db8:1:2:bbbb::9')).toBe('2001:db8:1:2::/64');
  });
});
