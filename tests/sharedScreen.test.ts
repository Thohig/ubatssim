// The shared screen on the server (docs/multiplayer.md, "Delad skärm"): a code for each place, the pairing from
// any network, at most two boats, exactly the player's own snapshots to the screen, the view passed on, and the screen
// not counted as a player.
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { parseClientMessage, parseCode, PROTOCOL_VERSION, type ServerMessage, type Snapshot, type ViewInfo } from '../src/net/protocol';
import { DEFAULT_LIMITS, PAIRS_PER_IP, startServer, type RunningServer } from '../server/app';
import { NO_SCREEN, PAIR_NO_BOAT, SNAP_STEPS, WorldHost } from '../server/host';

const ENV = { area: 'westCoast', sea: 'calm', conditions: 'day' } as const;

const VIEW: ViewInfo = {
  mode: 'periscope',
  bridgeYaw: 0,
  bridgePitch: 0,
  periscopeBearing: 1.2,
  zoom: 1,
  station: 0,
  controlYaw: 0,
  controlPitch: 0,
  controlX: 0,
  controlY: 0,
  controlZ: 0,
  cutPlan: 'clear',
  cutYaw: 0,
  cutPitch: 0,
  cutZoom: 1,
  cutPan: 0,
  orbitYaw: 0.5,
  orbitPitch: 0.2,
  orbitDist: 80,
};

describe('the protocol of the shared screen', () => {
  it('checks the screen, the pairing, the view and the code', () => {
    expect(parseClientMessage('{"type":"screen","version":1}')).toEqual({ type: 'screen', version: 1 });
    expect(parseClientMessage('{"type":"pair","code":"k7qmh4"}')).toEqual({ type: 'pair', code: 'K7QMH4' });
    expect(parseClientMessage('{"type":"unpair"}')).toEqual({ type: 'unpair' });
    expect(parseClientMessage(JSON.stringify({ type: 'view', view: VIEW }))).toEqual({ type: 'view', view: VIEW });
    for (const bad of [
      '{"type":"screen"}',
      '{"type":"screen","version":1,"slots":4}',
      '{"type":"pair","code":"K7QM"}',
      '{"type":"pair","code":"K7QMH4X"}',
      // O, 0, I and 1 are left out: they are easily mistaken for one another.
      '{"type":"pair","code":"K0QMH4"}',
      '{"type":"pair","code":123456}',
      JSON.stringify({ type: 'view', view: { ...VIEW, mode: 'map' } }),
      JSON.stringify({ type: 'view', view: { ...VIEW, zoom: Number.NaN } }),
      JSON.stringify({ type: 'view', view: { ...VIEW, extra: 1 } }),
      JSON.stringify({ type: 'view', view: { ...VIEW, cutPlan: 'front' } }),
      '{"type":"unpair","code":"K7QMH4"}',
    ]) {
      expect(parseClientMessage(bad), bad).toBeNull();
    }
    expect(parseCode(' k7qmh4 ')).toBe('K7QMH4');
  });
});

/** A made-up player. */
function player(host: WorldHost) {
  const got: ServerMessage[] = [];
  const r = host.hello(PROTOCOL_VERSION, undefined, (m) => got.push(m));
  if (!r.ok) throw new Error(r.text);
  const of = <T extends ServerMessage['type']>(type: T) => got.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  return { id: r.visitor, got, of, last: <T extends ServerMessage['type']>(type: T) => of(type).at(-1) };
}

/** A made-up shared screen. `code(slot)` is that place's code now ('' with a player there). */
function screen(host: WorldHost) {
  const got: ServerMessage[] = [];
  const r = host.openScreen(PROTOCOL_VERSION, (m) => got.push(m));
  if (!r.ok) throw new Error(r.text);
  const of = <T extends ServerMessage['type']>(type: T) => got.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  const code = (slot: 0 | 1) => of('screenCode').at(-1)!.codes[slot];
  return { id: r.screen, got, of, last: <T extends ServerMessage['type']>(type: T) => of(type).at(-1), code };
}

function makeHost(clock = { t: 0 }) {
  let k = 0;
  let n = 0;
  let c = 0;
  const codes = ['K7QMH4', 'H4RTB2', 'B2XYP9', 'P9WDM3', 'M3NCK7', 'RT5WQ8'];
  return new WorldHost({ env: ENV, now: () => clock.t, newKey: () => `key-${++k}`, newName: () => `U Båt ${++n}`, newCode: () => codes[c++ % codes.length]! });
}

describe('the shared screen on the host', () => {
  it('gets a code for each place and the world, and is no player', () => {
    const host = makeHost();
    const s = screen(host);
    expect(s.last('screenCode')).toEqual({ type: 'screenCode', codes: ['K7QMH4', 'H4RTB2'] });
    expect(s.last('world')).toBeTruthy();
    expect(host.boats).toBe(0);
    expect(host.connections).toBe(0);
    expect(host.screenCount).toBe(1);
    // A screen alone does not make the world go.
    expect(host.advance(1)).toBe(0);
  });

  it('gives each phone the place of the code it scanned, from any network, and refuses a used code and no boat', () => {
    const host = makeHost();
    const s = screen(host);
    const [a, b, c, d] = [player(host), player(host), player(host), player(host)];
    const [first, second] = [s.code(0), s.code(1)];
    expect(host.pair(a.id, first)).toBe(PAIR_NO_BOAT);
    for (const p of [a, b, c, d]) host.receive(p.id, { type: 'join' });
    expect(host.pair(a.id, 'ZZZZZZ')).toBe(NO_SCREEN);
    expect(a.last('error')!.text).toBe(NO_SCREEN);
    // The second half's code first: that half.
    expect(host.pair(b.id, second)).toBeNull();
    expect(b.last('paired')).toEqual({ type: 'paired', slot: 1 });
    expect(s.of('screenBoat').at(-1)).toEqual({ type: 'screenBoat', slot: 1, name: 'U Båt 2', boat: true });
    expect(s.last('screenCode')!.codes).toEqual([first, '']);
    // The same phone with the same code again: the same place.
    expect(host.pair(b.id, second)).toBeNull();
    expect(b.last('paired')).toEqual({ type: 'paired', slot: 1 });
    // A taken place's code pairs no one else.
    expect(host.pair(c.id, second)).toBe(NO_SCREEN);
    expect(host.pair(a.id, first)).toBeNull();
    expect(a.last('paired')).toEqual({ type: 'paired', slot: 0 });
    // A full screen shows no code.
    expect(s.last('screenCode')!.codes).toEqual(['', '']);
    expect(host.pair(c.id, first)).toBe(NO_SCREEN);
    expect(host.boats).toBe(4);
    // A place given up gets a new code: the old one may have been seen by anyone.
    host.receive(b.id, { type: 'unpair' });
    expect(b.last('unpaired')).toBeTruthy();
    expect(s.of('screenBoat').at(-1)).toEqual({ type: 'screenBoat', slot: 1, name: null, boat: false });
    const next = s.code(1);
    expect(next).not.toBe('');
    expect(next).not.toBe(second);
    expect(host.pair(c.id, second)).toBe(NO_SCREEN);
    expect(host.pair(c.id, next)).toBeNull();
    expect(c.last('paired')).toEqual({ type: 'paired', slot: 1 });
    expect(host.pair(d.id, next)).toBe(NO_SCREEN);
  });

  it('moves a phone to another screen with that screen’s code', () => {
    const host = makeHost();
    const s = screen(host);
    const a = player(host);
    host.receive(a.id, { type: 'join' });
    host.pair(a.id, s.code(0));
    const other = screen(host);
    expect(host.pair(a.id, other.code(0))).toBeNull();
    expect(a.last('paired')).toEqual({ type: 'paired', slot: 0 });
    expect(s.of('screenBoat').at(-1)).toEqual({ type: 'screenBoat', slot: 0, name: null, boat: false });
    expect(s.code(0)).not.toBe('');
  });

  it('gives the screen exactly the player’s own snapshots, with the place', () => {
    const host = makeHost();
    const s = screen(host);
    const [a, b] = [player(host), player(host)];
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    host.pair(a.id, s.code(0));
    host.pair(b.id, s.code(1));
    host.receive(a.id, { type: 'order', seq: 1, order: { kind: 'setSpeed', knots: 6 } });
    for (let i = 0; i < SNAP_STEPS * 3; i++) host.step();
    const own = (p: typeof a) => p.of('snap').at(-1)!;
    const shown = (slot: 0 | 1) => s.of('snap').filter((m) => m.slot === slot).at(-1)!;
    for (const [p, slot] of [[a, 0], [b, 1]] as const) {
      const { slot: at, ...rest } = shown(slot);
      expect(at).toBe(slot);
      expect(rest).toEqual(own(p));
    }
    // The log too: the acknowledgement of the order, without its own `seq` mattering to the screen.
    const lines = s.of('log').filter((m) => m.slot === 0).flatMap((m) => m.entries.map((e) => e.text));
    expect(lines.some((t) => /6 knop/.test(t))).toBe(true);
    expect(s.of('log').filter((m) => m.slot === 1).flatMap((m) => m.entries.map((e) => e.text)).some((t) => /6 knop/.test(t))).toBe(false);
  });

  it('passes the view on to the screen, and nothing from a phone without a screen', () => {
    const host = makeHost();
    const s = screen(host);
    const [a, b] = [player(host), player(host)];
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    host.receive(b.id, { type: 'view', view: VIEW });
    expect(s.of('view')).toHaveLength(0);
    host.pair(a.id, s.code(0));
    host.receive(a.id, { type: 'view', view: VIEW });
    expect(s.last('view')).toEqual({ type: 'view', slot: 0, view: VIEW });
  });

  it('keeps a free place’s code while the screen is there', () => {
    const clock = { t: 0 };
    const host = makeHost(clock);
    const s = screen(host);
    const a = player(host);
    host.receive(a.id, { type: 'join' });
    const code = s.code(0);
    clock.t = 30 * 60_000;
    host.advance(0.01);
    expect(s.code(0)).toBe(code);
    expect(host.pair(a.id, code)).toBeNull();
  });

  it('tells the phones when the screen goes, and the screen when a player goes', () => {
    const clock = { t: 0 };
    const host = makeHost(clock);
    const s = screen(host);
    const [a, b] = [player(host), player(host)];
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    host.pair(a.id, s.code(0));
    host.pair(b.id, s.code(1));
    // Leaving the world: the place stays the player's, without a boat.
    host.receive(a.id, { type: 'leave' });
    expect(s.of('screenBoat').at(-1)).toEqual({ type: 'screenBoat', slot: 0, name: 'U Båt 1', boat: false });
    host.receive(a.id, { type: 'join' });
    expect(s.of('screenBoat').at(-1)).toEqual({ type: 'screenBoat', slot: 0, name: 'U Båt 1', boat: true });
    // A connection that drops for good: the place is free after the minute.
    host.drop(b.id);
    clock.t = 61_000;
    host.advance(0.01);
    expect(s.of('screenBoat').at(-1)).toEqual({ type: 'screenBoat', slot: 1, name: null, boat: false });
    host.closeScreen(s.id);
    expect(a.last('unpaired')).toBeTruthy();
    expect(host.screenCount).toBe(0);
    // The boat goes on as before.
    expect(host.hasBoat(a.id)).toBe(true);
  });

  it('tells a phone that comes back with its key that it is still on the screen', () => {
    const host = makeHost();
    const s = screen(host);
    const a = player(host);
    host.receive(a.id, { type: 'join' });
    host.pair(a.id, s.code(0));
    host.drop(a.id);
    const got: ServerMessage[] = [];
    host.hello(PROTOCOL_VERSION, 'key-1', (m) => got.push(m));
    expect(got.find((m) => m.type === 'paired')).toEqual({ type: 'paired', slot: 0 });
  });
});

describe('the shared screen over WebSocket', () => {
  let server: RunningServer | null = null;
  const open: WebSocket[] = [];
  afterEach(async () => {
    for (const ws of open.splice(0)) ws.terminate();
    await server?.close();
    server = null;
  });

  const connect = (port: number) =>
    new Promise<{ ws: WebSocket; got: ServerMessage[]; send: (m: unknown) => void; wait: (type: string, n?: number) => Promise<ServerMessage> }>((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ubatssim`, { origin: 'https://thohig.github.io' });
      open.push(ws);
      const got: ServerMessage[] = [];
      const waiting: { type: string; n: number; done: (m: ServerMessage) => void }[] = [];
      ws.on('message', (d) => {
        got.push(JSON.parse(d.toString()) as ServerMessage);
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
      ws.on('error', reject);
    });

  it('pairs a phone with a screen and sends the screen its snapshots; the health counts no screen', async () => {
    server = await startServer({ port: 0, hostname: '127.0.0.1', path: '/ubatssim', origins: ['https://thohig.github.io'], env: ENV, limits: { ...DEFAULT_LIMITS, pairsPerMin: 3 }, tickMs: 10 });
    const sc = await connect(server.port);
    sc.send({ type: 'screen', version: PROTOCOL_VERSION });
    const code = await sc.wait('screenCode');
    const phone = await connect(server.port);
    phone.send({ type: 'hello', version: PROTOCOL_VERSION });
    await phone.wait('welcome');
    phone.send({ type: 'join' });
    await phone.wait('joined');
    phone.send({ type: 'pair', code: code.type === 'screenCode' ? code.codes[0].toLowerCase() : '' });
    expect(await phone.wait('paired')).toEqual({ type: 'paired', slot: 0 });
    const snap = (await sc.wait('snap', 2)) as Snapshot;
    expect(snap.slot).toBe(0);
    expect(snap.own).not.toBeNull();
    const health = await (await fetch(`http://127.0.0.1:${server.port}/ubatssim/halsa`)).json();
    expect(health).toEqual({ ok: true, rum: 1, anslutningar: 1 });
    // A screen sends nothing after its first message.
    sc.send({ type: 'join' });
    await sc.wait('error');
    // Guessing codes: a few tries a minute.
    for (let i = 0; i < 3; i++) phone.send({ type: 'pair', code: 'ZZZZZZ' });
    const errs = async () => phone.got.filter((m) => m.type === 'error').map((m) => (m.type === 'error' ? m.text : ''));
    await phone.wait('error', 3);
    expect(await errs()).toContain(PAIRS_PER_IP);
  });

  it('tells the phone when the screen closes', async () => {
    server = await startServer({ port: 0, hostname: '127.0.0.1', path: '/ubatssim', origins: ['https://thohig.github.io'], env: ENV, limits: DEFAULT_LIMITS, tickMs: 10 });
    const sc = await connect(server.port);
    sc.send({ type: 'screen', version: PROTOCOL_VERSION });
    const code = await sc.wait('screenCode');
    const phone = await connect(server.port);
    phone.send({ type: 'hello', version: PROTOCOL_VERSION });
    phone.send({ type: 'join' });
    await phone.wait('joined');
    phone.send({ type: 'pair', code: code.type === 'screenCode' ? code.codes[0] : '' });
    await phone.wait('paired');
    sc.ws.close();
    await phone.wait('unpaired');
  });
});
