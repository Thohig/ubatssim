// The page's side of the shared world: the connection, the mirror built from the snapshots, the orders going to
// the server, the drawn state between the snapshots, and connecting again. The server is a `WorldHost` in the same
// process behind a made-up WebSocket.
import { describe, expect, it } from 'vitest';
import { AREA_INFO } from '../src/control/areas';
import { RemoteGame, serverUrl, NO_SERVER, type WebSocketLike } from '../src/game/remoteGame';
import { nlerp, type RemoteSession } from '../src/net/mirror';
import { parseClientMessage, type ServerMessage } from '../src/net/protocol';
import { DT } from '../src/sim/simulation';
import { WorldHost } from '../server/host';
import { audioInput, effectsInput, overlayState } from '../src/game/wiring';

const ENV = { area: 'westCoast', sea: 'calm', conditions: 'day' } as const;

/** A WorldHost behind made-up WebSockets, with a clock the test moves. */
function bench() {
  const clock = { t: 0 };
  let k = 0;
  let n = 0;
  const host = new WorldHost({ env: ENV, now: () => clock.t * 1000, newKey: () => `key-${++k}`, newName: () => `U Båt ${++n}` });
  const sockets: FakeSocket[] = [];
  class FakeSocket implements WebSocketLike {
    readyState = 0;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    visitor: string | null = null;
    constructor() {
      sockets.push(this);
      queueMicrotask(() => {
        this.readyState = 1;
        this.onopen?.();
      });
    }
    send(data: string): void {
      const m = parseClientMessage(data);
      if (!m) throw new Error(`bad message ${data}`);
      if (m.type === 'hello') {
        const r = host.hello(m.version, m.key, (out: ServerMessage) => {
          // As over a network: after the call that sent it has returned.
          const data = JSON.stringify(out);
          queueMicrotask(() => {
            if (this.readyState === 1) this.onmessage?.({ data });
          });
        });
        if (r.ok) this.visitor = r.visitor;
        return;
      }
      if (this.visitor) host.receive(this.visitor, m);
    }
    close(): void {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      if (this.visitor) host.drop(this.visitor);
      this.onclose?.();
    }
  }
  /** Steps the world `seconds` and moves the clock with it. */
  /** Steps the world `seconds`, the clock with it, and lets the messages arrive after each snapshot. */
  const run = async (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      host.step();
      clock.t += DT;
      if (i % 10 === 9) await Promise.resolve();
    }
    await new Promise((r) => setTimeout(r, 0));
  };
  return { host, clock, sockets, run, connect: () => new FakeSocket() };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

function player(b: ReturnType<typeof bench>) {
  const events: string[] = [];
  let session: RemoteSession | null = null;
  const game = new RemoteGame(
    'ws://test',
    {
      ready: (s) => {
        session = s;
        events.push('ready');
      },
      full: () => events.push('full'),
      lost: (t) => events.push(`lost ${t}`),
      changed: () => events.push('changed'),
      failed: (t) => events.push(`failed ${t}`),
      reconnecting: (on) => events.push(`reconnecting ${on}`),
    },
    () => b.connect(),
    () => b.clock.t,
  );
  return { game, events, session: () => session };
}

describe('the page in the shared world', () => {
  it('joins, shows its boat as the server has it, and its orders are carried out and acknowledged', async () => {
    const b = bench();
    const p = player(b);
    await settle();
    expect(p.game.name).toBe('U Båt 1');
    await b.run(0.2);
    expect(p.events).toContain('ready');
    const s = p.session()!;
    const server = b.host.world.players[0]!;
    // The instruments read the server's telemetry, the view the same place.
    expect(s.sim.telemetry().t).toBeCloseTo(server.sim.t, 1);
    expect(s.ctrl.duties()).toEqual(server.ctrl.duties());
    s.ctrl.submit({ kind: 'setSpeed', knots: 6 });
    expect(s.ctrl.queue.length).toBe(1);
    s.ctrl.submit({ kind: 'periscope', up: true });
    await b.run(12);
    expect(s.ctrl.queue.length).toBe(0);
    expect(server.ctrl.setpoints.speed).toBe(6);
    expect(s.ctrl.setpoints.speed).toBe(6);
    expect(s.ctrl.log.some((e) => e.kind === 'ack' && /6 knop/.test(e.text))).toBe(true);
    // The start line came before the first snapshot and is not lost.
    expect(s.ctrl.log.map((e) => e.text)).toContain(AREA_INFO.westCoast.starts[0]!.text);
    expect(s.sim.commands.periscopeUp).toBe(true);
    // Drawn behind the newest snapshot, between two of them, close to the server's boat.
    p.game.frame();
    expect(s.sim.t).toBeLessThan(server.sim.t);
    expect(server.sim.t - s.sim.t).toBeLessThan(0.3);
    expect(Math.hypot(s.sim.y[0]! - server.sim.y[0]!, s.sim.y[1]! - server.sim.y[1]!)).toBeLessThan(1);
    // What the sound, the effects and the periscope's overlay take of a session works on the mirror.
    expect(audioInput(s, 'external', false).t.u).toBeGreaterThan(0);
    expect(effectsInput(s).position[0]).toBeCloseTo(s.sim.y[0]!, 6);
    expect(overlayState(s, { mode: 'periscope', relative: 0, zoom: 1, fov: 40 }).waypointBearing).not.toBeNull();
  });

  it('sees another boat, hears it on the sonar, and expert mode goes to the server', async () => {
    const b = bench();
    const a = player(b);
    const c = player(b);
    await settle();
    await b.run(25);
    const s = a.session()!;
    expect(s.others.map((o) => o.id)).toHaveLength(1);
    expect(s.ctrl.sonar.history.length).toBeGreaterThan(10);
    expect(b.host.world.players[0]!.ctrl.options.expert).toBe(false);
    a.game.setExpert(true);
    await b.run(0.2);
    expect(b.host.world.players[0]!.ctrl.options.expert).toBe(true);
    expect(s.ctrl.options.expert).toBe(true);
    expect(c.session()!.ctrl.options.expert).toBe(false);
  });

  it('comes back with the key after a dropped connection, to the same boat', async () => {
    const b = bench();
    const p = player(b);
    await settle();
    await b.run(0.5);
    b.sockets[0]!.close();
    expect(p.events).toContain('reconnecting true');
    await new Promise((r) => setTimeout(r, 2100));
    await settle();
    expect(p.events).toContain('reconnecting false');
    expect(b.host.boats).toBe(1);
    expect(p.game.name).toBe('U Båt 1');
  });

  it('a fifth gets full, and a page without a server is told so', async () => {
    const b = bench();
    const ps = [0, 1, 2, 3, 4].map(() => player(b));
    await settle();
    expect(ps[4]!.events).toContain('full');
    const failed: string[] = [];
    new RemoteGame(
      'ws://nowhere',
      { ready: () => {}, full: () => {}, lost: () => {}, changed: () => {}, failed: (t) => failed.push(t), reconnecting: () => {} },
      () => {
        const ws: WebSocketLike = { readyState: 0, send: () => {}, close: () => {}, onopen: null, onmessage: null, onclose: null, onerror: null };
        queueMicrotask(() => ws.onclose?.());
        return ws;
      },
    );
    await settle();
    expect(failed).toEqual([NO_SERVER]);
  });

  it('makes a new session after a change of environment', async () => {
    const b = bench();
    const a = player(b);
    const c = player(b);
    await settle();
    await b.run(0.2);
    const first = a.session();
    a.game.propose({ area: 'fjord', sea: 'calm', conditions: 'dusk' });
    c.game.answer(true);
    await b.run(11);
    expect(a.session()).not.toBe(first);
    expect(a.session()!.sim.areaId).toBe('fjord');
    expect(a.session()!.conditions).toBe('dusk');
  });
});

describe('the server address and the drawing between snapshots', () => {
  it('takes ?server= only for this machine', () => {
    expect(serverUrl('', 'wss://example.org/ubatssim')).toBe('wss://example.org/ubatssim');
    expect(serverUrl('', undefined)).toBe('ws://127.0.0.1:8801/ubatssim');
    expect(serverUrl('?server=ws://127.0.0.1:9000/ubatssim', 'wss://x/y')).toBe('ws://127.0.0.1:9000/ubatssim');
    expect(serverUrl('?server=wss://evil.example/ubatssim', 'wss://x/y')).toBe('wss://x/y');
    expect(serverUrl('?server=javascript:alert(1)', 'wss://x/y')).toBe('wss://x/y');
  });

  it('interpolates orientations the short way', () => {
    const q = nlerp([1, 0, 0, 0], [-1, 0, 0, 0], 0.5);
    expect(Math.abs(q[0])).toBeCloseTo(1, 9);
    const half = nlerp([1, 0, 0, 0], [Math.SQRT1_2, 0, 0, Math.SQRT1_2], 0.5);
    expect(Math.hypot(...half)).toBeCloseTo(1, 9);
    expect(half[3]).toBeGreaterThan(0.3);
  });
});
