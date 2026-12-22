// The energy of a blow between hulls (src/sim/world.ts): the work the normal forces take out of the closing motion,
// never more than the kinetic energy in it, and one hole per blow sized from it.
import { describe, expect, it } from 'vitest';
import { COLLISION } from '../src/sim/config/collision';
import { Simulation, type InitialConditions } from '../src/sim/simulation';
import type { VesselDef } from '../src/sim/vessel';
import { World, collisionHole, type WorldEvent } from '../src/sim/world';

const KN = 1852 / 3600;
const still = { speed: 0, toward: 0, decay: 50 };
/** A freighter going east along north = 0 from 100 m west of the origin; it keeps no lookout (these are the tests of the blow itself). */
const freighter = (knots: number, over: Partial<VesselDef> = {}): VesselDef => ({
  id: 'f', name: 'fartyget', kind: 'freighter', length: 120, beam: 18, draft: 7, speed: knots * KN, turnRate: 0.02, route: [[0, -100], [0, 6000]], repeat: 'loop', propellerRps: 1, blades: 4, lookout: false, ...over,
});

type Blow = Extract<WorldEvent, { kind: 'collision' }>;

/** Runs the world for `seconds` and gives the blows. */
function blows(init: InitialConditions, def: VesselDef, seconds: number): { sim: Simulation; world: World; blows: Blow[]; holes: number[] } {
  const sim = new Simulation({ area: 'atlantic', current: still, ...init });
  sim.commands.rps = 0;
  const world = new World(sim);
  world.add([def]);
  const out: Blow[] = [];
  // The holes in the boat right after each blow (the crew is not there to plug them, but they are counted at once).
  const holes: number[] = [];
  for (let i = 0; i < seconds * 100; i++) {
    world.step();
    for (const e of world.drainEvents()) {
      if (e.kind !== 'collision') continue;
      out.push(e);
      holes.push(sim.systems.flooding.compartments.reduce((a, c) => a + c.holeArea, 0));
    }
  }
  return { sim, world, blows: out, holes };
}

const reduced = (a: number, b: number) => (a * b) / (a + b);

describe("a blow's energy", () => {
  it('a freighter striking the boat square amidships: most of the kinetic energy in the closing motion, never more, and one hole from it', () => {
    const r = blows({ heading: 0 }, freighter(10), 25);
    expect(r.blows).toHaveLength(1);
    const e = r.blows[0]!;
    // The boat is struck sideways: its mass with the added mass in sway, against the ship's in surge.
    const m = reduced(r.sim.massProperties.mass + r.sim.MA.get(1, 1), r.world.vessels[0]!.physics.surge);
    const available = 0.5 * m * (10 * KN) ** 2;
    expect(e.energy).toBeLessThanOrEqual(available);
    expect(e.energy).toBeGreaterThan(0.7 * available);
    expect(e.hole).toBeCloseTo(collisionHole(e.energy), 12);
    expect(e.hole).toBeCloseTo((COLLISION.referenceHole * e.energy) / COLLISION.referenceEnergy, 12);
    expect(r.holes[0]).toBeCloseTo(e.hole, 12);
  });

  it('a blow off the middle turns the boat and costs less than the same blow amidships', () => {
    const amidships = blows({ heading: 0 }, freighter(10), 25).blows[0]!;
    const bow = blows({ heading: 0, north: -25 }, freighter(10), 25).blows[0]!;
    expect(bow.compartment).toBe('fore');
    expect(bow.energy).toBeLessThan(0.6 * amidships.energy);
    expect(bow.energy).toBeGreaterThan(0.1 * amidships.energy);
  });

  it('a keel that first grazes the top of the sail and then strikes it is one blow with the energy of the strike', () => {
    // At 14 m the sail's top lies at the keel's depth: the first touch has no speed along the normal.
    const r = blows({ depth: 14, neutral: true, heading: 0 }, freighter(10), 25);
    expect(r.blows.length).toBeGreaterThan(0);
    const e = r.blows[0]!;
    expect(e.energy).toBeGreaterThan(3e5);
    expect(e.compartment).toBe('control');
    // The boat is struck on the sail, far above its axis, and rolls away: a small part of what a blow on the hull costs.
    const m = reduced(r.sim.massProperties.mass + r.sim.MA.get(1, 1), r.world.vessels[0]!.physics.surge);
    expect(e.energy).toBeLessThan(0.2 * 0.5 * m * (10 * KN) ** 2);
    expect(r.sim.systems.flooding.compartments.find((c) => c.id === 'control')!.holeArea).toBeGreaterThan(0);
  });

  it('the energy comes within a second of the first touch, and the ship stops at once', () => {
    const sim = new Simulation({ area: 'atlantic', current: still, heading: 0 });
    const world = new World(sim);
    world.add([freighter(10)]);
    let touch: number | null = null;
    let told: number | null = null;
    for (let i = 0; i < 2500 && told === null; i++) {
      world.step();
      if (touch === null && world.collision) {
        touch = world.t;
        expect(world.vessels[0]!.stop).not.toBeNull();
      }
      if (world.drainEvents().some((e) => e.kind === 'collision')) told = world.t;
    }
    expect(touch).not.toBeNull();
    expect(told! - touch!).toBeLessThanOrEqual(COLLISION.blowTime + 1e-6);
  });
});

describe('a blow between two boats', () => {
  it('the two hulls share the energy: together never more than the kinetic energy in the closing motion', () => {
    const a = new Simulation({ area: 'atlantic', depth: 40, neutral: true, speed: 6 * KN, heading: 0, current: still });
    const b = new Simulation({ area: 'atlantic', north: 75, depth: 40, neutral: true, heading: Math.PI / 2, current: still });
    a.commands.rps = 0;
    const world = new World(a);
    world.addSub(b, 'U Tumlaren');
    const got: { energy: number; hole: number }[][] = [[], []];
    let closing = 0;
    for (let i = 0; i < 2000; i++) {
      if (!world.touchingSub(a) && got[0]!.length === 0) closing = a.y[7]!;
      world.step();
      [a, b].forEach((s, k) => {
        for (const e of world.drainEvents(s)) if (e.kind === 'subCollision') got[k]!.push(e);
      });
    }
    expect(got[0]).toHaveLength(1);
    expect(got[1]).toHaveLength(1);
    const [ea, eb] = [got[0]![0]!, got[1]![0]!];
    // The rammer's mass in surge against the other's in sway, with the added masses.
    const m = reduced(a.massProperties.mass + a.MA.get(0, 0), b.massProperties.mass + b.MA.get(1, 1));
    const available = 0.5 * m * closing * closing;
    expect(ea.energy + eb.energy).toBeLessThanOrEqual(available);
    expect(ea.energy + eb.energy).toBeGreaterThan(0.6 * available);
    // Each hull takes half of the work it counted itself, with the other boat frozen during the step.
    expect(ea.energy / eb.energy).toBeGreaterThan(0.8);
    expect(ea.energy / eb.energy).toBeLessThan(1.25);
    expect(ea.hole).toBeCloseTo(collisionHole(ea.energy), 12);
    expect(eb.hole).toBeCloseTo(collisionHole(eb.energy), 12);
  });
});
