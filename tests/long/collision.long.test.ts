// The collision with ships with the boat (from the Swift port, milestone 10): the contact force on the boat
// (src/sim/systems/shipContact.ts), the reaction on the ship (src/sim/vessel.ts), the damage (src/sim/world.ts) and
// the log (src/control/controller.ts). The quick parts are in tests/collision.test.ts.
import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { COLLISION } from '../../src/sim/config/collision';
import { SUBMARINE } from '../../src/sim/config/submarine';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';
import type { Vessel, VesselDef, VesselKind } from '../../src/sim/vessel';
import { World } from '../../src/sim/world';

const noCurrent = { speed: 0, toward: 0, decay: 1 };
const steps = (s: number) => Math.round(s * 100);

// The ships here keep no lookout (`lookout: false`): these are the tests of the blow itself and of what the ship does after it.
const ship = (kind: VesselKind, L: number, B: number, T: number, route: [number, number][], speed = 0, id = 'f', name = 'fartyget'): VesselDef => ({
  id, name, kind, length: L, beam: B, draft: T, speed, turnRate: 0.02, route, repeat: 'loop', propellerRps: 1, blades: 4, lookout: false,
});

/** A fishing boat (18 m) and a freighter (120 m) lying still across the boat's course 60 m north. */
const fishingBoat = () => ship('fishing', 18, 6, 3, [[60, 0], [60, 100]]);
const freighter = () => ship('freighter', 120, 18, 7, [[60, 0], [60, 100]]);

/** The boat at 4 m going north at `speed` m/s against a ship; the propeller stopped, so that it glides into it. */
function ram(def: VesselDef, speed: number, init: Partial<InitialConditions> = {}): { s: Simulation; w: World } {
  const s = new Simulation({ depth: 4, heading: 0, speed, neutral: true, current: noCurrent, ...init });
  s.commands.rps = 0;
  const w = new World(s);
  w.add([def]);
  return { s, w };
}

/** The ship's speed north [m/s]. */
const northward = (v: Vessel) => v.state.speed * Math.cos(v.state.heading) - v.state.sway * Math.sin(v.state.heading);

/** Runs until the boat first touches the ship (at most `max` s); gives the time. */
function untilContact(w: World, max = 60): number | null {
  for (let i = 0; i < steps(max); i++) {
    w.step();
    if (w.collision) return w.sub.t;
  }
  return null;
}

/**
 * Runs until the boat first touches the ship and the blow's energy is counted: the damage and the event come when the
 * hulls have closed, at most `COLLISION.blowTime` s after the first touch.
 */
function untilBlow(w: World, max = 60): number | null {
  const t = untilContact(w, max);
  for (let i = 0; i < steps(COLLISION.blowTime) + 1; i++) w.step();
  return t;
}

describe('the contact force on the boat', () => {
  it('a light boat under a ship lying still is pressed in no more than a few cm and does not bounce', () => {
    // The top of the sail 0.3 m under the keel; the boat light, so that it rises against the ship and lies there.
    const draft = 7;
    const sail = SUBMARINE.hull.sail;
    const depth = draft + 0.3 - (sail.position[2] - sail.height / 2);
    const s = new Simulation({ depth, mainBallastFill: 0.99, current: noCurrent });
    const w = new World(s);
    w.add([ship('freighter', 120, 18, draft, [[0, 0], [0, 100]])]);
    let pen = 0;
    const rates: number[] = [];
    for (let i = 0; i < steps(60); i++) {
      w.step();
      pen = Math.max(pen, s.systems.shipContact.impulses[0]?.penetration ?? 0);
      if (i >= steps(40)) rates.push(s.kinematics().depthRate);
    }
    expect(w.collision).not.toBeNull(); // lies against it
    expect(pen).toBeGreaterThan(0);
    expect(pen).toBeLessThan(0.05);
    expect(rates.every((r) => Math.abs(r) < 0.01)).toBe(true); // no bounce
    expect(w.vessels[0]!.state.sinking).toBe(false);
  });

  it('a ship running over the boat at periscope depth pushes it down and drags it along', () => {
    const run = (withShip: boolean) => {
      const s = new Simulation({ depth: 10, neutral: true, current: noCurrent });
      const w = new World(s);
      if (withShip) w.add([ship('freighter', 120, 18, 7, [[-300, 0], [2000, 0]], 5)]);
      let depth = 0;
      let pen = 0;
      let rate = 0;
      for (let i = 0; i < steps(70); i++) {
        w.step();
        depth = Math.max(depth, s.y[2]!);
        pen = Math.max(pen, s.systems.shipContact.impulses[0]?.penetration ?? 0);
        rate = Math.max(rate, Math.abs(s.y[10]!), Math.abs(s.y[11]!), Math.abs(s.y[12]!));
        expect(s.y.every(Number.isFinite)).toBe(true);
      }
      return { depth, north: s.y[0]!, pen, rate };
    };
    const without = run(false);
    const withShip = run(true);
    expect(withShip.depth).toBeGreaterThan(without.depth + 1); // down
    expect(withShip.north).toBeGreaterThan(without.north + 0.5); // with the ship, north
    expect(withShip.pen).toBeGreaterThan(0);
    expect(withShip.pen).toBeLessThan(0.3); // stable at 1/100 s: a few dm at most
    expect(withShip.rate).toBeLessThan(0.2); // no violent angular rates
  });

  it('no force deep down', () => {
    const s = new Simulation({ depth: 40, neutral: true, current: noCurrent });
    const w = new World(s);
    w.add([ship('freighter', 120, 18, 7, [[-300, 0], [2000, 0]], 5)]);
    let seen = false;
    for (let i = 0; i < steps(120); i++) {
      w.step();
      seen ||= s.systems.shipContact.obstacles.length > 0;
      expect(s.systems.shipContact.impulses.every((r) => r.points === 0)).toBe(true);
    }
    expect(seen).toBe(true); // the ship was tried
    expect(w.collision).toBeNull();
    expect(w.drainEvents().some((e) => e.kind === 'collision')).toBe(false);
  });
});

describe('the reaction on the ship', () => {
  it('the momentum (the boat plus the ship) is kept during the blow, and the energy decreases', () => {
    const { s, w } = ram(fishingBoat(), 3);
    // The boat's mass in surge, with the added mass.
    const ms = s.massProperties.mass + s.MA.get(0, 0);
    let before = { p: 0, e: 0 };
    while (!w.collision && s.t < 60) {
      before = { p: ms * s.y[7]!, e: 0.5 * ms * s.y[7]! * s.y[7]! };
      w.step();
    }
    for (let i = 0; i < steps(1.5); i++) w.step();
    const v = w.vessels[0]!;
    const vn = northward(v);
    const after = ms * s.y[7]! + v.physics.sway * vn;
    const energy =
      0.5 * ms * s.y[7]! * s.y[7]! + 0.5 * v.physics.sway * v.state.sway * v.state.sway + 0.5 * v.physics.surge * v.state.speed * v.state.speed + 0.5 * v.physics.yaw * v.state.yawRate * v.state.yawRate;
    expect(vn).toBeGreaterThan(0.5); // the fishing boat is pushed north
    expect(Math.abs(after - before.p) / before.p).toBeLessThan(0.05); // kept, except the damping and the drag
    expect(energy).toBeLessThan(before.e); // the blow takes energy
  });

  it('a fishing boat is pushed aside, a freighter hardly', () => {
    const push = (d: VesselDef) => {
      const { w } = ram(d, 3);
      untilContact(w);
      let most = 0;
      for (let i = 0; i < steps(3); i++) {
        w.step();
        most = Math.max(most, northward(w.vessels[0]!));
      }
      return most;
    };
    expect(push(fishingBoat())).toBeGreaterThan(1.5);
    expect(push(freighter())).toBeLessThan(0.3);
  });
});

describe('the damage', () => {
  const compartmentOf = (w: World) => {
    for (const e of w.drainEvents()) if (e.kind === 'collision') return e.compartment;
    return null;
  };

  it('the hole is in the compartment the blow strikes: the bow in the fore room, the sail in the control room, the stern in the motor room', () => {
    // The bow at 3 m/s against a freighter.
    const a = ram(freighter(), 3);
    untilBlow(a.w);
    expect(compartmentOf(a.w)).toBe('fore');
    // The stern: astern at 2 m/s against a freighter to the south.
    const b = ram(ship('freighter', 120, 18, 7, [[-60, 0], [-60, 100]]), -2);
    untilBlow(b.w);
    expect(compartmentOf(b.w)).toBe('motor');
    // The sail: a ship at 5 m/s over the boat at 12 m (the hull's top clears the keel at 7 m).
    const s3 = new Simulation({ depth: 12, neutral: true, current: noCurrent });
    const w3 = new World(s3);
    w3.add([ship('freighter', 120, 18, 7, [[-300, 0], [2000, 0]], 5)]);
    untilBlow(w3, 120);
    expect(compartmentOf(w3)).toBe('control');
    expect(s3.systems.flooding.compartments.find((c) => c.id === 'control')!.holeArea).toBeGreaterThan(0);
  });

  it('the area grows with the speed; a light touch makes no hole', () => {
    const hole = (speed: number) => {
      const { s, w } = ram(freighter(), speed);
      untilBlow(w);
      return s.systems.flooding.compartments.reduce((a, c) => a + c.holeArea, 0);
    };
    expect(hole(0.2)).toBe(0);
    expect(hole(1.5)).toBeGreaterThan(0);
    expect(hole(3)).toBeGreaterThan(2 * hole(1.5));
  });

  it('a small ship taking a hard blow sinks; a light blow or a big ship does not', () => {
    const sank = (d: VesselDef, speed: number) => {
      const { w } = ram(d, speed);
      untilBlow(w);
      return w.vessels[0]!.state.sinking;
    };
    expect(sank(fishingBoat(), 3)).toBe(true);
    expect(sank(fishingBoat(), 1)).toBe(false);
    expect(sank(freighter(), 4)).toBe(false);
  });

  it('one blow at a time: a contact that lets go and catches again within two seconds is the same blow', () => {
    const s = new Simulation({ depth: 10, neutral: true, current: noCurrent });
    const w = new World(s);
    w.add([ship('freighter', 120, 18, 7, [[-300, 0], [2000, 0]], 5)]);
    const blows: number[] = [];
    for (let i = 0; i < steps(70); i++) {
      w.step();
      for (const e of w.drainEvents()) if (e.kind === 'collision') blows.push(s.t);
    }
    expect(blows.length).toBeGreaterThan(0);
    for (let i = 1; i < blows.length; i++) expect(blows[i]! - blows[i - 1]!).toBeGreaterThan(COLLISION.episodeGap);
  });
});

describe('the threshold for a small ship to sink (COLLISION.sinkEnergy, 5 J per kg of its mass)', () => {
  // The area's real small ships (src/control/areas.ts): the fishing boat 18 × 6 × 3 m (183 t) and the sailing yacht
  // 11 × 3.6 × 1.9 m (29 t), lying still across the boat's course. Measured: the fishing boat takes 4.6 J/kg at
  // 2.4 m/s and 5.4 at 2.6; the yacht 4.5 at 2.0 and 5.4 at 2.2.
  const rammed = (def: VesselDef, depth: number, speed: number) => {
    const c = new Controller(new Simulation({ depth, heading: 0, speed, neutral: true, current: noCurrent }));
    c.sim.commands.rps = 0;
    c.world.add([def]);
    for (let i = 0; i < steps(14); i++) c.step();
    const blow = c.log.find((e) => e.text.startsWith('Kollision med'));
    const v = c.world.vessels[0]!;
    return { c, v, perKg: (blow?.energy ?? 0) / v.physics.mass };
  };
  const cases: [string, () => VesselDef, number, number, number][] = [
    ['fiskebåten', () => ship('fishing', 18, 6, 3, [[45, 0], [45, 3000]], 0, 'f', 'fiskebåten'), 4, 2.4, 2.6],
    ['segelbåten', () => ship('sail', 11, 3.6, 1.9, [[45, 0], [45, 3000]], 0, 's', 'segelbåten'), 2.5, 2.0, 2.2],
  ];
  for (const [name, def, depth, under, over] of cases) {
    it(`${name}: a blow just under the threshold and it backs and stops; just over and it sinks`, () => {
      const a = rammed(def(), depth, under);
      expect(a.v.physics.mass).toBeLessThan(COLLISION.sinkableMass);
      expect(a.perKg).toBeGreaterThan(0.85 * COLLISION.sinkEnergy);
      expect(a.perKg).toBeLessThan(COLLISION.sinkEnergy);
      expect(a.v.state.sinking).toBe(false);
      expect(a.v.stop).not.toBeNull();
      const Name = `${name[0]!.toUpperCase()}${name.slice(1)}`;
      expect(logged(a.c, `${Name} backar och stannar.`)).toBe(true);
      expect(logged(a.c, 'sjunker')).toBe(false);
      const b = rammed(def(), depth, over);
      expect(b.perKg).toBeGreaterThan(COLLISION.sinkEnergy);
      expect(b.perKg).toBeLessThan(1.15 * COLLISION.sinkEnergy);
      expect(b.v.state.sinking).toBe(true);
      expect(logged(b.c, `${Name} tar in vatten och sjunker.`)).toBe(true);
      expect(logged(b.c, 'backar och stannar')).toBe(false);
    });
  }

  it('the threshold is 5 J/kg', () => {
    expect(COLLISION.sinkEnergy).toBe(5);
  });
});

/** The controller with the boat at 4 m going north at `speed` m/s, against `defs`. */
function control(speed: number, defs: VesselDef[]): Controller {
  const c = new Controller(new Simulation({ depth: 4, heading: 0, speed, neutral: true, current: noCurrent }));
  c.world.add(defs);
  return c;
}
const run = (c: Controller, s: number) => {
  for (let i = 0; i < steps(s); i++) c.step();
};
const logged = (c: Controller, part: string) => c.log.some((e) => e.text.includes(part));

describe('the log after a collision', () => {
  const freighterAt = (north: number) => ship('freighter', 120, 18, 7, [[north, 0], [north, 3000]], 0, 'a', 'M/S Ett');

  it('the collision, the ship backing and stopping, and the leak', () => {
    const c = control(3, [freighterAt(60)]);
    run(c, 30);
    expect(logged(c, 'Kollision med M/S Ett!')).toBe(true);
    expect(logged(c, 'M/S Ett backar och stannar.')).toBe(true);
    expect(logged(c, 'Läckage i förrum (kollision)!')).toBe(true);
  });

  it('a light touch: the hull held', () => {
    const c = control(0.2, [freighterAt(40)]);
    run(c, 90);
    expect(logged(c, 'Kollision med M/S Ett!')).toBe(true);
    expect(logged(c, 'Skrovet höll. Ingen läcka.')).toBe(true);
    expect(logged(c, 'Läckage')).toBe(false);
  });

  it('a fishing boat that is rammed sinks', () => {
    const c = control(3, [ship('fishing', 18, 6, 3, [[60, 0], [60, 3000]], 0, 'f', 'fiskebåten')]);
    run(c, 30);
    expect(logged(c, 'Kollision med fiskebåten!')).toBe(true);
    expect(logged(c, 'Fiskebåten tar in vatten och sjunker.')).toBe(true);
  });

  it('one line per blow, not one per step', () => {
    const c = control(3, [freighterAt(60)]);
    run(c, 30);
    const blows = c.log.filter((e) => e.text.startsWith('Kollision med')).length;
    expect(blows).toBeGreaterThanOrEqual(1);
    expect(blows).toBeLessThan(5);
  });
});
