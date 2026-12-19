// The shared screen's page side: `RemoteScreen` with a code, a session per place made from its first snapshot, the
// log and the view per place, a new boat and a new environment, and the phone's side in `RemoteGame` (pairing,
// the view, the screen going). The server is a `WorldHost` in the same process behind made-up WebSockets.
import { describe, expect, it } from 'vitest';
import { RemoteGame, type WebSocketLike } from '../src/game/remoteGame';
import { RemoteScreen } from '../src/game/remoteScreen';
import type { RemoteSession } from '../src/net/mirror';
import { parseClientMessage, type ServerMessage, type Slot, type ViewInfo } from '../src/net/protocol';
import { DT } from '../src/sim/simulation';
import { WorldHost } from '../server/host';

const ENV = { area: 'westCoast', sea: 'calm', conditions: 'day' } as const;
const VIEW: ViewInfo = {
  mode: 'periscope',
  bridgeYaw: 0,
  bridgePitch: 0,
  periscopeBearing: 0.5,
  zoom: 0,
  station: 0,
  controlYaw: 0,
  controlPitch: 0,
  controlX: 0,
  controlY: 0,
  controlZ: 0,
  cutPlan: 'side',
  cutYaw: 0,
  cutPitch: 0,
  cutZoom: 1,
  cutPan: 0,
  orbitYaw: 0.5,
  orbitPitch: 0.2,
  orbitDist: 80,
};

function bench() {
  const clock = { t: 0 };
  let k = 0;
  let n = 0;
  let c = 0;
  const codes = ['K7QMH4', 'H4RTB2', 'B2XYP9', 'P9WDM3'];
  const host = new WorldHost({ env: ENV, now: () => clock.t * 1000, newKey: () => `key-${++k}`, newName: () => `U Båt ${++n}`, newCode: () => codes[c++ % codes.length]! });
  class FakeSocket implements WebSocketLike {
    readyState = 0;
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    visitor: string | null = null;
    screen: string | null = null;
    constructor() {
      queueMicrotask(() => {
        this.readyState = 1;
        this.onopen?.();
      });
    }
    private out = (m: ServerMessage) => {
      const data = JSON.stringify(m);
      queueMicrotask(() => {
        if (this.readyState === 1) this.onmessage?.({ data });
      });
    };
    send(data: string): void {
      const m = parseClientMessage(data);
      if (!m) throw new Error(`bad message ${data}`);
      if (m.type === 'hello') {
        const r = host.hello(m.version, m.key, this.out);
        if (r.ok) this.visitor = r.visitor;
      } else if (m.type === 'screen') {
        const r = host.openScreen(m.version, this.out);
        if (r.ok) this.screen = r.screen;
      } else if (m.type === 'pair' && this.visitor) host.pair(this.visitor, m.code);
      else if (this.visitor) host.receive(this.visitor, m);
    }
    close(): void {
      if (this.readyState !== 1) return;
      this.readyState = 3;
      if (this.visitor) host.drop(this.visitor);
      if (this.screen) host.closeScreen(this.screen);
      this.onclose?.();
    }
  }
  const sockets: FakeSocket[] = [];
  const run = async (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      host.step();
      clock.t += DT;
      if (i % 10 === 9) await Promise.resolve();
    }
    await new Promise((r) => setTimeout(r, 0));
  };
  const connect = () => {
    const s = new FakeSocket();
    sockets.push(s);
    return s;
  };
  return { host, clock, run, connect, sockets };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

function phone(b: ReturnType<typeof bench>, code?: string) {
  const slots: (Slot | null)[] = [];
  let session: RemoteSession | null = null;
  const game = new RemoteGame(
    'ws://test',
    {
      ready: (s) => (session = s),
      full: () => {},
      lost: () => {},
      changed: () => {},
      failed: () => {},
      reconnecting: () => {},
      paired: (slot) => slots.push(slot),
    },
    b.connect,
    () => b.clock.t,
  );
  if (code) game.pair(code);
  return { game, slots, session: () => session };
}

function screenPage(b: ReturnType<typeof bench>) {
  const events: string[] = [];
  const screen = new RemoteScreen(
    'ws://test',
    {
      code: (c) => events.push(`code ${c.join(' ')}`),
      place: (slot) => events.push(`place ${slot}`),
      view: (slot) => events.push(`view ${slot}`),
      failed: (t) => events.push(`failed ${t}`),
      reconnecting: (on) => events.push(`reconnecting ${on}`),
    },
    b.connect,
    () => b.clock.t,
  );
  return { screen, events };
}

describe('the shared screen in the page', () => {
  it('shows a code for each place, and a boat in each place from the phones that pair with it', async () => {
    const b = bench();
    const { screen, events } = screenPage(b);
    await settle();
    expect(screen.codes).toEqual(['K7QMH4', 'H4RTB2']);
    expect(events).toContain('code K7QMH4 H4RTB2');
    // The phones scanned the codes before they were at sea: they pair when the boat is ready.
    const a = phone(b, 'k7qmh4'.toUpperCase());
    const c = phone(b, 'H4RTB2');
    await settle();
    await b.run(0.5);
    expect(a.slots).toEqual([0]);
    expect(c.slots).toEqual([1]);
    expect(a.game.screenSlot).toBe(0);
    expect(screen.places.map((p) => p.name)).toEqual(['U Båt 1', 'U Båt 2']);
    await b.run(0.5);
    const s0 = screen.places[0].session!;
    const s1 = screen.places[1].session!;
    expect(s0).toBeTruthy();
    expect(s1).toBeTruthy();
    // Each place shows its own boat, where the phone's own session has it.
    a.session()!.frame(b.clock.t);
    s0.frame(b.clock.t);
    expect(Array.from(s0.sim.y.slice(0, 3))).toEqual(Array.from(a.session()!.sim.y.slice(0, 3)));
    // The second boat starts abeam of the first, some hundred metres off.
    expect(Math.hypot(s0.sim.y[0]! - s1.sim.y[0]!, s0.sim.y[1]! - s1.sim.y[1]!)).toBeGreaterThan(100);
    // A full screen shows no code.
    expect(screen.codes).toEqual(['', '']);
  });

  it('carries the log and the view to the place, and an order from the phone shows there', async () => {
    const b = bench();
    const { screen, events } = screenPage(b);
    await settle();
    const a = phone(b, 'K7QMH4');
    await settle();
    await b.run(1);
    a.session()!.ctrl.submit({ kind: 'setHeading', heading: 90 });
    a.game.sendView(VIEW);
    await settle();
    await b.run(1);
    const s0 = screen.places[0].session!;
    expect(s0.ctrl.log.some((e) => /90/.test(e.text))).toBe(true);
    expect(s0.ctrl.setpoints.heading).toBeCloseTo(a.session()!.ctrl.setpoints.heading);
    expect(screen.places[0].view).toEqual(VIEW);
    expect(events).toContain('view 0');
  });

  it('makes the place again for a new boat, and for a new environment', async () => {
    const b = bench();
    const { screen } = screenPage(b);
    await settle();
    const a = phone(b, 'K7QMH4');
    await settle();
    await b.run(1);
    const first = screen.places[0].session!;
    a.game.leave();
    await settle();
    expect(screen.places[0].session).toBeNull();
    // Another phone gets the free place.
    expect(screen.codes[0]).toBe('B2XYP9');
    const c = phone(b, screen.codes[0]);
    await settle();
    await b.run(1);
    expect(screen.places[0].name).toBe('U Båt 2');
    expect(screen.places[0].session).not.toBe(first);
    const before = screen.places[0].session!;
    b.host.receive(b.sockets.at(-1)!.visitor!, { type: 'propose', env: { area: 'fjord', sea: 'calm', conditions: 'night' } });
    await b.run(11);
    expect(screen.places[0].session).not.toBe(before);
    expect(screen.places[0].session!.sim.areaId).toBe('fjord');
    expect(c.slots).toEqual([0]);
  });

  it('tells the phone when the screen goes', async () => {
    const b = bench();
    const { screen } = screenPage(b);
    await settle();
    const a = phone(b, 'K7QMH4');
    await settle();
    await b.run(0.5);
    expect(a.game.screenSlot).toBe(0);
    screen.close();
    await settle();
    expect(a.slots).toEqual([0, null]);
    expect(a.game.screenSlot).toBeNull();
  });
});
