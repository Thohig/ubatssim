// After a collision the ship backs away and goes round a boat that stays in its way (`World.wayRound`): on a side
// with water under the keel, and not at all where there is none.
import { describe, expect, it } from 'vitest';
import { COLLISION } from '../../src/sim/config/collision';
import type { GroundDepth } from '../../src/sim/contact';
import { Simulation } from '../../src/sim/simulation';
import { World } from '../../src/sim/world';
import { freighter, hullGap, steps, still } from '../shipLookout';

/**
 * A freighter going east along north = 0 over the given sea bed has stopped for a boat on the surface right ahead
 * (too near to go round) and lies waiting;
 * another boat then lies still across its lane 40 m beyond the bow, its middle 8 m to starboard of the ship's line
 * (in the ship's axes: the blow has turned it a little), so that the side away from the boat's middle is port (north).
 */
const struck = (ground: GroundDepth) => {
  const first = new Simulation({ area: 'atlantic', current: still, ground });
  const world = new World(first);
  world.add([freighter([[0, -150], [0, 6000]])]);
  for (let i = 0; i < steps(40); i++) world.step();
  const v = world.vessels[0]!;
  expect(v.stop?.kind).toBe('waiting');
  world.removeSub(first);
  const along = v.def.length / 2 + 40;
  const abeam = 8;
  const ch = Math.cos(v.state.heading);
  const sh = Math.sin(v.state.heading);
  const boat = new Simulation({ area: 'atlantic', current: still, ground, north: v.state.north + along * ch - abeam * sh, east: v.state.east + along * sh + abeam * ch, heading: v.state.heading - Math.PI / 2 });
  boat.commands.rps = 0;
  world.addSub(boat);
  return { world, v, boat };
};

describe('the way round a boat after a collision', () => {
  it('goes on the side with water when the nearer side is a shore', () => {
    // Deep water, and a shore from 45 m north of the ship's line. Before, the ship steered for a point 80 m to port
    // of its line: 35 m inside the shore.
    const ground: GroundDepth = (north) => (north > 45 ? 2 : 60);
    const { world, v, boat } = struck(ground);
    let north = -Infinity;
    let least = Infinity;
    let backed = false;
    for (let i = 0; i < steps(COLLISION.standStill + COLLISION.blockedWait + 190); i++) {
      world.step();
      expect(world.drainEvents(boat).some((e) => e.kind === 'collision')).toBe(false);
      north = Math.max(north, v.state.north);
      if (v.stop?.kind === 'backing') backed = true;
      if (backed) least = Math.min(least, hullGap(v, boat));
    }
    expect(backed).toBe(true);
    // Never nearer the shore than its half beam and 10 m.
    expect(north).toBeLessThan(45 - v.def.beam / 2 - 10);
    // Round the boat to the south and past it, on its route again.
    expect(v.state.east).toBeGreaterThan(boat.y[1]! + 100);
    expect(v.stop).toBeNull();
    expect(v.detour).toBeNull();
    expect(least).toBeGreaterThan(25);
  });

  it('stays where it is in a channel with no water on either side', () => {
    // A channel 90 m wide. Before, the ship backed away and went round over the bank.
    const ground: GroundDepth = (north) => (Math.abs(north) > 45 ? 2 : 60);
    const { world, v, boat } = struck(ground);
    for (let i = 0; i < steps(COLLISION.standStill + COLLISION.blockedWait + 60); i++) {
      world.step();
      expect(world.drainEvents(boat).some((e) => e.kind === 'collision')).toBe(false);
      expect(v.stop?.kind).toBe('waiting');
      expect(Math.abs(v.state.north)).toBeLessThan(20);
    }
    expect(v.hemmed).toBe(true);
  });
});
