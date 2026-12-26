// The faults found in the review of December 2026 that need no long run: each failed before its fix.
import net from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { cueFor } from '../src/audio/director';
import { Controller, normalizeOrder } from '../src/control/controller';
import { MAX_DIVE_DEPTH } from '../src/control/crew';
import { vesselSourceLevel } from '../src/sim/acoustics';
import { quatFromEuler } from '../src/sim/math/quat';
import { Simulation } from '../src/sim/simulation';
import type { VesselDef } from '../src/sim/vessel';
import { ViewState } from '../src/ui/views';
import { doorways } from '../src/render/boatPlan';
import { SUBMARINE } from '../src/sim/config/submarine';
import { DEFAULT_LIMITS, JOINS_PER_IP, requestPath, startServer, type RunningServer } from '../server/app';
import { WorldHost } from '../server/host';
import { PROTOCOL_VERSION, type ServerMessage } from '../src/net/protocol';
import type { Environment } from '../src/control/sharedWorld';
import WebSocket from 'ws';

const ENV: Environment = { area: 'atlantic', sea: 'calm', conditions: 'day' };
const FJORD: Environment = { area: 'fjord', sea: 'calm', conditions: 'day' };

describe('the server', () => {
  let server: RunningServer | null = null;
  afterEach(async () => {
    await server?.close();
    server = null;
  });

  it('takes the path of any request target without throwing', () => {
    expect(requestPath('/ubatssim/halsa?x=1')).toBe('/ubatssim/halsa');
    expect(requestPath('//ubatssim:x/halsa')).toBe('//ubatssim:x/halsa');
    expect(requestPath(undefined)).toBe('/');
  });

  it('answers a request and an upgrade whose target is no URL, and lives on', async () => {
    server = await startServer({ port: 0, hostname: '127.0.0.1', path: '/ubatssim', origins: ['https://thohig.github.io'], env: ENV, limits: DEFAULT_LIMITS, tickMs: 10 });
    const port = server.port;
    const first = (text: string) =>
      new Promise<string>((resolve) => {
        const c = net.connect(port, '127.0.0.1', () => c.write(text));
        let d = '';
        c.on('data', (x) => (d += String(x)));
        c.on('close', () => resolve(d.split('\r\n')[0] ?? ''));
      });
    expect(await first('GET //ubatssim:x/halsa HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n')).toMatch(/ 404 /);
    expect(await first('GET //ubatssim:x HTTP/1.1\r\nHost: a\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n')).toMatch(/ 404 /);
    expect(await first('GET /ubatssim/halsa HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n')).toMatch(/ 200 /);
  });

  it('limits new boats per address and minute', async () => {
    server = await startServer({ port: 0, hostname: '127.0.0.1', path: '/ubatssim', origins: ['https://thohig.github.io'], env: ENV, limits: { ...DEFAULT_LIMITS, joinsPerMin: 3 }, tickMs: 10 });
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/ubatssim`, { origin: 'https://thohig.github.io' });
    const got: ServerMessage[] = [];
    ws.on('message', (d) => got.push(JSON.parse(String(d)) as ServerMessage));
    await new Promise((r) => ws.on('open', r));
    const until = async (ok: () => boolean) => {
      for (let i = 0; i < 400 && !ok(); i++) await new Promise((r) => setTimeout(r, 5));
      expect(ok()).toBe(true);
    };
    ws.send(JSON.stringify({ type: 'hello', version: PROTOCOL_VERSION }));
    for (let n = 1; n <= 3; n++) {
      ws.send(JSON.stringify({ type: 'join' }));
      await until(() => got.filter((m) => m.type === 'joined').length === n);
      ws.send(JSON.stringify({ type: 'leave' }));
    }
    ws.send(JSON.stringify({ type: 'join' }));
    await until(() => got.some((m) => m.type === 'error' && m.text === JOINS_PER_IP));
    expect(got.filter((m) => m.type === 'joined')).toHaveLength(3);
    ws.close();
  });
});

describe('the world host', () => {
  const make = () => {
    let k = 0;
    let c = 0;
    const host = new WorldHost({ env: ENV, now: () => 0, newKey: () => `k${k++}`, newCode: () => `ABCDE${'ABCDEFGH'[c++ % 8]}` });
    const visitor = () => {
      const got: ServerMessage[] = [];
      const r = host.hello(PROTOCOL_VERSION, undefined, (m) => got.push(m));
      if (!r.ok) throw new Error(r.text);
      return { id: r.visitor, got };
    };
    return { host, visitor };
  };

  it('keeps the five minutes between proposals over leaving and joining again', () => {
    const { host, visitor } = make();
    const a = visitor();
    const b = visitor();
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    for (let i = 0; i < 20; i++) host.step();
    host.receive(a.id, { type: 'propose', env: FJORD });
    host.receive(b.id, { type: 'answer', yes: false });
    expect(host.world.vote).toBeNull();
    host.receive(a.id, { type: 'leave' });
    host.receive(a.id, { type: 'join' });
    host.receive(a.id, { type: 'propose', env: FJORD });
    expect(host.world.vote).toBeNull();
    expect(a.got.some((m) => m.type === 'error' && /föreslå igen/.test(m.text))).toBe(true);
  });

  it('sends no snapshot for an answer to the vote, only the vote', () => {
    const { host, visitor } = make();
    const a = visitor();
    const b = visitor();
    host.receive(a.id, { type: 'join' });
    host.receive(b.id, { type: 'join' });
    for (let i = 0; i < 20; i++) host.step();
    host.receive(a.id, { type: 'propose', env: FJORD });
    expect(b.got.some((m) => m.type === 'vote' && m.vote !== null)).toBe(true);
    const snaps = () => a.got.filter((m) => m.type === 'snap').length;
    const before = snaps();
    const idle = visitor();
    for (let i = 0; i < 30; i++) host.receive(idle.id, { type: 'answer', yes: true });
    for (let i = 0; i < 30; i++) host.receive(b.id, { type: 'answer', yes: i % 2 === 0 });
    expect(snaps()).toBe(before);
  });

  it('tells a phone that comes back that its shared screen closed meanwhile', () => {
    const { host, visitor } = make();
    const b = visitor();
    host.receive(b.id, { type: 'join' });
    for (let i = 0; i < 20; i++) host.step();
    const screenGot: ServerMessage[] = [];
    const sc = host.openScreen(PROTOCOL_VERSION, (m) => screenGot.push(m));
    if (!sc.ok) throw new Error(sc.text);
    const codes = screenGot.find((m) => m.type === 'screenCode');
    host.pair(b.id, codes && codes.type === 'screenCode' ? codes.codes[0]! : '');
    expect(b.got.some((m) => m.type === 'paired')).toBe(true);
    const welcome = b.got.find((m) => m.type === 'welcome');
    const key = welcome && welcome.type === 'welcome' ? welcome.key : '';
    host.drop(b.id);
    host.closeScreen(sc.screen);
    const back: ServerMessage[] = [];
    host.hello(PROTOCOL_VERSION, key, (m) => back.push(m));
    expect(back.map((m) => m.type)).toContain('unpaired');
    // …once: a later return says nothing about a screen.
    host.drop(b.id);
    const again: ServerMessage[] = [];
    host.hello(PROTOCOL_VERSION, key, (m) => again.push(m));
    expect(again.map((m) => m.type)).not.toContain('unpaired');
  });
});

describe('orders', () => {
  it('are held to the limits before they are acknowledged', () => {
    expect(normalizeOrder({ kind: 'setSpeed', knots: 500000 })).toEqual({ kind: 'setSpeed', knots: 20 });
    expect(normalizeOrder({ kind: 'setSpeed', knots: -500000 })).toEqual({ kind: 'setSpeed', knots: -7 });
    expect(normalizeOrder({ kind: 'setRpm', rpm: 99999 })).toEqual({ kind: 'setRpm', rpm: 240 });
    expect(normalizeOrder({ kind: 'reportBearing', bearing: -10 })).toEqual({ kind: 'reportBearing', bearing: 350 });
    expect(normalizeOrder({ kind: 'setSpeed', knots: 6 })).toEqual({ kind: 'setSpeed', knots: 6 });
  });

  it('the safety net holds a target from before it was on to the largest diving depth', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', neutral: true, depth: 100, speed: 3 }));
    c.submit({ kind: 'setDepth', depth: 300 }, 'touch');
    for (let i = 0; i < 50; i++) c.step();
    expect(c.setpoints.depth).toBe(300);
    c.submit({ kind: 'crew', system: 'safetyNet', crew: true }, 'touch');
    for (let i = 0; i < 300; i++) c.step();
    expect(c.setpoints.depth).toBe(MAX_DIVE_DEPTH);
  });
});

describe('the simulation', () => {
  it('a ship going astern is as loud as one going ahead at that speed', () => {
    const def = { kind: 'freighter' } as VesselDef;
    expect(vesselSourceLevel(def, -1.5)).toBe(vesselSourceLevel(def, 1.5));
    expect(vesselSourceLevel(def, -1.5)).toBeGreaterThan(vesselSourceLevel(def, 0) + 10);
  });

  it('a compartment emptied through a door is not reported pumped out for a later trickle', () => {
    const sim = new Simulation({ area: 'atlantic', depth: 240, neutral: true, current: { speed: 0, toward: 0, decay: 1 } });
    const y = Float64Array.from(sim.y);
    y.set(quatFromEuler(0, -0.2, 0), 3);
    sim.y = y;
    const fl = sim.systems.flooding;
    const control = fl.compartments[1]!;
    control.water = 2;
    const events: string[] = [];
    const run = (steps: number) => {
      for (let i = 0; i < steps; i++) {
        fl.update(0.01);
        for (const e of fl.drainEvents()) if ('compartment' in e) events.push(`${e.kind} ${e.compartment}`);
      }
    };
    run(6000);
    expect(control.water).toBe(0);
    // A little water again, less than is worth a report: the pump takes it without a word.
    // The doors shut, so that it is the pump that takes it.
    sim.commands.doorsShut = true;
    run(3000);
    fl.drainTarget = control.id;
    control.water = 0.0005;
    run(3000);
    expect(control.water).toBe(0);
    expect(events.filter((e) => e === `pumpedOut ${control.id}`)).toEqual([]);
  });
});

describe('sounds', () => {
  it('the vents sound for the full main ballast, not for the reminder that it is full', () => {
    expect(cueFor('Huvudballasten är full. Ventilerna stängda.')).toBe('clonk');
    expect(cueFor('Huvudballasten är full, så ubåten kommer inte upp i ytläge. Tryck Blås i panelen Ballast.')).not.toBe('clonk');
  });
});

describe('walking in the boat', () => {
  const settle = (v: ViewState, frames: number) => {
    for (let i = 0; i < frames; i++) v.update(0.016);
  };

  it('a look taken in hand on the ladder lets the way go on to its end', () => {
    const v = new ViewState();
    v.set('control');
    v.goToStation('sonar');
    settle(v, 400);
    const height = v.eyeNow()[2];
    v.goToStation('pumps');
    let dragged = false;
    for (let i = 0; i < 600; i++) {
      v.update(0.016);
      if (!dragged && (v as unknown as { climbing: number | null }).climbing !== null) {
        v.drag(5, 0);
        dragged = true;
      }
    }
    expect(dragged).toBe(true);
    expect((v as unknown as { climbing: number | null }).climbing).toBeNull();
    // Up again and into the room: the eye is at the walker's height there, not at a rung's.
    v.goToStation('sonar');
    settle(v, 900);
    expect(v.eyeNow()[2]).toBeCloseTo(height, 2);
  });

  it('a door that shuts on a walker with the key held lets them out of the doorway', () => {
    const d = doorways(SUBMARINE)[1]!;
    const v = new ViewState();
    v.set('control');
    v.setDoors([0, 0, 0, 0]);
    v.walkTo(d.x + 0.6, d.y, 0);
    settle(v, 900);
    v.controlYaw = Math.PI + 0.25;
    v.walkDir = 1;
    let shut = false;
    for (let i = 0; i < 400; i++) {
      v.update(0.016);
      if (!shut && v.eyeNow()[0] < d.x + 0.1) {
        v.setDoors([0, 1, 0, 0]);
        shut = true;
      }
    }
    expect(shut).toBe(true);
    expect(Math.abs(v.eyeNow()[0] - d.x)).toBeGreaterThan(0.3);
    // …and the keys move them again, away from the door.
    v.walkDir = -1;
    settle(v, 100);
    expect(v.eyeNow()[0] - d.x).toBeGreaterThan(0.4);
  });
});
