import { describe, expect, it } from 'vitest';
import { AREA_INFO, AREA_ORDER } from '../src/control/areas';
import { Controller } from '../src/control/controller';
import { AREAS } from '../src/sim/config/areas';
import { Simulation } from '../src/sim/simulation';
import { heightFunction } from '../src/sim/terrain';
import { Vessel, type VesselDef } from '../src/sim/vessel';
import { World } from '../src/sim/world';

// The ships here keep no lookout (`lookout: false`): these are the tests of the blow itself and of what the ship does after it.
const ship = (over: Partial<VesselDef> = {}): VesselDef => ({
  lookout: false,
  id: 'x', name: 'testfartyget', kind: 'freighter', length: 120, beam: 18, draft: 7, speed: 5, turnRate: 0.02,
  route: [[-2000, 0], [2000, 0]], repeat: 'shuttle', propellerRps: 2, blades: 4, ...over,
});

describe('vessels', () => {
  it('follow the route, turn at a limited rate and shuttle back', () => {
    const v = new Vessel(ship());
    for (let i = 0; i < 20 * 60 * 100; i++) v.step(0.01); // 20 minutes at 5 m/s: 6 km, past the end (4 km) and back
    expect(v.state.north).toBeLessThan(2000);
    expect(Math.cos(v.state.heading)).toBeLessThan(-0.9); // heading south again
    expect(Math.abs(v.state.east)).toBeLessThan(600); // turning radius 5 m/s ÷ 0.02 rad/s = 250 m
  });

  it('a trawl follows the trawler\'s track round a corner instead of swinging round the outside of the turn', () => {
    // North along east 0, then a turn to starboard and east along north 2000.
    const v = new Vessel(ship({ kind: 'fishing', length: 24, beam: 7, draft: 3.5, speed: 1.8, turnRate: (2 * Math.PI) / 180, route: [[0, 0], [2000, 0], [2000, 3000]], repeat: 'loop', trawl: { distance: 350, width: 35, top: 18, bottom: 45 } }));
    expect(v.mouth).toEqual([-350, 0]);
    let fastest = 0;
    let outside = 0;
    for (let i = 0; i < 1800 * 10; i++) {
      const [n0, e0] = v.mouth!;
      v.step(0.1);
      const [n, e] = v.mouth!;
      fastest = Math.max(fastest, Math.hypot(n - n0, e - e0) / 0.1);
      // Outside the corner: west of the first leg or north of the second (the rigid arm swept 250 m out there, at 12 m/s).
      outside = Math.max(outside, -e, n - 2000);
      expect(Math.hypot(v.state.north - n, v.state.east - e)).toBeLessThan(350.001);
    }
    expect(v.state.east).toBeGreaterThan(1000); // well past the corner
    expect(fastest).toBeLessThan(1.81);
    expect(outside).toBeLessThan(25);
    // Towed straight again, the mouth comes in astern (the offset dies out over the line's length).
    expect(v.mouth![0]).toBeGreaterThan(1960);
    expect(v.state.east - v.mouth![1]).toBeGreaterThan(345);
  });

  it('every area\'s traffic keeps to water deep enough for its draft', () => {
    for (const area of AREA_ORDER) {
      const h = heightFunction(AREAS[area].terrain);
      for (const def of AREA_INFO[area].traffic) {
        const v = new Vessel(def);
        let shallowest = Infinity;
        // A full round of the route with the turns at its ends (the ferry Nordstjerna's leg takes an hour), at least 40 minutes.
        let round = 0;
        def.route.forEach(([n, e], k) => {
          const [pn, pe] = def.route[(k + def.route.length - 1) % def.route.length]!;
          round += Math.hypot(n - pn, e - pe);
        });
        if (def.repeat === 'shuttle' && def.route.length > 2) round = 2 * (round - Math.hypot(def.route[0]![0] - def.route[def.route.length - 1]![0], def.route[0]![1] - def.route[def.route.length - 1]![1]));
        const seconds = Math.max(40 * 60, def.speed > 0 ? (1.25 * round) / def.speed : 0);
        for (let i = 0; i < seconds * 10; i++) {
          v.step(0.1);
          if (i % 10 === 0) shallowest = Math.min(shallowest, -h(v.state.north, v.state.east));
        }
        expect(shallowest, `${area}/${def.id}`).toBeGreaterThan(def.draft + 3);
      }
    }
  });
});

describe('world', () => {
  it('is deterministic and gives range and bearing to the vessels', () => {
    const run = () => {
      const c = new Controller(new Simulation({ depth: 30, designTrim: true }));
      c.world.add([ship({ route: [[-1000, 500], [1000, 500]] })]);
      for (let i = 0; i < 3000; i++) c.step();
      const k = c.world.contacts(c.sim)[0]!;
      return [k.range, k.bearing, k.vessel.state.north];
    };
    const a = run();
    expect(a).toEqual(run());
    expect(a[0]!).toBeGreaterThan(400);
    expect(a[1]!).toBeGreaterThan(0); // to the east
    expect(a[1]!).toBeLessThan(Math.PI);
  });

  it('a ship running over a boat at periscope depth collides; deep down it passes over', () => {
    const at = (depth: number) => {
      const c = new Controller(new Simulation({ depth, neutral: true, current: { speed: 0, toward: 0, decay: 1 } }));
      c.submit({ kind: 'setDepth', depth }, 'console');
      c.world.add([ship({ route: [[-800, 0], [800, 0]] })]);
      for (let i = 0; i < 300 * 100 && !c.collidedWith; i++) c.step();
      return c;
    };
    const shallow = at(10);
    expect(shallow.collidedWith).toBe('testfartyget');
    expect(shallow.log.some((e) => /Kollision med testfartyget/.test(e.text))).toBe(true);
    // Warned beforehand, with the depth that clears the ship, and before the collision.
    const warned = shallow.log.findIndex((e) => /^Varning: testfartyget kommer nära, \d+ m i \d{3}°\. Gå djupare än \d+ m/.test(e.text));
    expect(warned).toBeGreaterThanOrEqual(0);
    expect(warned).toBeLessThan(shallow.log.findIndex((e) => /Kollision med/.test(e.text)));
    const deep = at(40);
    expect(deep.collidedWith).toBeNull();
    expect(deep.log.some((e) => /kommer nära/.test(e.text))).toBe(false);
  });

  it('heading for a ship lying still, the warning says that we go near it', () => {
    const c = new Controller(new Simulation({ depth: 10, neutral: true, speed: 3, current: { speed: 0, toward: 0, decay: 1 } }));
    c.submit({ kind: 'setDepth', depth: 10 }, 'console');
    c.submit({ kind: 'setHeading', heading: 0 }, 'console');
    c.world.add([ship({ route: [[250, 0]], speed: 0, propellerRps: 0 })]);
    for (let i = 0; i < 30 * 100; i++) c.step();
    expect(c.log.some((e) => /^Varning: vi går nära testfartyget, som ligger still, \d+ m i \d{3}°\./.test(e.text))).toBe(true);
  });

  it('a ship that has struck a boat does not go on into it when the wait is over', () => {
    // The boat lies stopped on the surface across the ship's route.
    const sim = new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 } });
    const world = new World(sim);
    world.add([ship({ route: [[0, -150], [0, 6000]], repeat: 'loop' })]);
    const v = world.vessels[0]!;
    let blows = 0;
    // The blow (after ~20 s), the 120 s of waiting and a minute more: before, the ship then went on and struck again.
    for (let i = 0; i < 220 * 100; i++) {
      world.step();
      for (const e of world.drainEvents()) if (e.kind === 'collision') blows++;
    }
    expect(blows).toBe(1);
    expect(v.stop).toEqual({ kind: 'waiting', left: 0 });
    expect(Math.abs(v.state.speed)).toBeLessThan(0.05);
    // With the boat out of the way (here: gone from the world) it goes on along the route.
    world.removeSub(sim);
    for (let i = 0; i < 30 * 100; i++) world.step();
    expect(v.stop).toBeNull();
    expect(v.state.speed).toBeGreaterThan(2);
  });

  it('a yacht narrower than the distance between the hull\'s rings of contact points does not sail through the boat', () => {
    const yacht = AREA_INFO.westCoast.traffic.find((v) => v.kind === 'sail')!;
    // Crossing the surfaced, stopped boat at right angles: between two rings (4.75 m apart), and through the sail.
    for (const x of [2.4, 6.9, -21.3]) {
      const sim = new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 } });
      const world = new World(sim);
      world.add([{ ...yacht, id: 'y', route: [[x, -25], [x, 400]], lookout: false }]);
      let blows = 0;
      for (let i = 0; i < 14 * 100; i++) {
        world.step();
        for (const e of world.drainEvents()) if (e.kind === 'collision') blows++;
      }
      expect(blows, `x = ${x}`).toBe(1);
      // Its stem stopped at the hull (the middle of an 11 m yacht more than 5.5 m short of the boat's axis).
      expect(world.vessels[0]!.state.east, `x = ${x}`).toBeLessThan(-5.5);
      // The boat got the yacht's momentum and no more: ~35 t at 3 m/s against ~3000 t with the added mass.
      expect(Math.abs(sim.y[8]!), `x = ${x}`).toBeLessThan(0.08);
    }
  });

  it('a boat held by a trawl is held over the ground, not in the water, and drifts out of the net only sideways', () => {
    const held = (toward: number) => {
      // Engine stopped, heading north, in a current of 1 m/s; the trawler lies stopped.
      const sim = new Simulation({ area: 'atlantic', depth: 40, speed: 0, neutral: true, heading: 0, current: { speed: 1, toward, decay: 1e6 } });
      const world = new World(sim);
      world.add([ship({ id: 'net', kind: 'fishing', speed: 0, route: [[350, 0]], trawl: { distance: 350, width: 35, top: 25, bottom: 55 } })]);
      sim.systems.snag.catch('net');
      const events: string[] = [];
      for (let i = 0; i < 240 * 100; i++) {
        world.step();
        for (const e of world.drainEvents()) events.push(e.kind);
      }
      return { sim, events };
    };
    // The current from astern: before, the net only held against the speed through the water, and the boat went off
    // with the current (240 m here) while still "held".
    const astern = held(0);
    expect(astern.sim.systems.snag.holder).toBe('net');
    expect(Math.hypot(astern.sim.y[0]!, astern.sim.y[1]!)).toBeLessThan(30);
    // The current on the beam carries it sideways out of the net, which lets go after `SNAG.slip` metres.
    const abeam = held(Math.PI / 2);
    expect(abeam.sim.systems.snag.holder).toBeNull();
    expect(abeam.events).toContain('freed');
  });
});
