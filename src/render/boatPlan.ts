/**
 * The way through the boat as data, without Three.js: the doors in the bulkheads and the ladders between the
 * floors. The cutaway and the control room cut the doors from it, interior.ts builds the ladders, and the tests
 * walk it from the fore room to the motor room (controlRoom.data.ts has the walking on each deck).
 *
 * Body frame (FRD): x forward, y starboard, z down [m].
 */
import type { SubmarineConfig } from '../sim/config/submarine';

export interface Doorway {
  /** The bulkhead it is in, and the compartments forward and aft of it. */
  x: number;
  fore: string;
  aft: string;
  /** The opening's middle, from the centre line. */
  y: number;
  /** The sill: the higher of the two floors. */
  sill: number;
}

/** The watertight doors' opening: width and height [m]. */
export const DOOR = { width: 0.7, height: 1.7 } as const;

/**
 * The doors' places across the boat, from forward (the order of `Telemetry.doors`): starboard of the helm console,
 * port of the plot table and the bunks, and on the centre line, between the generators and between the diesels.
 */
const DOOR_Y = [0.75, -0.75, 0, 0] as const;

export function doorways(cfg: SubmarineConfig): Doorway[] {
  return cfg.compartments.slice(1).map((aft, i) => {
    const fore = cfg.compartments[i]!;
    return { x: fore.xRange[0], fore: fore.id, aft: aft.id, y: DOOR_Y[i]!, sill: Math.min(fore.decks[0]!.floor, aft.decks[0]!.floor) };
  });
}

export interface Ladder {
  /** The compartment it stands in. */
  space: string;
  /** Steps down from a door's sill to a lower floor, or an upright ladder through a hatch in the deck above. */
  kind: 'steps' | 'hatch';
  /** Its top and its foot: where one stands before and after it. */
  top: readonly [number, number, number];
  foot: readonly [number, number, number];
}

/** How far a flight of steps reaches along the boat, and how wide the ladders are [m]. */
export const STEPS = { length: 0.75, width: 0.56, rise: 0.25 } as const;
/** How near a bulkhead one stands [m]. */
export const AT_BULKHEAD = 0.35;
/** The hatch in the control room's deck to the pump room: x, y, and its side [m]. */
export const PUMP_HATCH = { x: 7.0, y: 1.25, size: 0.7 } as const;

/** The ladders: at every door whose sill is above the floor inside it, and down to the pump room. */
export function ladders(cfg: SubmarineConfig): Ladder[] {
  const out: Ladder[] = [];
  const floor = (id: string, i = 0) => cfg.compartments.find((c) => c.id === id)!.decks[i]!.floor;
  for (const d of doorways(cfg)) {
    for (const [space, way] of [[d.fore, 1], [d.aft, -1]] as const) {
      if (floor(space) - d.sill < 0.1) continue;
      out.push({ space, kind: 'steps', top: [d.x, d.y, d.sill], foot: [d.x + way * (STEPS.length + AT_BULKHEAD), d.y, floor(space)] });
    }
  }
  const { x, y } = PUMP_HATCH;
  // One steps off it inboard, where the pump room is highest.
  out.push({ space: 'control', kind: 'hatch', top: [x, y - 0.7, floor('control')], foot: [x, y - 0.7, floor('control', 1)] });
  return out;
}
