// The ships' lookout (`World.lookout`, src/sim/vessel.ts): a ship under way goes round a boat it sees in its lane, or
// stops and waits where there is no water round it; it knows of a boat it has struck also at periscope depth; and a
// boat it cannot see, or one beside its lane, does not change its motion by a bit.
import { describe, expect, it } from 'vitest';
import { areaGround, Simulation } from '../../src/sim/simulation';
import { World } from '../../src/sim/world';
import { freighter, hullGap, steps, still } from '../shipLookout';

/** A boat lying stopped at `depth` (0: on the surface) in the open Atlantic, and a freighter going east along north = 0 from east = −150. */
const open = (north: number, east: number, heading: number, depth = 0, speed = 5) => {
  const sim = new Simulation({ area: 'atlantic', current: still, north, east, heading, ...(depth > 0 ? { depth, neutral: true } : {}) });
  sim.commands.rps = 0;
  const world = new World(sim);
  world.add([freighter([[0, -150], [0, 9000]], speed)]);
  return { sim, world, v: world.vessels[0]! };
};

describe('a ship sees a boat on the surface in its lane', () => {
  it('goes round it without a blow, slowly and well clear, and takes up its route again', () => {
    // Before, the ship ran the boat down at full speed (a blow of 25 MJ, a hole of 370 cm²).
    for (const [heading, speed] of [[0, 5], [Math.PI / 2, 9]] as const) {
      const { sim, world, v } = open(0, 500, heading, 0, speed);
      let blows = 0;
      let least = Infinity;
      let slowest = Infinity;
      for (let i = 0; i < steps(260) && v.state.east < 650; i++) {
        world.step();
        for (const e of world.drainEvents()) if (e.kind === 'collision') blows++;
        least = Math.min(least, hullGap(v, sim));
        if (Math.abs(v.state.east - sim.y[1]!) < 60) slowest = Math.min(slowest, v.state.speed);
      }
      expect(blows).toBe(0);
      expect(least).toBeGreaterThan(25);
      // Past the boat it goes no faster than the detour's speed.
      expect(slowest).toBeLessThan(3.5);
      expect(v.state.east).toBeGreaterThanOrEqual(650);
      expect(v.stop).toBeNull();
      expect(v.detour).toBeNull();
      // The boat was not touched or moved.
      expect(Math.hypot(sim.y[0]!, sim.y[1]! - 500)).toBeLessThan(2);
    }
  });

  it('with two boats in the world it goes round the one in its lane', () => {
    const { sim, world, v } = open(3000, 3000, 0);
    const inLane = new Simulation({ area: 'atlantic', current: still, north: 0, east: 450, heading: 0 });
    inLane.commands.rps = 0;
    world.addSub(inLane);
    let least = Infinity;
    for (let i = 0; i < steps(240) && v.state.east < 600; i++) {
      world.step();
      expect(world.drainEvents(inLane).some((e) => e.kind === 'collision')).toBe(false);
      world.drainEvents(sim);
      least = Math.min(least, hullGap(v, inLane));
    }
    expect(v.state.east).toBeGreaterThanOrEqual(600);
    expect(least).toBeGreaterThan(25);
  });
});

describe('a boat the ship cannot see, or that is not in its lane', () => {
  it('does not change the ship: its state is the same to the last bit', () => {
    const run = (north: number, east: number, heading: number, depth: number) => {
      const { world, v } = open(north, east, heading, depth);
      for (let i = 0; i < steps(70); i++) world.step();
      expect(world.drainEvents().some((e) => e.kind === 'collision')).toBe(false);
      return { ...v.state, stop: v.stop, detour: v.detour, wary: v.wary.size };
    };
    // No boat within kilometres.
    const alone = run(5000, 5000, 0, 0);
    expect(alone.east).toBeGreaterThan(150);
    // Deep under the lane, right in the ship's path: it passes over the boat.
    expect(run(0, 100, 0, 50)).toEqual(alone);
    // On the surface, parallel to the lane and 60 m from the ship's line.
    expect(run(60, 100, Math.PI / 2, 0)).toEqual(alone);
    // On the surface in the lane, but further ahead than the ship looks (and than it comes in the time).
    expect(run(0, 1200, 0, 0)).toEqual(alone);
  });
});

describe('a ship that has struck a boat', () => {
  it('goes round it the next time it lies in the lane, also at periscope depth', () => {
    // At 12 m the sail's top is under the water (not seen) but shallower than the keel at 7 m: the ship strikes it.
    const { sim, world, v } = open(0, 0, 0, 12);
    const y0 = Float64Array.from(sim.y);
    let blows = 0;
    const run = (seconds: number, until = Infinity) => {
      for (let i = 0; i < steps(seconds) && v.state.east < until; i++) {
        world.step();
        for (const e of world.drainEvents()) if (e.kind === 'collision') blows++;
      }
    };
    run(40);
    expect(blows).toBe(1);
    expect(v.stop?.kind).toBe('waiting');
    // The same boat, with the leak made good, lying still at periscope depth in the lane again 400 m beyond the bow
    // (as on the ship's next lap). Before, the ship struck it a second time.
    for (const c of sim.systems.flooding.compartments) {
      c.holeArea = 0;
      c.water = 0;
    }
    const y = Float64Array.from(y0);
    y[1] = v.state.east + v.def.length / 2 + 400;
    sim.y = y;
    const east = y[1]!;
    let least = Infinity;
    for (let i = 0; i < steps(330) && v.state.east < east + 120; i++) {
      world.step();
      for (const e of world.drainEvents()) if (e.kind === 'collision') blows++;
      least = Math.min(least, hullGap(v, sim));
    }
    expect(blows).toBe(1);
    expect(v.state.east).toBeGreaterThanOrEqual(east + 120);
    expect(least).toBeGreaterThan(25);
    // The boat stayed at periscope depth all the while: the ship did not see it, it knew of it.
    expect(sim.y[2]!).toBeGreaterThan(9);
    expect(sim.y[2]!).toBeLessThan(15);
  });
});

describe('the way round a boat is checked against the land (the west coast)', () => {
  // A boat across the lane at north −1783, east 2690: an island 60–80 m to the north, open water to the south, and a
  // shoal south of the lane 200 m to the west of the boat.
  const ground = areaGround('westCoast');
  const shore = (start: number) => {
    const sim = new Simulation({ area: 'westCoast', current: still, north: -1783, east: 2690, heading: 0 });
    sim.commands.rps = 0;
    const world = new World(sim);
    world.add([freighter([[-1780, start], [-1780, 2950]])]);
    return { sim, world, v: world.vessels[0]! };
  };

  it('the terrain is as the test supposes', () => {
    expect(ground(-1701, 2690)).toBeLessThan(10);
    expect(ground(-1865, 2690)).toBeGreaterThan(25);
    expect(ground(-1850, 2460)).toBeLessThan(5);
  });

  it('goes round on the side with water under the keel', () => {
    // From east of the shoal: the side away from the boat's middle is the island, so it passes to the south.
    const { sim, world, v } = shore(2480);
    let least = Infinity;
    let shallowest = Infinity;
    let south = 0;
    for (let i = 0; i < steps(150) && v.state.east < 2880; i++) {
      world.step();
      expect(world.drainEvents().some((e) => e.kind === 'collision')).toBe(false);
      least = Math.min(least, hullGap(v, sim));
      shallowest = Math.min(shallowest, ground(v.state.north, v.state.east));
      south = Math.max(south, -1780 - v.state.north);
    }
    expect(v.state.east).toBeGreaterThanOrEqual(2880);
    expect(south).toBeGreaterThan(60);
    expect(least).toBeGreaterThan(25);
    expect(shallowest).toBeGreaterThan(v.def.draft + 3);
  });

  it('stops and waits where neither side has water', () => {
    // From the west the way south crosses the shoal: it stops well short of the boat and stays there.
    const { sim, world, v } = shore(1700);
    for (let i = 0; i < steps(200); i++) {
      world.step();
      expect(world.drainEvents().some((e) => e.kind === 'collision')).toBe(false);
    }
    expect(Math.abs(v.state.speed)).toBeLessThan(0.1);
    expect(v.stop?.kind).toBe('waiting');
    expect(v.state.north).toBeCloseTo(-1780, 3);
    expect(hullGap(v, sim)).toBeGreaterThan(200);
  });
});
