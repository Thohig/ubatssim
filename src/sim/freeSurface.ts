/**
 * Free liquid surface in the tanks and in flooded compartments. The water's surface stays level in the world,
 * so when the boat heels or pitches the water moves towards the low side and gives a moment the same way: the
 * righting arm shrinks by ρ·i/Δ per free surface, i being the surface's second moment of area about its own
 * axis [F21 §4.1; the naval-architecture "virtual rise of G"]. The tank's water is still a point mass in the
 * mass properties; this is the moment from its shift. From the Swift port (milestone 9).
 */
import { FREE_SURFACE } from './config/submarine';
import type { TankDef } from './config/submarine';
import type { Vec3 } from './math/vec3';

/** A free liquid surface in body axes. */
export interface FreeSurface {
  /** The water's mass [kg] and volume [m³]. */
  mass: number;
  volume: number;
  /** The surface's second moment of area [m⁴] about an axis along body x (heel) and along y (pitch). */
  ix: number;
  iy: number;
  /** The surface's length along x and width along y [m]: the shift is limited by them. */
  length: number;
  width: number;
}

/** A rectangular surface l × b (l along x, b along y): i_x = l·b³/12, i_y = b·l³/12. */
export function rectSurface(mass: number, volume: number, l: number, b: number): FreeSurface {
  return { mass, volume, ix: (l * b * b * b) / 12, iy: (b * l * l * l) / 12, length: l, width: b };
}

/** The width of a level water surface in a circular section of radius r, at height h above the bottom [m]. */
export function chordWidth(r: number, h: number): number {
  const d = r - Math.min(2 * r, Math.max(0, h));
  return 2 * Math.sqrt(Math.max(0, r * r - d * d));
}

/** The free surface in a tank, or null for an empty or full tank. The tank fills from below along body z. */
export function tankFreeSurface(def: TankDef, water: number, rho: number): FreeSurface | null {
  if (def.volume <= 0) return null;
  const fill = water / def.volume;
  if (fill <= 0 || fill >= 1) return null;
  const shape = def.shape;
  if (shape.type === 'box') {
    // A box has the same surface at every height; near empty or full it is faded in.
    const edge = Math.min(1, fill / FREE_SURFACE.edge, (1 - fill) / FREE_SURFACE.edge);
    const s = rectSurface(water * rho, water, shape.size[0], shape.size[1]);
    return { ...s, ix: s.ix * edge, iy: s.iy * edge };
  }
  const b = chordWidth(shape.radius, 2 * shape.radius * fill);
  return b > 0 ? rectSurface(water * rho, water, shape.length, b) : null;
}

/**
 * The free surface in a flooded compartment (length along x, the pressure hull's radius), or null. The water stands
 * at 2R·fraction above the bottom, as in `Flooding`.
 */
export function compartmentFreeSurface(length: number, radius: number, water: number, volume: number, rho: number): FreeSurface | null {
  if (volume <= 0 || water <= 0 || water >= volume) return null;
  const b = chordWidth(radius, 2 * radius * (water / volume));
  return b > 0 ? rectSurface(water * rho, water, length, b) : null;
}

/**
 * `freeSurfaceMoment(surfaces, n, g)`: the moment [N·m, body axes] from the water's shift, n being gravity's
 * direction in the body (a unit vector down in the world). The water's centroid moves δ = (i_y·n_x, i_x·n_y)/(V·n_z)
 * (the surface normal to n), at most a sixth of the surface's length and width (a half-full box tilted until the
 * water is a wedge), and the weight m·g·n at that point gives the moment δ × m·g·n. Small angles: K = ρ·g·i_x·sin φ.
 */
export function freeSurfaceMoment(surfaces: readonly FreeSurface[], n: Vec3, g: number): Vec3 {
  // Upside down or on its side: no meaningful surface (and a division by n_z).
  if (n[2] < 0.1) return [0, 0, 0];
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (const s of surfaces) {
    if (s.volume <= 0) continue;
    const dx = Math.min(s.length / 6, Math.max(-s.length / 6, (s.iy * n[0]) / (s.volume * n[2])));
    const dy = Math.min(s.width / 6, Math.max(-s.width / 6, (s.ix * n[1]) / (s.volume * n[2])));
    const fx = s.mass * g * n[0];
    const fy = s.mass * g * n[1];
    const fz = s.mass * g * n[2];
    // δ × F with δ = (dx, dy, 0).
    mx += dy * fz;
    my -= dx * fz;
    mz += dx * fy - dy * fx;
  }
  return [mx, my, mz];
}
