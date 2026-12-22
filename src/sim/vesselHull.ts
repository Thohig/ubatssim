/**
 * The ships' hull and mass for the collision. From the Swift port (milestone 10).
 *
 * The hull is a prism: a box L × B from the freeboard down to the draft, with a wedge bow (the forward
 * `bowFraction` of the length) where the beam goes from B to 0. The shape is convex, so the penetration of a point
 * inside it is the least distance to one of its planes. The mass is ρ·L·B·T·C_B, and the added mass and damping
 * come from Clarke's and Söding's formulas (config/collision.ts).
 */
import { COLLISION } from './config/collision';
import type { Vec3 } from './math/vec3';
import type { VesselDef } from './vessel';

/** A ship's hull form in its own axes: x forward, y starboard, z down from the waterline [m]. */
export interface VesselHull {
  length: number;
  beam: number;
  draft: number;
  freeboard: number;
  /** The bow's length [m]. */
  bowLength: number;
}

/** The hull form for a ship in the configuration. */
export function vesselHull(def: VesselDef): VesselHull {
  return {
    length: def.length,
    beam: def.beam,
    draft: def.draft,
    freeboard: Math.max(COLLISION.minFreeboard, COLLISION.freeboardRatio * def.draft),
    bowLength: COLLISION.bowFraction * def.length,
  };
}

/** Where the bow's wedge starts, x [m]. */
export const bowStart = (h: VesselHull): number => h.length / 2 - h.bowLength;

/** Half the beam [m] at x (0 outside the hull). */
export function halfBeam(h: VesselHull, x: number): number {
  if (x < -h.length / 2 || x > h.length / 2) return 0;
  if (x <= bowStart(h)) return h.beam / 2;
  return ((h.beam / 2) * (h.length / 2 - x)) / h.bowLength;
}

/**
 * The hull's corners, for the contact the other way round (the ship's points inside the submarine's hull,
 * systems/shipContact.ts): the stem, the middle of each bow side, the shoulders, the quarters and the middle of the
 * transom, from the waterline down to the keel. A hull narrower than the distance between the submarine's own rings of
 * contact points (a sailing yacht) otherwise passes between them.
 */
export function vesselContactPoints(h: VesselHull): Vec3[] {
  const half = h.length / 2;
  const b = h.beam / 2;
  const x0 = bowStart(h);
  const plan: [number, number][] = [[half, 0], [x0 + h.bowLength / 2, b / 2], [x0 + h.bowLength / 2, -b / 2], [x0, b], [x0, -b], [-half, b], [-half, -b], [-half, 0]];
  const pts: Vec3[] = [];
  // At most `pointSpacing` apart from the waterline to the keel: a stem is an edge, and points only at its ends
  // would press a hull lying between them down or up instead of aside.
  const levels = Math.max(1, Math.ceil(h.draft / COLLISION.pointSpacing));
  for (let i = 0; i <= levels; i++) for (const [x, y] of plan) pts.push([x, y, (h.draft * i) / levels]);
  return pts;
}

/** A point inside a ship's hull: how deep [m] and the hull's outward normal there, in the world (NED). */
export interface VesselPenetration {
  depth: number;
  normal: Vec3;
}

/**
 * `vesselPenetration(hull, north, east, heading, p)`: the penetration of a point in the world [m, NED] into a ship
 * with its middle at (north, east) in the waterline and heading `heading` [rad], or null outside the hull.
 */
export function vesselPenetration(hull: VesselHull, north: number, east: number, heading: number, p: Vec3): VesselPenetration | null {
  const ch = Math.cos(heading);
  const sh = Math.sin(heading);
  const dn = p[0] - north;
  const de = p[1] - east;
  const x = dn * ch + de * sh;
  const y = -dn * sh + de * ch;
  const z = p[2];
  const half = hull.length / 2;
  if (x < -half || x > half || z < -hull.freeboard || z > hull.draft) return null;
  const ay = Math.abs(y);
  if (ay >= halfBeam(hull, x)) return null;
  const side = y < 0 ? -1 : 1;
  // The distance to each plane, with the normal in the ship's axes.
  let best = half + x;
  let n0 = -1; // the transom
  let n1 = 0;
  let n2 = 0;
  const consider = (d: number, nx: number, ny: number, nz: number) => {
    if (d < best) {
      best = d;
      n0 = nx;
      n1 = ny;
      n2 = nz;
    }
  };
  consider(hull.draft - z, 0, 0, 1); // the bottom
  consider(z + hull.freeboard, 0, 0, -1); // the deck
  consider(hull.beam / 2 - ay, 0, side, 0); // the side
  // The bow's side: the line through (bowStart, B/2) and (L/2, 0), normal ∝ (B/2, bowLength).
  if (hull.bowLength > 0) {
    const len = Math.hypot(hull.beam / 2, hull.bowLength);
    const nx = hull.beam / 2 / len;
    const ny = hull.bowLength / len;
    consider(nx * (bowStart(hull) - x) + ny * (hull.beam / 2 - ay), nx, side * ny, 0);
  }
  return { depth: best, normal: [n0 * ch - n1 * sh, n0 * sh + n1 * ch, n2] };
}

/** A ship's mass and inertia in three degrees of freedom (surge, sway, yaw), and the damping in sway and yaw. */
export interface VesselMass {
  /** The displacement ρ·L·B·T·C_B [kg]. */
  mass: number;
  /** m − X_u̇ [kg]. */
  surge: number;
  /** m − Y_v̇ [kg]. */
  sway: number;
  /** I_z − N_ṙ [kg m²]. */
  yaw: number;
  /** −Y′_v and −N′_r (positive) [–]: Y_v = Y′_v·½ρL²U, N_r = N′_r·½ρL⁴U. */
  swayDamping: number;
  yawDamping: number;
  rho: number;
  length: number;
}

/** From the ship's dimensions and kind, in water of density `rho` [kg/m³]. */
export function vesselMass(def: VesselDef, rho: number): VesselMass {
  const L = def.length;
  const B = def.beam;
  const T = def.draft;
  const cb = COLLISION.blockCoefficient[def.kind];
  const volume = L * B * T * cb;
  const m = rho * volume;
  // [Söding 1982]: −X_u̇ = 2.7·ρ·∇^(5/3)/L².
  const xu = (2.7 * rho * Math.pow(volume, 5 / 3)) / (L * L);
  // [Clarke 1983], with T/L and B/T, B/L.
  const tl = Math.PI * (T / L) * (T / L);
  const yv = tl * (1 + (0.16 * cb * B) / T - 5.1 * (B / L) * (B / L));
  const nr = tl * (1 / 12 + (0.017 * cb * B) / T - (0.33 * B) / L);
  const half3 = 0.5 * rho * L * L * L;
  const iz = m * (COLLISION.yawGyration * L) * (COLLISION.yawGyration * L);
  return {
    mass: m,
    surge: m + xu,
    // The formulas can give a negative added mass for short, broad hulls: none then.
    sway: m + Math.max(0, yv) * half3,
    yaw: iz + Math.max(0, nr) * half3 * L * L,
    swayDamping: tl * (1 + (0.4 * cb * B) / T),
    yawDamping: tl * (0.25 + (0.039 * B) / T - (0.56 * B) / L),
    rho,
    length: L,
  };
}

/** The damping's rates [1/s] in sway and yaw at the speed U [m/s] (U ≥ `dampingSpeed`). */
export function vesselDecay(p: VesselMass, speed: number): { sway: number; yaw: number } {
  const U = Math.max(COLLISION.dampingSpeed, Math.abs(speed));
  const L = p.length;
  const yv = p.swayDamping * 0.5 * p.rho * L * L * U;
  const nr = Math.max(0, p.yawDamping) * 0.5 * p.rho * L * L * L * L * U;
  return { sway: yv / p.sway, yaw: nr / p.yaw };
}
