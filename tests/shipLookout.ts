// Shared by the tests of the ships' lookout (tests/long/shipLookout.long.test.ts, shipDetourLand.long.test.ts).
import type { Simulation } from '../src/sim/simulation';
import type { Vessel, VesselDef } from '../src/sim/vessel';

export const steps = (s: number) => Math.round(s * 100);

/** No current: the boat lies where it is put. */
export const still = { speed: 0, toward: 0, decay: 50 };

/** A freighter of 120 × 18 × 7 m on a route. */
export const freighter = (route: [number, number][], speed = 5): VesselDef => ({
  id: 'f', name: 'fartyget', kind: 'freighter', length: 120, beam: 18, draft: 7, speed, turnRate: 0.02, route, repeat: 'loop', propellerRps: 1, blades: 4,
});

/** The least distance [m] between a ship's sides (its length × beam) and a boat's hull (its axis and radius), in the plane. */
export function hullGap(v: Vessel, sub: Simulation): number {
  const h = sub.kinematics().heading;
  const half = sub.cfg.hull.length / 2;
  const ch = Math.cos(v.state.heading);
  const sh = Math.sin(v.state.heading);
  let least = Infinity;
  for (let x = -half; x <= half; x += 2) {
    const dn = sub.y[0]! + x * Math.cos(h) - v.state.north;
    const de = sub.y[1]! + x * Math.sin(h) - v.state.east;
    const along = Math.max(0, Math.abs(dn * ch + de * sh) - v.def.length / 2);
    const across = Math.max(0, Math.abs(-dn * sh + de * ch) - v.def.beam / 2);
    least = Math.min(least, Math.hypot(along, across) - sub.cfg.hull.radius);
  }
  return least;
}
