import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { AREA_INFO } from '../src/control/areas';
import { Controller } from '../src/control/controller';
import type { Order } from '../src/control/orders';
import { PATROL, Patrol, patrolShips } from '../src/control/patrol';
import { SHARED, SharedWorld, VOTE, type Environment } from '../src/control/sharedWorld';
import { DT, Simulation, areaGround } from '../src/sim/simulation';
import { World } from '../src/sim/world';
import { SUBMARINE } from '../src/sim/config/submarine';
import type { Mat3 } from '../src/sim/math/mat';
import { subPenetration } from '../src/sim/systems/subContact';
import { OtherSubsView } from '../src/render/otherSubs';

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
    expect(a.ctrl.log.some((e) => e.text === 'U Tumlaren (spelare) har kommit in i området.')).toBe(true);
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
    expect(b.ctrl.log.some((e) => e.text === 'U Sälen (spelare) har lämnat området.')).toBe(true);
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

describe('the boats with each other', () => {
  it('hear each other on the sonar, classified as a submarine, and get an echo from the ping', () => {
    const w = new SharedWorld({ area: 'atlantic', sea: 'calm', conditions: 'day' });
    const a = w.join('a', 'U Sälen')!;
    const b = w.join('b', 'U Tumlaren')!;
    // The other runs its diesels on the surface: loud.
    b.ctrl.submit({ kind: 'diesel', on: true }, 'keyboard');
    b.ctrl.submit({ kind: 'setSpeed', knots: 6 }, 'keyboard');
    for (let i = 0; i < 3000; i++) w.step();
    const id = w.world.subId(b.sim);
    const k = a.ctrl.sonar.contacts.find((x) => x.vesselId === id);
    expect(k).toBeDefined();
    expect(k!.classified).toBe('ubåt');
    expect(a.ctrl.log.some((e) => new RegExp(`${k!.label} är troligen en ubåt`).test(e.text))).toBe(true);
    a.ctrl.submit({ kind: 'ping' }, 'keyboard');
    w.step();
    w.step();
    const echo = a.ctrl.sonar.echoes.find((e) => e.vesselId === id);
    expect(echo).toBeDefined();
    const truth = Math.hypot(b.sim.y[0]! - a.sim.y[0]!, b.sim.y[1]! - a.sim.y[1]!);
    expect(Math.abs(echo!.range - truth)).toBeLessThan(0.02 * truth);
  });

  it('see each other on the radar when the sail is above the water, not when dived', () => {
    const w = new SharedWorld({ area: 'atlantic', sea: 'calm', conditions: 'day' });
    const a = w.join('a', 'U Sälen')!;
    const b = w.join('b', 'U Tumlaren')!;
    a.ctrl.submit({ kind: 'radarMast', up: true }, 'keyboard');
    a.ctrl.submit({ kind: 'radar', on: true }, 'keyboard');
    for (let i = 0; i < 2000; i++) w.step();
    const id = w.world.subId(b.sim);
    expect(a.ctrl.radar.echoes.some((e) => e.vesselId === id)).toBe(true);
    b.ctrl.submit({ kind: 'setDepth', depth: 40 }, 'keyboard');
    for (let i = 0; i < 12000 && b.sim.y[2]! < 30; i++) w.step();
    for (let i = 0; i < 400; i++) w.step();
    expect(b.sim.y[2]!).toBeGreaterThan(25);
    expect(a.ctrl.radar.echoes.some((e) => e.vesselId === id)).toBe(false);
  });

  it('a boat that rams another makes a hole in both, logged once per blow, and pushes it', () => {
    const KN = 1852 / 3600;
    const a = new Simulation({ area: 'atlantic', depth: 40, neutral: true, speed: 6 * KN, heading: 0 });
    const b = new Simulation({ area: 'atlantic', north: 75, depth: 40, neutral: true, heading: Math.PI / 2 });
    const world = new World(a);
    world.addSub(b, 'U Tumlaren');
    const ca = new Controller(a, world);
    const cb = new Controller(b, world);
    const eastBefore = b.y[0]!;
    for (let i = 0; i < 2000; i++) {
      ca.beforeStep();
      cb.beforeStep();
      world.step();
      ca.afterStep();
      cb.afterStep();
    }
    const blows = (c: Controller) => c.log.filter((e) => /^Kollision med/.test(e.text));
    expect(blows(ca).map((e) => e.text)).toEqual(['Kollision med U Tumlaren!']);
    expect(blows(cb)).toHaveLength(1);
    expect(blows(ca)[0]!.energy).toBeGreaterThan(1e6);
    expect(a.systems.flooding.water).toBeGreaterThan(0);
    expect(b.systems.flooding.water).toBeGreaterThan(0);
    // The blow pushed the other boat ahead of the rammer.
    expect(b.y[0]! - eastBefore).toBeGreaterThan(2);
  });

  it('a boat alone in its world has no other boats to touch (the contact costs nothing)', () => {
    const a = new Simulation({ area: 'atlantic', depth: 40, neutral: true });
    const world = new World(a);
    world.step();
    expect(a.systems.subContact.obstacles).toHaveLength(0);
    expect(a.systems.subContact.version).toBe(0);
    expect(world.subContacts(a)).toEqual([]);
  });
});

describe('the vote on the environment', () => {
  const steps = (w: SharedWorld, seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) w.step();
  };

  it('a player alone changes it; the world is built again with the boat in the new area', () => {
    const w = new SharedWorld({ area: 'westCoast', sea: 'calm', conditions: 'day' });
    const p = w.join('a', 'U Sälen')!;
    const old = p.sim;
    expect(w.propose('a', { area: 'fjord', sea: 'moderate', conditions: 'night' })).toBeNull();
    expect(w.vote!.changeAt).not.toBeNull();
    steps(w, VOTE.delay + 1);
    expect(w.env.area).toBe('fjord');
    expect(w.generation).toBe(1);
    expect(p.sim).not.toBe(old);
    expect(p.sim.areaId).toBe('fjord');
    expect(w.world.subs).toEqual([p.sim]);
    expect(w.world.night).toBe(true);
    expect(p.sim.t).toBeCloseTo(w.t, 9);
    expect(p.ctrl.log.some((e) => e.text === 'Ny miljö: Fjorden, natt, måttlig sjö.')).toBe(true);
    // The new world goes on.
    const t = w.t;
    steps(w, 1);
    expect(w.t).toBeGreaterThan(t);
  });

  it('needs more than half: a no from one of two stops it; two of three carry it; without answers it goes out', () => {
    const env = { area: 'westCoast', sea: 'calm', conditions: 'day' } as const;
    const two = new SharedWorld(env);
    two.join('a', 'U a');
    two.join('b', 'U b');
    expect(two.propose('a', { ...env, area: 'baltic' })).toBeNull();
    two.answer('b', false);
    expect(two.vote).toBeNull();
    expect(two.players[0]!.ctrl.log.some((e) => e.text === 'Förslaget röstades ned.')).toBe(true);

    const three = new SharedWorld(env);
    for (const id of ['a', 'b', 'c']) three.join(id, `U ${id}`);
    expect(three.propose('b', { ...env, sea: 'rough' })).toBeNull();
    expect(three.vote!.changeAt).toBeNull();
    three.answer('c', true);
    expect(three.vote!.changeAt).not.toBeNull();
    steps(three, VOTE.delay + 1);
    expect(three.env.sea).toBe('rough');
    expect(three.players.map((p) => p.sim.sea.hs)).toEqual([3, 3, 3].map(() => three.players[0]!.sim.sea.hs));
    // The boats start near each other again, apart.
    const [p, q] = three.players;
    const d = Math.hypot(p!.sim.y[0]! - q!.sim.y[0]!, p!.sim.y[1]! - q!.sim.y[1]!);
    expect(d).toBeGreaterThan(SHARED.subClear);
    expect(d).toBeLessThan(700);

    const quiet = new SharedWorld(env);
    quiet.join('a', 'U a');
    quiet.join('b', 'U b');
    expect(quiet.propose('a', { ...env, conditions: 'fog' })).toBeNull();
    steps(quiet, VOTE.time + 1);
    expect(quiet.vote).toBeNull();
    expect(quiet.env.conditions).toBe('day');
    expect(quiet.players[1]!.ctrl.log.some((e) => e.text === 'Förslaget fick ingen majoritet.')).toBe(true);
  });

  it('refuses a second proposal while one stands, the same environment, and a new one from the same player too soon', () => {
    const env = { area: 'westCoast', sea: 'calm', conditions: 'day' } as const;
    const w = new SharedWorld(env);
    w.join('a', 'U a');
    w.join('b', 'U b');
    expect(w.propose('a', env)).toBe('Det är redan så.');
    expect(w.propose('a', { ...env, area: 'fjord' })).toBeNull();
    expect(w.propose('b', { ...env, area: 'baltic' })).toBe('Det finns redan ett förslag att rösta om.');
    w.answer('b', false);
    expect(w.propose('a', { ...env, area: 'atlantic' })).toMatch(/Du kan föreslå igen om 5 min/);
    expect(w.propose('x', { ...env, area: 'atlantic' })).toBe('Du är inte med i världen.');
  });

  it('a player who leaves no longer counts', () => {
    const env = { area: 'westCoast', sea: 'calm', conditions: 'day' } as const;
    const w = new SharedWorld(env);
    for (const id of ['a', 'b', 'c']) w.join(id, `U ${id}`);
    expect(w.propose('a', { ...env, area: 'fjord' })).toBeNull();
    w.leave('c');
    w.leave('b');
    // One of one is more than half.
    expect(w.vote!.changeAt).not.toBeNull();
  });
});

describe('the other hull', () => {
  const hull = SUBMARINE.hull;
  it('a point inside the hull is pushed out radially amidships and also forward at the bow; the sail is a box', () => {
    const mid = subPenetration(hull, [0, 0, hull.radius - 0.2])!;
    expect(mid.depth).toBeCloseTo(0.2, 6);
    expect(mid.normal[2]).toBeCloseTo(1, 6);
    const bowX = hull.length / 2 - 1;
    const bow = subPenetration(hull, [bowX, 0, 0.1])!;
    expect(bow.normal[0]).toBeGreaterThan(0.3);
    expect(subPenetration(hull, [0, hull.radius + 0.1, 0])).toBeNull();
    expect(subPenetration(hull, [hull.length / 2 + 0.5, 0, 0])).toBeNull();
    const s = hull.sail;
    const top = subPenetration(hull, [s.position[0], 0, s.position[2] - s.height / 2 + 0.1])!;
    expect(top.normal).toEqual([0, 0, -1]);
    expect(top.depth).toBeCloseTo(0.1, 6);
    expect(subPenetration(hull, [s.position[0], s.thickness, s.position[2]])).toBeNull();
  });

  it('the view builds a model for each other boat and frees it when the boat is gone', () => {
    const scene = new THREE.Scene();
    const view = new OtherSubsView(scene, SUBMARINE);
    const other = (id: string) => ({ id, position: [0, 0, 10] as [number, number, number], rotation: [1, 0, 0, 0, 1, 0, 0, 0, 1] as Mat3, rudder: 0, sternPlanes: 0, propellerAngle: 0, periscope: 1, snorkel: 0, radar: 0 });
    view.update([other('sub-2'), other('sub-3')]);
    expect(view.count).toBe(2);
    const children = scene.children.length;
    view.update([other('sub-3')]);
    expect(view.count).toBe(1);
    expect(scene.children.length).toBe(children - 1);
    view.clear();
    expect(view.count).toBe(0);
  });
});
