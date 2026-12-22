// The ships' lookout along the route (`World.sighted`, `Vessel.track`): the lane follows the turns of the route, a
// ship that stopped for a boat beside its lane gets past it, and the way round one boat does not lead into another.
import { describe, expect, it } from 'vitest';
import { Simulation } from '../../src/sim/simulation';
import { World } from '../../src/sim/world';
import { freighter, hullGap, steps, still } from '../shipLookout';

/** A boat lying stopped on the surface in the open Atlantic. */
const boatAt = (north: number, east: number, heading: number) => {
  const sim = new Simulation({ area: 'atlantic', current: still, north, east, heading });
  sim.commands.rps = 0;
  return sim;
};

describe('the lookout follows the route through a turn', () => {
  // East along north = 0 to east 300, then north along east = 300.
  const route: [number, number][] = [[0, -150], [0, 300], [3000, 300], [3000, -150]];

  it('a boat beyond the turn, in line with the leg before it, does not change the ship by a bit', () => {
    // Before, the ship left its route for a point abeam of this boat and went a full circle (still off the next leg
    // after 600 s); the turn takes it 119 m clear of the boat.
    const run = (north: number, east: number) => {
      const sim = boatAt(north, east, 0);
      const world = new World(sim);
      world.add([freighter(route)]);
      const v = world.vessels[0]!;
      let least = Infinity;
      for (let i = 0; i < steps(330); i++) {
        world.step();
        expect(v.detour).toBeNull();
        expect(v.stop).toBeNull();
        if (i % 10 === 0) least = Math.min(least, hullGap(v, sim));
      }
      return { state: { ...v.state }, least };
    };
    const alone = run(-6000, -6000);
    // On the next leg, well north of the turn.
    expect(alone.state.north).toBeGreaterThan(800);
    expect(Math.abs(alone.state.east - 300)).toBeLessThan(150);
    const beyond = run(0, 560);
    expect(beyond.least).toBeGreaterThan(100);
    expect(beyond.state).toEqual(alone.state);
  });

  it('a boat on the leg after the turn is seen from the turn, and the ship goes round it', () => {
    const sim = boatAt(900, 300, Math.PI / 2);
    const world = new World(sim);
    world.add([freighter(route)]);
    const v = world.vessels[0]!;
    let least = Infinity;
    for (let i = 0; i < steps(420) && v.state.north < 1100; i++) {
      world.step();
      expect(world.drainEvents().some((e) => e.kind === 'collision')).toBe(false);
      if (i % 10 === 0) least = Math.min(least, hullGap(v, sim));
    }
    expect(v.state.north).toBeGreaterThanOrEqual(1100);
    expect(least).toBeGreaterThan(25);
    expect(v.stop).toBeNull();
  });
});

describe('a ship that stopped for a boat just beside its lane', () => {
  it('backs away and goes round it instead of stopping again and again', () => {
    // The boat lies along the lane with its side 6 m outside the ship's side, 80 m ahead of the bow: too near to go
    // round, so the ship stops. Before, it set off after the wait, saw the boat, stopped again, and so on for as long
    // as the boat lay there (13 stops and 42 m in 1500 s).
    const sim = boatAt(0, 0, Math.PI / 2);
    const hull = sim.cfg.hull;
    const world = new World(sim);
    world.add([freighter([[0, -150], [0, 9000]])]);
    const v = world.vessels[0]!;
    const y = Float64Array.from(sim.y);
    y[0] = v.def.beam / 2 + 6 + hull.radius;
    y[1] = -150 + v.def.length / 2 + 80 + hull.length / 2;
    sim.y = y;
    const east = y[1]!;
    let least = Infinity;
    let stops = 0;
    let stopped = false;
    for (let i = 0; i < steps(900) && v.state.east < east + 300; i++) {
      world.step();
      expect(world.drainEvents().some((e) => e.kind === 'collision')).toBe(false);
      if (i % 10 === 0) least = Math.min(least, hullGap(v, sim));
      if (v.stop !== null && !stopped) stops++;
      stopped = v.stop !== null;
    }
    expect(stops).toBe(1);
    expect(v.state.east).toBeGreaterThanOrEqual(east + 300);
    expect(least).toBeGreaterThan(25);
    expect(v.stop).toBeNull();
  });
});

describe('the way round a boat with another boat beside it', () => {
  it('does not lead into the other boat', () => {
    // Two boats across the lane, the second where the point abeam of the first lies (80 m to the south). Before, the
    // ship steered for that point and struck the second boat (two blows of up to 0.8 MJ).
    for (const order of [0, 1]) {
      const a = boatAt(5, 500, 0);
      const b = boatAt(-75, 500, 0);
      const world = new World(order === 0 ? a : b);
      world.addSub(order === 0 ? b : a);
      world.add([freighter([[0, -150], [0, 9000]])]);
      const v = world.vessels[0]!;
      let least = Infinity;
      for (let i = 0; i < steps(330) && v.state.east < 700; i++) {
        world.step();
        expect(world.drainEvents(a).some((e) => e.kind === 'collision')).toBe(false);
        expect(world.drainEvents(b).some((e) => e.kind === 'collision')).toBe(false);
        if (i % 10 === 0) least = Math.min(least, hullGap(v, a), hullGap(v, b));
      }
      expect(v.state.east).toBeGreaterThanOrEqual(700);
      expect(least).toBeGreaterThan(25);
      expect(v.stop).toBeNull();
    }
  });
});
