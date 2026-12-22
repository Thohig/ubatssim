// The collision with ships (from the Swift port, milestone 10): the ships' hull and mass (src/sim/vesselHull.ts),
// the ship's response to a blow and its crew (src/sim/vessel.ts), the hole (src/sim/world.ts) and the control
// room's shake. The runs with the boat are in tests/long/collision.long.test.ts.

import { describe, expect, it } from 'vitest';
import { AREA_INFO, AREA_ORDER } from '../src/control/areas';
import { collisionShake } from '../src/render/controlRoom.data';
import { ControlRoomFeed } from '../src/game/controlRoomFeed';
import { COLLISION } from '../src/sim/config/collision';
import { Vessel, type VesselDef, type VesselKind } from '../src/sim/vessel';
import { halfBeam, vesselMass, vesselPenetration, vesselDecay, type VesselHull } from '../src/sim/vesselHull';
import { collisionHole } from '../src/sim/world';

const hull: VesselHull = { length: 100, beam: 20, draft: 8, freeboard: 6.4, bowLength: 15 };

// The ships here keep no lookout (`lookout: false`): these are the tests of the blow itself and of what the ship does after it.
const ship = (kind: VesselKind, L: number, B: number, T: number, route: [number, number][], speed = 0): VesselDef => ({
  id: 'f', name: 'fartyget', kind, length: L, beam: B, draft: T, speed, turnRate: 0.02, route, repeat: 'loop', propellerRps: 1, blades: 4, lookout: false,
});

const steps = (s: number) => Math.round(s * 100);

describe("a ship's hull and mass", () => {
  it('points inside and outside: the box, the bow, the bottom and the deck', () => {
    expect(vesselPenetration(hull, 0, 0, 0, [0, 0, 4])).not.toBeNull();
    expect(vesselPenetration(hull, 0, 0, 0, [0, 11, 2])).toBeNull(); // outside the side
    expect(vesselPenetration(hull, 0, 0, 0, [0, 0, 8.1])).toBeNull(); // under the keel
    expect(vesselPenetration(hull, 0, 0, 0, [0, 0, -6.5])).toBeNull(); // above the deck
    expect(vesselPenetration(hull, 0, 0, 0, [-50.1, 0, 2])).toBeNull(); // astern of the transom
    expect(vesselPenetration(hull, 0, 0, 0, [50.1, 0, 2])).toBeNull(); // ahead of the stem
    // In the bow the hull is narrower: half the beam 10·(50 − 45)/15 ≈ 3.3 m at x = 45.
    expect(vesselPenetration(hull, 0, 0, 0, [45, 4.5, 2])).toBeNull();
    expect(vesselPenetration(hull, 0, 0, 0, [45, 3, 2])).not.toBeNull();
    expect(Math.abs(halfBeam(hull, 45) - 10 / 3)).toBeLessThan(1e-12);
  });

  it('the normal on the side, in the bottom and in the wedge, and turned with the heading', () => {
    const bottom = vesselPenetration(hull, 0, 0, 0, [0, 0, 7])!;
    expect(Math.abs(bottom.depth - 1)).toBeLessThan(1e-12);
    expect(bottom.normal).toEqual([0, 0, 1]);
    const stbd = vesselPenetration(hull, 0, 0, 0, [0, 9, 2])!;
    expect(Math.abs(stbd.depth - 1)).toBeLessThan(1e-12);
    expect(stbd.normal[0]).toBeCloseTo(0, 12);
    expect(stbd.normal[1]).toBeCloseTo(1, 12);
    const port = vesselPenetration(hull, 0, 0, 0, [0, -9, 2])!;
    expect(port.normal[1]).toBeCloseTo(-1, 12);
    // The wedge: the line through (35, 10) and (50, 0), the normal ∝ (10, 15).
    const wedge = vesselPenetration(hull, 0, 0, 0, [40, 2, 2])!;
    const len = Math.hypot(10, 15);
    expect(Math.abs(wedge.depth - ((10 / len) * (35 - 40) + (15 / len) * (10 - 2)))).toBeLessThan(1e-12);
    expect(Math.abs(wedge.normal[0] - 10 / len)).toBeLessThan(1e-12);
    expect(Math.abs(wedge.normal[1] - 15 / len)).toBeLessThan(1e-12);
    // Heading east: starboard is south.
    const east = vesselPenetration(hull, 100, 200, Math.PI / 2, [100 - 9, 200, 2])!;
    expect(Math.abs(east.normal[0] + 1)).toBeLessThan(1e-12);
    expect(Math.abs(east.normal[1])).toBeLessThan(1e-12);
    expect(Math.abs(east.depth - 1)).toBeLessThan(1e-9);
  });

  it('the mass is ρ·L·B·T·C_B; the added mass and the inertia are positive and reasonable in every area', () => {
    const d = ship('fishing', 18, 6, 3, [[60, 0], [60, 100]]);
    const m = vesselMass(d, 1025);
    expect(Math.abs(m.mass - 1025 * 18 * 6 * 3 * COLLISION.blockCoefficient.fishing)).toBeLessThan(1e-6);
    // Söding: −X_u̇ = 2.7ρ∇^(5/3)/L².
    const vol = 18 * 6 * 3 * COLLISION.blockCoefficient.fishing;
    expect(Math.abs(m.surge - m.mass - (2.7 * 1025 * Math.pow(vol, 5 / 3)) / (18 * 18))).toBeLessThan(1e-6);
    for (const area of AREA_ORDER) {
      for (const v of AREA_INFO[area].traffic) {
        const p = vesselMass(v, 1025);
        expect(p.surge > p.mass && p.surge < 1.3 * p.mass, `${v.id} in surge`).toBe(true);
        expect(p.sway > p.mass && p.sway < 2.5 * p.mass, `${v.id} in sway`).toBe(true);
        expect(p.yaw >= p.mass * (0.25 * v.length) ** 2, `${v.id} in yaw`).toBe(true);
        const k = vesselDecay(p, v.speed);
        expect(k.sway > 0 && k.yaw > 0, `${v.id} damped`).toBe(true);
      }
    }
  });
});

describe('the reaction on the ship', () => {
  it('the sway and rate of turn after a blow die out, and the ship goes on along its route', () => {
    const v = new Vessel(ship('ferry', 80, 14, 4, [[0, 0], [5000, 0]], 5));
    v.push([0, 2e5, 0], 1e6);
    expect(v.state.sway).toBeGreaterThan(0);
    expect(v.state.yawRate).toBeGreaterThan(0);
    for (let i = 0; i < steps(300); i++) v.step(0.01);
    expect(Math.abs(v.state.sway)).toBeLessThan(0.01);
    expect(Math.abs(v.state.yawRate)).toBeLessThan(1e-4);
    expect(Math.abs(v.state.speed - 5)).toBeLessThan(0.01);
  });
});

describe("the ship's crew after a collision", () => {
  it('backs until it lies still, lies still for a while and then goes on along the route', () => {
    const v = new Vessel(ship('freighter', 120, 18, 7, [[0, 0], [0, 3000]], 5));
    v.collided();
    expect(v.stop?.kind).toBe('stopping');
    let still: number | null = null;
    let t = 0;
    while (t < 400) {
      v.step(0.01);
      t += 0.01;
      if (still === null && v.stop?.kind === 'waiting') still = t;
      if (v.stop === null) break;
    }
    // 5 m/s at 0.3 m/s²: ~17 s.
    expect(still).not.toBeNull();
    expect(Math.abs(still! - 5 / COLLISION.crashStop)).toBeLessThan(1);
    expect(Math.abs(t - still! - COLLISION.standStill)).toBeLessThan(0.1);
    for (let i = 0; i < steps(60); i++) v.step(0.01);
    expect(Math.abs(v.state.speed - 5)).toBeLessThan(0.01);
  });

  it('a ship that is sinking does not stop', () => {
    const v = new Vessel(ship('freighter', 120, 18, 7, [[0, 0], [0, 3000]], 5));
    v.sink();
    v.collided();
    expect(v.stop).toBeNull();
  });
});

describe('the damage', () => {
  it('the hole grows with the energy, with a threshold and a largest hole', () => {
    expect(collisionHole(0)).toBe(0);
    expect(collisionHole(COLLISION.holeEnergy * 0.99)).toBe(0);
    expect(collisionHole(COLLISION.referenceEnergy)).toBe(COLLISION.referenceHole);
    expect(collisionHole(2 * COLLISION.referenceEnergy)).toBeGreaterThan(collisionHole(COLLISION.referenceEnergy));
    expect(collisionHole(1e12)).toBe(COLLISION.maxHole);
  });
});

describe('the control room after a collision', () => {
  it("shakes by the blow's energy", () => {
    expect(collisionShake(1e3)).toBe(0.08);
    expect(Math.abs(collisionShake(1.25e6) - 0.5)).toBeLessThan(1e-12);
    expect(collisionShake(5e7)).toBe(1);
    expect(collisionShake(2e6)).toBeGreaterThan(collisionShake(1e6));
    // The energy goes before the text: a light touch shakes a little, though the text alone gives 0.8.
    const f = new ControlRoomFeed();
    f.onLog('Kollision med M/S Ett!', 10, 1e5);
    expect(Math.abs(f.frame(10).shake - collisionShake(1e5))).toBeLessThan(1e-9);
    expect(collisionShake(1e5)).toBeLessThan(0.2);
  });
});
