// The server's handling of a lost boat and of a page that comes back: the player is always told, 'Gå med igen'
// is never ignored, and a page that reconnects with its key gets its boat back even before the server has
// noticed that the old connection is dead.
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { BOAT_LOST } from '../src/control/plantWatch';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/net/protocol';
import { DT } from '../src/sim/simulation';
import { DEFAULT_LIMITS, startServer, type RunningServer } from '../server/app';
import { CREW_AFTER, CREW_TOOK_OVER, LOST_STAYS, WorldHost } from '../server/host';

const ENV = { area: 'westCoast', sea: 'calm', conditions: 'day' } as const;

function makeHost(clock = { t: 0 }) {
  let k = 0;
  let n = 0;
  return new WorldHost({ env: ENV, now: () => clock.t, newKey: () => `key-${++k}`, newName: () => `U Båt ${++n}` });
}

/** A made-up client: everything the host sends it, kept. */
function client(host: WorldHost, key?: string, close?: () => void) {
  const got: ServerMessage[] = [];
  const send = (m: ServerMessage) => got.push(m);
  const r = host.hello(PROTOCOL_VERSION, key, send, close);
  if (!r.ok) throw new Error(r.text);
  const of = <T extends ServerMessage['type']>(type: T) => got.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  return { id: r.visitor, send, got, of, last: <T extends ServerMessage['type']>(type: T) => of(type).at(-1) };
}

describe('a lost boat', () => {
  it('is reported to a player who was disconnected when it was lost, when they come back', () => {
    const host = makeHost();
    const a = client(host);
    host.receive(a.id, { type: 'join' });
    const key = a.of('welcome')[0]!.key;
    host.step();
    host.drop(a.id);
    host.world.players[0]!.ctrl.addLog(BOAT_LOST, 'error');
    for (let i = 0; i < 2 / DT; i++) host.step();
    const back = client(host, key);
    expect(back.id).toBe(a.id);
    expect(back.of('lost')).toHaveLength(1);
    expect(back.last('lost')!.text).toMatch(/sjönk/);
    // The lost boat is not given back as joined (the page would wait for it for ever).
    expect(back.of('joined')).toHaveLength(0);
    // Told once.
    for (let i = 0; i < 20; i++) host.step();
    expect(back.of('lost')).toHaveLength(1);
  });

  it('is reported also when the player comes back after the boat was taken away', () => {
    const host = makeHost();
    const a = client(host);
    const b = client(host);
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    const key = a.of('welcome')[0]!.key;
    host.step();
    host.drop(a.id);
    host.world.players[0]!.ctrl.addLog(BOAT_LOST, 'error');
    for (let i = 0; i < (LOST_STAYS + 1) / DT; i++) host.step();
    expect(host.boats).toBe(1);
    const back = client(host, key);
    expect(back.id).toBe(a.id);
    expect(back.of('lost')).toHaveLength(1);
    expect(back.of('joined')).toHaveLength(0);
  });

  it('gives way at once when the player joins again within LOST_STAYS', () => {
    const host = makeHost();
    const a = client(host);
    const b = client(host);
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    host.step();
    host.world.players[0]!.ctrl.addLog(BOAT_LOST, 'error');
    host.step();
    expect(a.of('lost')).toHaveLength(1);
    for (let i = 0; i < 2 / DT; i++) host.step();
    host.receive(a.id, { type: 'join' });
    expect(a.of('joined')).toHaveLength(2);
    expect(host.boats).toBe(2);
    expect(host.world.players).toHaveLength(2);
    // The new boat is the player's own and takes orders.
    for (let i = 0; i < 10; i++) host.step();
    expect(a.last('snap')!.own).not.toBeNull();
    host.receive(a.id, { type: 'order', seq: 5, order: { kind: 'ping' } });
    for (let i = 0; i < 10; i++) host.step();
    expect(a.of('log').flatMap((m) => m.entries).some((e) => e.seq === 5)).toBe(true);
    // The old boat is not taken away later with the new one.
    for (let i = 0; i < (LOST_STAYS + 1) / DT; i++) host.step();
    expect(host.boats).toBe(2);
    expect(a.of('lost')).toHaveLength(1);
  });

  it('a join to a boat that is not lost still does nothing', () => {
    const host = makeHost();
    const a = client(host);
    host.receive(a.id, { type: 'join' });
    host.receive(a.id, { type: 'join' });
    expect(a.of('joined')).toHaveLength(1);
    expect(host.boats).toBe(1);
  });
});

describe('a page that comes back before the old connection is found dead', () => {
  it('takes over its visitor and boat with the key, and the old connection is closed', () => {
    const host = makeHost();
    let closed = 0;
    const a = client(host, undefined, () => closed++);
    host.receive(a.id, { type: 'join' });
    const key = a.of('welcome')[0]!.key;
    host.step();
    // No drop yet: the server still holds the old connection.
    const back = client(host, key);
    expect(back.id).toBe(a.id);
    expect(closed).toBe(1);
    expect(back.of('welcome')[0]!.key).toBe(key);
    expect(back.last('joined')).toBeTruthy();
    expect(host.boats).toBe(1);
    expect(host.connections).toBe(1);
    // The old connection's late close does not drop the new one.
    host.drop(a.id, a.send);
    expect(host.connections).toBe(1);
    for (let i = 0; i < 10; i++) host.step();
    expect(back.last('snap')!.own).not.toBeNull();
    // A wrong key is still a new visitor.
    expect(client(host, 'key-wrong').id).not.toBe(a.id);
  });

  it('is told again that the boat was lost, when that went to the dead connection', () => {
    const host = makeHost();
    const a = client(host, undefined, () => {});
    host.receive(a.id, { type: 'join' });
    const key = a.of('welcome')[0]!.key;
    host.step();
    host.world.players[0]!.ctrl.addLog(BOAT_LOST, 'error');
    host.step();
    // Sent to the old connection, which (unknown to the server) was already dead.
    expect(a.of('lost')).toHaveLength(1);
    const back = client(host, key);
    expect(back.id).toBe(a.id);
    expect(back.of('lost')).toHaveLength(1);
    expect(back.of('joined')).toHaveLength(0);
    // Also after the boat was taken away.
    for (let i = 0; i < (LOST_STAYS + 1) / DT; i++) host.step();
    const third = client(host, key);
    expect(third.of('lost')).toHaveLength(1);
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

  const connect = (port: number) =>
    new Promise<{ ws: WebSocket; got: ServerMessage[]; closed: Promise<void>; send: (m: unknown) => void; wait: (type: string) => Promise<ServerMessage> }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ubatssim`, { origin: 'https://thohig.github.io' });
      open.push(ws);
      const got: ServerMessage[] = [];
      const waiting: { type: string; done: (m: ServerMessage) => void }[] = [];
      const closed = new Promise<void>((done) => ws.on('close', () => done()));
      ws.on('message', (d) => {
        const m = JSON.parse(d.toString()) as ServerMessage;
        got.push(m);
        for (const w of waiting.splice(0)) {
          if (m.type === w.type) w.done(m);
          else waiting.push(w);
        }
      });
      ws.on('open', () =>
        resolve({
          ws,
          got,
          closed,
          send: (m) => ws.send(JSON.stringify(m)),
          wait: (type) =>
            new Promise((done) => {
              const m = got.find((x) => x.type === type);
              if (m) done(m);
              else waiting.push({ type, done });
            }),
        }),
      );
      ws.on('error', reject);
    });

  it('a second connection with the key takes the boat over, and the first is closed', async () => {
    server = await startServer({ port: 0, hostname: '127.0.0.1', path: '/ubatssim', origins: ['https://thohig.github.io'], env: ENV, limits: DEFAULT_LIMITS, tickMs: 10 });
    const a = await connect(server.port);
    a.send({ type: 'hello', version: PROTOCOL_VERSION });
    const welcome = (await a.wait('welcome')) as Extract<ServerMessage, { type: 'welcome' }>;
    a.send({ type: 'join' });
    await a.wait('joined');
    const b = await connect(server.port);
    b.send({ type: 'hello', version: PROTOCOL_VERSION, key: welcome.key });
    const again = (await b.wait('welcome')) as Extract<ServerMessage, { type: 'welcome' }>;
    expect(again.key).toBe(welcome.key);
    expect(again.name).toBe(welcome.name);
    await b.wait('joined');
    await a.closed;
    // Give the server's close handler a moment: the boat stays with the new connection.
    await new Promise((r) => setTimeout(r, 50));
    expect(server.host.boats).toBe(1);
    expect(server.host.connections).toBe(1);
    const snaps = b.got.length;
    await new Promise((r) => setTimeout(r, 300));
    const own = b.got.slice(snaps).filter((m): m is Extract<ServerMessage, { type: 'snap' }> => m.type === 'snap');
    expect(own.length).toBeGreaterThan(0);
    expect(own.at(-1)!.own).not.toBeNull();
  });
});

describe('a dropped connection with the boat on hand', () => {
  /** A player in expert mode with the stern planes on hand, 5° down at 12 knots, 60 m down. */
  function handSteered() {
    const clock = { t: 0 };
    let k = 0;
    const host = new WorldHost({ env: { area: 'atlantic', sea: 'calm', conditions: 'day' }, now: () => clock.t, newKey: () => `key-${++k}`, newName: () => 'U Båt' });
    const a = client(host);
    host.receive(a.id, { type: 'join' });
    host.receive(a.id, { type: 'expert', on: true });
    const c = host.world.players[0]!.ctrl;
    const run = (s: number) => {
      for (let i = 0; i < s * 10; i++) {
        clock.t += 100;
        host.advance(0.1);
      }
    };
    host.receive(a.id, { type: 'order', seq: 1, order: { kind: 'setSpeed', knots: 12 } });
    host.receive(a.id, { type: 'order', seq: 2, order: { kind: 'setDepth', depth: 60 } });
    run(240);
    expect(Math.abs(c.sim.kinematics().depth - 60)).toBeLessThan(5);
    host.receive(a.id, { type: 'order', seq: 3, order: { kind: 'planes', angle: 5 } });
    run(1);
    expect(c.duty('depth')).toBe(false);
    return { host, a, c, run, key: a.of('welcome')[0]!.key };
  }

  it('the crew takes over and levels out, and the player is told when they come back', () => {
    const { host, a, c, run, key } = handSteered();
    host.drop(a.id);
    run(CREW_AFTER / 1000 - 1);
    expect(c.duty('depth')).toBe(false);
    run(2);
    expect(Object.values(c.duties()).every(Boolean)).toBe(true);
    const goal = c.setpoints.depth;
    run(53);
    // On hand the same dive had reached 115 m by now, still going down at 19°.
    expect(Math.abs(c.sim.kinematics().depth - goal)).toBeLessThan(8);
    expect(c.sim.kinematics().depth).toBeLessThan(80);
    const back = client(host, key);
    run(1);
    expect(back.of('log').flatMap((m) => m.entries).filter((e) => e.text === CREW_TOOK_OVER)).toHaveLength(1);
    expect(c.options.expert).toBe(true);
  });

  it('a short gap changes nothing, nor does a gap with the crew on everything', () => {
    const { host, a, c, run, key } = handSteered();
    host.drop(a.id);
    run(1);
    const back = client(host, key);
    run(5);
    expect(c.duty('depth')).toBe(false);
    host.receive(back.id, { type: 'order', seq: 4, order: { kind: 'crew', system: 'all', crew: true } });
    run(1);
    host.drop(back.id);
    run(10);
    const again = client(host, key);
    run(1);
    expect(again.of('log').flatMap((m) => m.entries).some((e) => e.text === CREW_TOOK_OVER)).toBe(false);
  });
});
