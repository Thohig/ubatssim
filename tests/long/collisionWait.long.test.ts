// The ship's crew after a collision (src/sim/vessel.ts, `World.inTheWay`): it waits for a boat its hull would strike,
// not for one it cannot reach, and after a longer wait it backs away and goes round the boat.
import { describe, expect, it } from 'vitest';
import { COLLISION } from '../../src/sim/config/collision';
import { Simulation } from '../../src/sim/simulation';
import type { VesselDef, VesselKind } from '../../src/sim/vessel';
import { World } from '../../src/sim/world';

const steps = (s: number) => Math.round(s * 100);

// The ships here keep no lookout (`lookout: false`): these are the tests of the blow itself and of what the ship does after it.
const ship = (kind: VesselKind, L: number, B: number, T: number, route: [number, number][], speed = 0, id = 'f', name = 'fartyget'): VesselDef => ({
  id, name, kind, length: L, beam: B, draft: T, speed, turnRate: 0.02, route, repeat: 'loop', propellerRps: 1, blades: 4, lookout: false,
});

describe('the ship after the wait', () => {
  const still = { speed: 0, toward: 0, decay: 50 };
  /** A freighter going east at 5 m/s that strikes a boat lying stopped on the surface across its route, and has come to rest. */
  const struck = () => {
    const sim = new Simulation({ area: 'atlantic', current: still });
    const world = new World(sim);
    world.add([ship('freighter', 120, 18, 7, [[0, -150], [0, 6000]], 5)]);
    for (let i = 0; i < steps(40); i++) world.step();
    const v = world.vessels[0]!;
    expect(v.stop?.kind).toBe('waiting');
    return { sim, world, v };
  };
  /** Another boat in the struck one's place, lying still at `depth`, `ahead` m beyond the bow and `abeam` m to starboard of the ship's line. */
  const replace = (r: ReturnType<typeof struck>, depth: number, ahead: number, abeam: number, heading: number) => {
    const st = r.v.state;
    const along = r.v.def.length / 2 + ahead;
    const north = st.north + along * Math.cos(st.heading) - abeam * Math.sin(st.heading);
    const east = st.east + along * Math.sin(st.heading) + abeam * Math.cos(st.heading);
    r.world.removeSub(r.sim);
    const boat = new Simulation({ area: 'atlantic', current: still, north, east, depth, neutral: true, heading });
    boat.commands.rps = 0;
    r.world.addSub(boat);
    return boat;
  };
  /** True if the ship has got under way again `seconds` later, without a new blow. */
  const goesOn = (r: ReturnType<typeof struck>, boat: Simulation, seconds: number) => {
    for (let i = 0; i < steps(seconds); i++) {
      r.world.step();
      expect(r.world.drainEvents(boat).some((e) => e.kind === 'collision')).toBe(false);
    }
    return r.v.stop === null && r.v.state.speed > 2;
  };

  it('waits for a boat its hull would strike: on the surface or at periscope depth ahead of the bow', () => {
    const a = struck();
    expect(goesOn(a, replace(a, 0.5, 40, 0, 0), COLLISION.standStill + 30)).toBe(false);
    expect(a.v.blocked).toBe(true);
    // At 12 m the sail's top is shallower than the keel at 7 m.
    const b = struck();
    expect(goesOn(b, replace(b, 12, 40, 0, 0), COLLISION.standStill + 30)).toBe(false);
  });

  it('does not wait for a boat it cannot strike: under its keel, beside its lane, alongside or far ahead', () => {
    // At 20 m the sail's top is 6 m under the keel: before, anything shallower than the draft + 15 m held the ship.
    const deep = struck();
    expect(goesOn(deep, replace(deep, 20, 40, 0, 0), COLLISION.standStill + 30)).toBe(true);
    // On the surface, parallel to the lane and 25 m from the ship's line (16 m clear of its side): before, the lane
    // was the boat's half length + 15 m wider than the ship on each side, however the boat lay.
    const beside = struck();
    expect(goesOn(beside, replace(beside, 0.5, 60, 25, Math.PI / 2), COLLISION.standStill + 30)).toBe(true);
    // Alongside the ship's middle, 6 m clear of its side.
    const alongside = struck();
    expect(goesOn(alongside, replace(alongside, 0.5, -60, 18, Math.PI / 2), COLLISION.standStill + 30)).toBe(true);
    // Across the lane 250 m beyond the bow: the ship gets under way (and has room to see the boat again).
    const far = struck();
    expect(goesOn(far, replace(far, 0.5, 250, 0, 0), COLLISION.standStill + 10)).toBe(true);
  });

  it('with the boat still in the way after five more minutes it backs away and goes round it, without a second blow', () => {
    const sim = new Simulation({ area: 'atlantic', current: still });
    const world = new World(sim);
    world.add([ship('freighter', 120, 18, 7, [[0, -150], [0, 6000]], 5)]);
    const v = world.vessels[0]!;
    let blows = 0;
    let backed = false;
    let least = Infinity;
    for (let i = 0; i < steps(720); i++) {
      world.step();
      for (const e of world.drainEvents()) if (e.kind === 'collision') blows++;
      if (v.stop?.kind === 'backing') backed = true;
      // Going round: the distance between the middles while the ship is under way again.
      if (backed && v.stop === null) least = Math.min(least, Math.hypot(v.state.north - sim.y[0]!, v.state.east - sim.y[1]!));
    }
    expect(blows).toBe(1);
    expect(backed).toBe(true);
    // Past the boat and on its route again at its own speed.
    expect(v.state.east).toBeGreaterThan(sim.y[1]! + 300);
    expect(v.stop).toBeNull();
    expect(v.detour).toBeNull();
    expect(v.state.speed).toBeGreaterThan(4);
    expect(Math.abs(v.state.north)).toBeLessThan(80);
    // Clear of the boat all the way: more than the ship's half beam and the boat's half length apart.
    expect(least).toBeGreaterThan(9 + 30);
  });

  it('backing away from a boat that lies further ahead it still goes round it', () => {
    // 100 m beyond the bow: after backing 100 m the boat is beyond the lane the ship watches when it lies still. Before,
    // it then forgot the boat, took up its route and struck it again at full speed.
    const r = struck();
    const boat = replace(r, 0.5, 100, 0, 0);
    expect(goesOn(r, boat, COLLISION.standStill + COLLISION.blockedWait + 250)).toBe(true);
    expect(r.v.detour).toBeNull();
    expect(r.v.state.east).toBeGreaterThan(boat.y[1]! + 100);
  });
});

