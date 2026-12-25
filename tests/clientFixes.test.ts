// @vitest-environment happy-dom
// The page's side of the shared world: a refusal before the boat exists, the log after a switch of session, the
// drain pump's first choice on a mirrored boat, and the app's flow around connecting, a lost boat, a full world and
// lost graphics. The app runs with a stubbed 3D view and sound and a made-up connection.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Controller, type LogEntry } from '../src/control/controller';
import { Simulation } from '../src/sim/simulation';
import type { RemoteHandlers, WebSocketLike } from '../src/game/remoteGame';
import { bindLog } from '../src/ui/log';
import { createHelm, type HelmContext } from '../src/ui/helm';
import type { Order } from '../src/control/orders';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/net/protocol';

// ---------------------------------------------------------------- the app's stubs

const fake = vi.hoisted(() => {
  const games: { handlers: RemoteHandlers; left: boolean; joins: number }[] = [];
  /** The stubbed scene's canvas, where the app listens for the graphics. */
  const scene: { canvas: HTMLCanvasElement | null } = { canvas: null };
  return { games, scene };
});

vi.mock('../src/render/scene', () => {
  const noop = () => {};
  return {
    createScene: () => {
      const canvas = document.createElement('canvas');
      fake.scene.canvas = canvas;
      return new Proxy(
        { renderer: { domElement: canvas, info: { memory: {}, programs: [] } }, cameraDepth: () => 1, pickControl: () => null, pickSpace: () => null },
        { get: (t, p) => (p in t ? t[p as keyof typeof t] : noop) },
      );
    },
  };
});
vi.mock('../src/audio/director', () => {
  class AudioDirector {
    engine = { toggleMute: () => false, cue: () => {} };
    constructor() {
      return new Proxy(this, { get: (t, p) => (p in t ? t[p as keyof typeof t] : () => {}) });
    }
  }
  return { AudioDirector };
});
vi.mock('../src/ui/viewOverlay', () => ({ createViewOverlay: () => () => {} }));
vi.mock('../src/game/remoteGame', async (orig) => {
  const real = await orig<typeof import('../src/game/remoteGame')>();
  class FakeRemoteGame {
    name = 'U Test';
    info = null;
    vote = null;
    session = null;
    private readonly entry: (typeof fake.games)[number];
    constructor(_url: string, handlers: RemoteHandlers) {
      this.entry = { handlers, left: false, joins: 0 };
      fake.games.push(this.entry);
    }
    join() {
      this.entry.joins++;
    }
    leave() {
      this.entry.left = true;
    }
    propose() {}
    answer() {}
    setExpert() {}
    frame() {}
  }
  return { ...real, RemoteGame: FakeRemoteGame };
});

const BODY = `
  <div id="app"></div>
  <canvas id="view-overlay" hidden></canvas>
  <div id="hud">
    <div id="mode"></div><button id="menu-btn"></button><div id="view-btns"></div><button id="status"></button>
    <div id="top-center"><section id="log"></section></div>
    <aside id="instruments"></aside><section id="cutaway-info" hidden></section><section id="nav" hidden></section>
    <div id="helm"></div>
  </div>
  <div id="menu" hidden></div>`;

/** The app as the page starts it (no frames drawn), with the introduction already seen. */
async function app() {
  fake.games.length = 0;
  document.body.innerHTML = BODY;
  localStorage.setItem('ubatssim.settings', JSON.stringify({ crewIntroSeen: true, tips: false }));
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const { startApp } = await import('../src/game/app');
  startApp();
  const menuEl = document.getElementById('menu')!;
  const hud = document.getElementById('hud')!;
  const screen = () => (menuEl.hidden ? null : menuEl.dataset.screen);
  const click = (action: string) => menuEl.querySelector<HTMLElement>(`[data-action="${action}"]`)!.click();
  const esc = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  return { menuEl, hud, screen, click, esc, game: () => fake.games.at(-1)! };
}

/** A boat for `ready`: a session like the page's (the demo's kind stands in for the mirror). */
async function boat() {
  const { demoSession } = await import('../src/game/session');
  return demoSession();
}

describe('the app around the shared world', () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('Esc on the connecting screen cancels the connection, so the game does not start on its own', async () => {
    const a = await app();
    a.click('toSea');
    expect(a.screen()).toBe('connecting');
    const g = a.game();
    a.esc();
    expect(a.screen()).toBe('main');
    expect(g.left).toBe(true);
    // The boat the server had already made ready is not shown.
    g.handlers.ready((await boat()) as never);
    expect(a.screen()).toBe('main');
    expect(a.hud.hidden).toBe(true);
  });

  it('a lost boat ends the game it was lost in, not a new boat that came within the delay', async () => {
    vi.useFakeTimers();
    const a = await app();
    a.click('toSea');
    const g = a.game();
    g.handlers.ready((await boat()) as never);
    expect(a.screen()).toBeNull();
    g.handlers.lost('Skrovet kollapsade.');
    // A change of environment gives every player a new boat at once.
    g.handlers.ready((await boat()) as never);
    vi.advanceTimersByTime(2000);
    expect(a.screen()).toBeNull();
    expect(a.hud.hidden).toBe(false);
    // Lost without a new boat: the lost screen.
    g.handlers.lost('Skrovet kollapsade.');
    vi.advanceTimersByTime(2000);
    expect(a.screen()).toBe('lost');
  });

  it('a full world after "Gå med igen" shows the demo behind the start page again', async () => {
    vi.useFakeTimers();
    const a = await app();
    a.click('toSea');
    const g = a.game();
    const s = await boat();
    g.handlers.ready(s as never);
    g.handlers.lost('Skrovet kollapsade.');
    vi.advanceTimersByTime(2000);
    expect(a.screen()).toBe('lost');
    const logged: string[] = [];
    s.ctrl.onLog((e: LogEntry) => logged.push(e.text));
    a.click('restart');
    expect(g.joins).toBe(1);
    g.handlers.full();
    expect(a.screen()).toBe('full');
    // The log shows the demo's session, not the lost boat's: a line on the lost boat no longer shows.
    s.ctrl.addLog('Gammal rad.', 'info');
    expect(document.getElementById('log')!.textContent).not.toContain('Gammal rad.');
  });

  it('lost graphics while connecting: "Fortsätt" goes back to the connecting screen, and a boat ready meanwhile starts then', async () => {
    const a = await app();
    a.click('toSea');
    const g = a.game();
    const el = fake.scene.canvas!;
    el.dispatchEvent(new Event('webglcontextlost'));
    expect(a.screen()).toBe('graphics');
    el.dispatchEvent(new Event('webglcontextrestored'));
    a.click('graphicsOk');
    expect(a.screen()).toBe('connecting');
    // Again, and the boat becomes ready while the graphics are gone: the graphics screen stays.
    el.dispatchEvent(new Event('webglcontextlost'));
    g.handlers.ready((await boat()) as never);
    expect(a.screen()).toBe('graphics');
    el.dispatchEvent(new Event('webglcontextrestored'));
    expect(a.screen()).toBe('graphics');
    a.click('graphicsOk');
    expect(a.screen()).toBeNull();
    expect(a.hud.hidden).toBe(false);
    expect(document.getElementById('log')!.textContent).toContain('Besättningen sköter ubåten.');
  });
});

// ---------------------------------------------------------------- RemoteGame

describe('a refusal before the boat exists', () => {
  it('an error after welcome and join, before the first snapshot, fails the connection with the reason', async () => {
    const sent: string[] = [];
    let sock: WebSocketLike | null = null;
    const events: string[] = [];
    const connect = () => {
      const s: WebSocketLike = {
        readyState: 1,
        send: (d) => sent.push(d),
        close: () => {},
        onopen: null,
        onmessage: null,
        onclose: null,
        onerror: null,
      };
      sock = s;
      return s;
    };
    // The real one: the app's tests above replace it.
    const { RemoteGame } = await vi.importActual<typeof import('../src/game/remoteGame')>('../src/game/remoteGame');
    new RemoteGame(
      'ws://test',
      {
        ready: () => events.push('ready'),
        full: () => events.push('full'),
        lost: () => events.push('lost'),
        changed: () => events.push('changed'),
        failed: (t) => events.push(`failed ${t}`),
        reconnecting: () => events.push('reconnecting'),
      },
      connect,
      () => 0,
    );
    const s = sock as unknown as WebSocketLike;
    s.onopen?.();
    const msg = (m: ServerMessage) => s.onmessage?.({ data: JSON.stringify(m) });
    msg({ type: 'welcome', version: PROTOCOL_VERSION, name: 'U Båt 1', key: 'k' });
    expect(sent.some((d) => JSON.parse(d).type === 'join')).toBe(true);
    msg({ type: 'error', text: 'Högst två ubåtar från samma adress.' });
    expect(events).toEqual(['failed Högst två ubåtar från samma adress.']);
  });
});

// ---------------------------------------------------------------- the log

describe('the log after a switch of session', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("the earlier binding's timers do not fade the new session's lines", () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    const a = new Controller(new Simulation({ depth: 30, designTrim: true }));
    bindLog(el, a);
    a.addLog('Skrovet kollapsade.', 'error');
    vi.advanceTimersByTime(3000);
    const b = new Controller(new Simulation({ depth: 30, designTrim: true }));
    bindLog(el, b);
    b.addLog('Du är U Båt 2.', 'info');
    // The old error line's 6 s pass; the new line has a second left.
    vi.advanceTimersByTime(3100);
    expect(el.querySelector('.live')?.textContent).toContain('Du är U Båt 2.');
    expect(el.classList.contains('idle')).toBe(false);
    vi.advanceTimersByTime(2000);
    expect(el.classList.contains('idle')).toBe(true);
    // A line on the old controller does not show in the new binding.
    a.addLog('Gammal.', 'info');
    expect(el.textContent).not.toContain('Gammal.');
  });
});

// ---------------------------------------------------------------- the drain pump's first choice

describe('"Länsa först" on a mirrored boat', () => {
  it('steps from the target the telemetry shows, not from the unstepped drain pump', () => {
    const c = new Controller(new Simulation({ depth: 30, designTrim: true }));
    c.crewTakesAll();
    // As the mirror: orders go to the server, the telemetry comes back from it, the local systems stand still.
    let served: string | null = null;
    const orders: Order[] = [];
    vi.spyOn(c, 'submit').mockImplementation((o: Order) => {
      orders.push(o);
      if (o.kind === 'drain') served = o.compartment;
      return undefined;
    });
    const tel = c.sim.telemetry.bind(c.sim);
    c.sim.telemetry = () => ({ ...tel(), drainTarget: served });
    const root = document.createElement('div');
    document.body.append(root);
    const ctx: HelmContext = { ctrl: c, waypoint: null };
    const update = createHelm(root, () => ctx);
    update(c.sim.telemetry(), ctx);
    root.querySelector<HTMLButtonElement>('.helm-plan')!.click();
    [...root.querySelectorAll<HTMLButtonElement>('.helm-tab')].find((t) => t.textContent === 'El')!.click();
    const btn = root.querySelector<HTMLButtonElement>('button[title="Välj vilken avdelning länspumpen tar först"]')!;
    const ids = c.sim.systems.flooding.compartments.map((x) => x.id);
    for (let i = 0; i <= ids.length; i++) {
      btn.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      btn.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
      update(c.sim.telemetry(), ctx);
    }
    expect(orders.filter((o) => o.kind === 'drain').map((o) => (o.kind === 'drain' ? o.compartment : undefined))).toEqual([...ids, null]);
  });
});
