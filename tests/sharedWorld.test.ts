import { afterEach, describe, expect, it } from 'vitest';
import { AREA_INFO } from '../src/control/areas';
import { Controller } from '../src/control/controller';
import type { Order } from '../src/control/orders';
import { PATROL, Patrol, patrolShips } from '../src/control/patrol';
import { SHARED, SharedWorld, type Environment } from '../src/control/sharedWorld';
import { DT, Simulation, areaGround } from '../src/sim/simulation';

const saved = structuredClone(PATROL);
afterEach(() => Object.assign(PATROL, structuredClone(saved)));

const ENV: Environment = { area: 'atlantic', sea: 'moderate', conditions: 'night' };

/** The same program of orders by sim time [s]. */
const PROGRAM: [number, Order][] = [
  [1, { kind: 'setDepth', depth: 40 }],
  [1, { kind: 'setSpeed', knots: 8 }],
  [30, { kind: 'setHeading', heading: 90 }],
  [45, { kind: 'ping' }],
];

/** What must be the same, to the last bit: the boat, the ships, the animals and the sonar. */
function state(ctrl: Controller): number[] {
  const out = [ctrl.sim.t, ...ctrl.sim.y];
  for (const v of ctrl.world.vessels) out.push(v.state.north, v.state.east, v.state.heading, v.state.speed);
  for (const a of ctrl.world.creatures) out.push(a.state.north, a.state.east, a.state.depth);
  for (const k of ctrl.sonar.contacts) out.push(k.bearing, k.excess);
  return out;
}

/** A boat in a world of its own, set up as the shared world sets up its first boat. */
function ownWorld(): { ctrl: Controller; step(): void } {
  const info = AREA_INFO[ENV.area];
  const sim = new Simulation({ ...info.starts[0]!.initial, area: ENV.area, sea: ENV.sea });
  const ctrl = new Controller(sim);
  ctrl.world.night = true;
  ctrl.world.add(info.traffic);
  ctrl.world.add(patrolShips(ENV.area));
  ctrl.world.addLife(info.life ?? []);
  const patrol = new Patrol(ctrl.world, (text) => ctrl.addLog(text, 'info'), ENV.area, ENV.conditions);
  ctrl.crewTakesAll();
  return {
    ctrl,
    step() {
      ctrl.step();
      patrol.update();
    },
  };
}

function run(seconds: number, ctrls: () => Controller[], step: () => void): void {
  const sent = new Set<string>();
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    ctrls().forEach((c, j) => {
      PROGRAM.forEach(([t, o], k) => {
        const key = `${j}:${k}`;
        if (c.sim.t >= t && !sent.has(key)) {
          sent.add(key);
          c.submit(o, 'keyboard');
        }
      });
    });
    step();
  }
}

describe('the shared world', () => {
  it('one boat in it steps exactly as a boat in a world of its own', () => {
    const own = ownWorld();
    run(60, () => [own.ctrl], () => own.step());

    const shared = new SharedWorld(ENV);
    shared.join('a', 'U Sälen');
    run(60, () => shared.players.map((p) => p.ctrl), () => shared.step());

    const a = state(own.ctrl);
    const b = state(shared.players[0]!.ctrl);
    expect(b.length).toBe(a.length);
    expect(b).toEqual(a);
    expect(shared.t).toBe(own.ctrl.sim.t);
  });

  it('a new boat starts on the surface abeam of another, on its heading, in deep water clear of the ships', () => {
    const w = new SharedWorld(ENV);
    const a = w.join('a', 'U Sälen')!;
    for (let i = 0; i < 500; i++) w.step();
    const b = w.join('b', 'U Tumlaren')!;
    expect(b.sim.t).toBe(w.t);
    const range = Math.hypot(b.sim.y[0]! - a.sim.y[0]!, b.sim.y[1]! - a.sim.y[1]!);
    expect(SHARED.startRanges).toContain(Math.round(range));
    expect(b.sim.kinematics().heading).toBeCloseTo(a.sim.kinematics().heading, 6);
    expect(b.sim.telemetry().depth).toBeLessThan(8);
    expect(areaGround(ENV.area)(b.sim.y[0]!, b.sim.y[1]!)).toBeGreaterThan(SHARED.startDepth);
    for (const v of w.world.vessels) expect(Math.hypot(v.state.north - b.sim.y[0]!, v.state.east - b.sim.y[1]!)).toBeGreaterThan(SHARED.shipClear);
    expect(b.ctrl.log.some((e) => /Ubåten ligger i ytläge, \d+ m (styrbord|babord|akter|för) om U Sälen\./.test(e.text))).toBe(true);
    expect(a.ctrl.log.some((e) => e.text === 'U Tumlaren har kommit in i området.')).toBe(true);
    // Both go on together, at the world's time.
    for (let i = 0; i < 100; i++) w.step();
    expect(a.sim.t).toBe(w.t);
    expect(b.sim.t).toBe(w.t);
    expect(w.world.subs).toEqual([a.sim, b.sim]);
  });

  it('takes at most four players, each once', () => {
    const w = new SharedWorld(ENV);
    for (const id of ['a', 'b', 'c', 'd']) expect(w.join(id, `U ${id}`)).not.toBeNull();
    expect(w.full).toBe(true);
    expect(w.join('e', 'U e')).toBeNull();
    w.leave('b');
    expect(w.join('a', 'U a')).toBeNull();
    expect(w.join('e', 'U e')).not.toBeNull();
    const pos = w.players.map((p) => [p.sim.y[0]!, p.sim.y[1]!] as const);
    for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) expect(Math.hypot(pos[i]![0] - pos[j]![0], pos[i]![1] - pos[j]![1])).toBeGreaterThan(SHARED.subClear);
  });

  it('each boat hears from its own position; a boat that leaves is out of the world; nothing moves while nobody plays', () => {
    const w = new SharedWorld(ENV);
    const a = w.join('a', 'U Sälen')!;
    const b = w.join('b', 'U Tumlaren')!;
    const ra = w.world.contacts(a.sim).map((k) => k.range);
    const rb = w.world.contacts(b.sim).map((k) => k.range);
    expect(ra).not.toEqual(rb);
    w.leave('a');
    expect(w.world.subs).toEqual([b.sim]);
    expect(b.ctrl.log.some((e) => e.text === 'U Sälen har lämnat området.')).toBe(true);
    expect(() => w.world.drainEvents(a.sim)).toThrow();
    w.leave('b');
    const t = w.t;
    for (let i = 0; i < 100; i++) w.step();
    expect(w.t).toBe(t);
  });

  it('the clock is the world\'s: every boat hears when it gets light', () => {
    PATROL.clock = { day: 3, dusk: 2, night: 2 };
    const w = new SharedWorld(ENV);
    const a = w.join('a', 'U Sälen')!;
    const b = w.join('b', 'U Tumlaren')!;
    for (let i = 0; i < 400; i++) w.step();
    for (const p of [a, b]) expect(p.ctrl.log.some((e) => e.text === 'Det gryr.')).toBe(true);
    expect(w.conditions).toBe('dusk');
  });

  it('is deterministic with four boats that came at different times', () => {
    const go = (): number[] => {
      const w = new SharedWorld(ENV);
      const ids = ['a', 'b', 'c', 'd'];
      w.join('a', 'U a');
      const out: number[] = [];
      for (let i = 0; i < 2000; i++) {
        if (i % 400 === 0 && i > 0 && ids[i / 400]) w.join(ids[i / 400]!, `U ${ids[i / 400]}`);
        if (i % 400 === 1) for (const p of w.players) p.ctrl.submit({ kind: 'setSpeed', knots: 6 + w.players.indexOf(p) }, 'keyboard');
        w.step();
      }
      for (const p of w.players) out.push(...state(p.ctrl));
      return out;
    };
    const first = go();
    expect(first.length).toBeGreaterThan(4 * 13);
    expect(go()).toEqual(first);
  });
});
