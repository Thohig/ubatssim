/**
 * The boat's interior for the cutaway view, as data: every space (the
 * pressure hull's compartments and decks, the tanks, and the free-flooding
 * spaces outside the pressure hull) and the equipment in them. No people.
 * Pure (no Three.js): cutaway.ts builds the meshes, the tests check that
 * everything lies where it belongs and that the doors and the ladders
 * (boatPlan.ts) can be reached.
 *
 * Body frame (FRD): x forward, y starboard, z down [m]. The side cut removes
 * the starboard half, so what tells most stands on the port side (y < 0);
 * the starboard side is seen from above, in the clear boat and from inside.
 * What lies on the centre line is shown cut in two.
 */
import type { SubmarineConfig } from '../sim/config/submarine';
import { PUMP_HATCH, STEPS, ladders } from './boatPlan';
import { T } from '../i18n/mark';
import { hullRadius } from '../sim/hull';
import type { Vec3 } from '../sim/math/vec3';

export type Material = 'steel' | 'deck' | 'furniture' | 'console' | 'screen' | 'battery' | 'engine' | 'electric' | 'pipe' | 'air' | 'fabric';

export type Shape =
  | { type: 'box'; size: Vec3 }
  /** A cylinder along a body axis. */
  | { type: 'cylinder'; radius: number; length: number; axis: 'x' | 'y' | 'z' };

export interface Item {
  /** The space it stands in (see `spaces`). */
  space: string;
  shape: Shape;
  /** Centre, body frame [m]. */
  at: Vec3;
  material: Material;
  /** Passes through the pressure hull (mast trunks, shaft): not checked against it. */
  throughHull?: boolean;
  /** Part of a ladder or a hatch: one climbs it, so it is not in the way of the walking. */
  climb?: boolean;
  /** Turns with the propeller shaft. */
  shaft?: boolean;
}

/** A space the player can tap: a compartment, a tank or a space outside the pressure hull. */
export interface Space {
  id: string;
  name: string;
  /** What is there, for the information box. */
  description: string;
  kind: 'compartment' | 'tank' | 'outside';
}

/** Spaces outside the pressure hull [x range along the body, m]. */
export const OUTSIDE = {
  sonar: { name: T`Sonardom`, xRange: [26.5, 30] as [number, number], description: T`Fritt flödande för. Bogsonarens hydrofoner lyssnar efter fartyg.` },
  sail: { name: T`Tornet`, xRange: [4.5, 11.5] as [number, number], description: T`Fritt flödande torn med periskopmast, snorkel- och antennmaster och den öppna bryggan överst.` },
  aftPeak: { name: T`Akterpik`, xRange: [-30, -27] as [number, number], description: T`Fritt flödande akter med styrmaskinerna för roder och djuproder och axelgenomföringen.` },
} as const;

const COMPARTMENT_TEXT: Record<string, string> = {
  fore: T`Bogsonarens elektronik i skåp längs sidorna, förråd och lastlucka. Trimtanken för ligger under durken.`,
  control: T`Övre däck: periskopbrunn, roder- och djuproderpulpet, ballastpanel, plottbord, sonar- och radiohytt. Nedre däck, genom luckan i durken: pumprummet, HP-luftflaskorna och kompressorerna.`,
  living: T`Övre däck: mäss, kabyss, gunrum, tvättrum och kojer. Nedre däck: batterirummet med cellerna som driver huvudmotorn. Kompenseringstanken ligger under.`,
  engine: T`Två dieselmotorer med generatorer som laddar batteriet vid snorkling.`,
  motor: T`Huvudmotorn (elmotor), ställverket och axeln akterut. Trimtanken akter ligger under durken.`,
};

const TANK_TEXT: Record<string, string> = {
  mainBallast: T`Huvudballasttank utanför tryckskrovet. Fylls genom att ventilerna öppnas och blåses tom med tryckluft.`,
  trim: T`Trimtank under durken. Vatten pumpas mellan för och akter för att trimma stampvinkeln.`,
  compensating: T`Kompenseringstank. Vatten pumpas in från havet eller ut för att göra ubåten neutral.`,
};

/** Every space, for taps and the information box. */
export function spaces(cfg: SubmarineConfig): Space[] {
  return [
    ...cfg.compartments.map((c) => ({ id: c.id, name: c.name, description: COMPARTMENT_TEXT[c.id] ?? '', kind: 'compartment' as const })),
    ...cfg.tanks.map((t) => ({ id: t.id, name: t.name, description: TANK_TEXT[t.kind] ?? '', kind: 'tank' as const })),
    ...Object.entries(OUTSIDE).map(([id, o]) => ({ id, name: o.name, description: o.description, kind: 'outside' as const })),
  ];
}

/** Half the pressure hull's width at height z [m]. */
const halfWidth = (cfg: SubmarineConfig, z: number) => Math.sqrt(Math.max(0, cfg.hull.pressureHullRadius ** 2 - z * z));

/** True if a body point lies inside a tank's shape. */
function inTank(def: SubmarineConfig['tanks'][number], p: Vec3): boolean {
  const d: Vec3 = [p[0] - def.position[0], p[1] - def.position[1], p[2] - def.position[2]];
  if (def.shape.type === 'box') {
    const [sx, sy, sz] = def.shape.size;
    return Math.abs(d[0]) <= sx / 2 && Math.abs(d[1]) <= sy / 2 && Math.abs(d[2]) <= sz / 2;
  }
  return Math.abs(d[0]) <= def.shape.length / 2 && d[1] * d[1] + d[2] * d[2] <= def.shape.radius ** 2;
}

/**
 * The space at a body point (a tap on the cut face), or null outside the
 * boat. Tanks first, then the pressure hull's compartments, then the
 * free-flooding spaces.
 */
export function spaceAt(cfg: SubmarineConfig, p: Vec3): string | null {
  const [x, y, z] = p;
  for (const t of cfg.tanks) if (inTank(t, p)) return t.id;
  const [px0, px1] = cfg.hull.pressureHullX;
  if (x >= px0 && x <= px1 && y * y + z * z <= cfg.hull.pressureHullRadius ** 2) {
    return cfg.compartments.find((c) => x >= c.xRange[0] && x <= c.xRange[1])?.id ?? null;
  }
  const s = cfg.hull.sail;
  if (Math.abs(x - s.position[0]) <= s.length / 2 && z < 0 && z >= s.position[2] - s.height / 2 - 1) return 'sail';
  if (Math.abs(x) > cfg.hull.length / 2 || y * y + z * z > hullRadius(cfg.hull, x) ** 2) return null;
  if (x >= OUTSIDE.sonar.xRange[0]) return 'sonar';
  if (x <= OUTSIDE.aftPeak.xRange[1]) return 'aftPeak';
  return null;
}

/**
 * The space a line of sight (from `eye` along `dir`, body frame) means when nothing is cut away (the clear boat):
 * the one where the line passes nearest the boat's centre line, which is where a cut from that side would be, or
 * else the first one it goes through (the sail, or a ballast tank's side). Null when it misses the boat.
 */
export function spaceAlong(cfg: SubmarineConfig, eye: Vec3, dir: Vec3): string | null {
  const at = (s: number): Vec3 => [eye[0] + dir[0] * s, eye[1] + dir[1] * s, eye[2] + dir[2] * s];
  const across = dir[1] * dir[1] + dir[2] * dir[2];
  const nearest = across > 1e-9 ? -(eye[1] * dir[1] + eye[2] * dir[2]) / across : -1;
  const id = nearest > 0 ? spaceAt(cfg, at(nearest)) : null;
  if (id !== null) return id;
  const length = Math.hypot(...dir);
  const reach = Math.hypot(...eye) + cfg.hull.length;
  for (let d = 0; d < reach; d += 0.1) {
    const hit = spaceAt(cfg, at(d / length));
    if (hit !== null) return hit;
  }
  return null;
}

/**
 * The equipment, by space. Shapes are boxes and cylinders; repeated things
 * (bunks, battery cells, cabinets) are generated.
 */
export function interiorItems(cfg: SubmarineConfig): Item[] {
  const items: Item[] = [];
  const box = (space: string, at: Vec3, size: Vec3, material: Material, extra: Partial<Item> = {}) =>
    items.push({ space, at, shape: { type: 'box', size }, material, ...extra });
  const cyl = (space: string, at: Vec3, radius: number, length: number, axis: 'x' | 'y' | 'z', material: Material, extra: Partial<Item> = {}) =>
    items.push({ space, at, shape: { type: 'cylinder', radius, length, axis }, material, ...extra });
  const deck = (id: string, i: number) => cfg.compartments.find((c) => c.id === id)!.decks[i]!.floor;
  const comp = (id: string) => cfg.compartments.find((c) => c.id === id)!.xRange;
  /** Something of height h standing on the floor at z: its centre height. */
  const on = (floor: number, h: number) => floor - h / 2;

  // Floors: a plate across the hull's width at each deck's height.
  for (const c of cfg.compartments) {
    for (const d of c.decks) {
      const w = 2 * halfWidth(cfg, d.floor + 0.08) - 0.1; // as wide as the hull allows at the plate's underside
      box(c.id, [(c.xRange[0] + c.xRange[1]) / 2, 0, d.floor + 0.04], [c.xRange[1] - c.xRange[0] - 0.1, w, 0.08], 'deck');
    }
  }

  // The ladders (boatPlan.ts): steps from the doors with a high sill, and the upright one under the pump room's hatch.
  for (const l of ladders(cfg)) {
    const drop = l.foot[2] - l.top[2];
    if (l.kind === 'steps') {
      const n = Math.round(drop / STEPS.rise);
      const way = Math.sign(l.foot[0] - l.top[0]);
      for (let i = 1; i < n; i++) {
        box(l.space, [l.top[0] + way * ((i - 0.5) / (n - 1)) * STEPS.length, l.top[1], l.top[2] + (i * drop) / n], [STEPS.length / (n - 1), STEPS.width, 0.04], 'steel', { climb: true });
      }
    } else {
      const { x, y, size } = PUMP_HATCH;
      box(l.space, [x, y, l.top[2] - 0.015], [size, size, 0.03], 'steel', { climb: true });
      for (const s of [-1, 1]) cyl(l.space, [x + s * 0.2, y, (l.top[2] + 0.1 + l.foot[2]) / 2], 0.025, drop - 0.1, 'z', 'steel', { climb: true });
      for (let z = l.top[2] + 0.35; z < l.foot[2] - 0.1; z += 0.28) cyl(l.space, [x, y, z], 0.018, 0.4, 'x', 'steel', { climb: true });
    }
  }

  // ---- Fore room: the bow sonar's electronics, stores and the loading hatch.
  {
    const [x0, x1] = comp('fore');
    const floor = deck('fore', 0);
    // Cabinets for the bow array's electronics, along both sides.
    for (const y of [-1.4, 1.4]) for (let x = x0 + 1.2; x < x1 - 1.5; x += 1.4) box('fore', [x, y, on(floor, 1.8)], [1.1, 0.6, 1.8], 'electric');
    box('fore', [x0 + 0.8, -1.4, on(floor, 1.8)], [0.6, 0.8, 1.8], 'console'); // the sonar's own console
    cyl('fore', [x0 + 4, -0.9, -2.35], 0.35, 0.3, 'z', 'steel'); // loading hatch
    // Stores on shelves over the cabinets, and the crates that are not stowed yet, right forward.
    for (const y of [-1.5, 1.5]) box('fore', [(x0 + x1) / 2 - 0.3, y, floor - 2.3], [5.0, 0.6, 0.05], 'furniture');
    for (let x = x0 + 1.6; x < x1 - 2.4; x += 0.9) for (const y of [-1.5, 1.5]) box('fore', [x, y, floor - 2.5], [0.6, 0.45, 0.35], 'fabric');
    box('fore', [x1 - 0.7, 0.9, on(floor, 0.7)], [0.8, 0.9, 0.7], 'furniture');
    box('fore', [x1 - 0.7, -0.8, on(floor, 0.5)], [0.8, 0.7, 0.5], 'furniture');
  }

  // ---- Control room.
  {
    const [x0, x1] = comp('control');
    const up = deck('control', 0);
    const low = deck('control', 1);
    const per = cfg.periscope.base;
    // Periscope well and the conning tower trunk up into the sail (through the hull).
    cyl('control', [per[0], 0, (up + per[2]) / 2], 0.28, up - per[2], 'z', 'pipe', { throughHull: true });
    cyl('control', [per[0] + 1.2, 0, (up - 7) / 2], 0.2, up + 7, 'z', 'pipe', { throughHull: true }); // snorkel/antenna mast
    cyl('control', [cfg.bridge.deck[0] + 0.6, 0, (up + cfg.bridge.deck[2]) / 2], 0.42, up - cfg.bridge.deck[2], 'z', 'steel', { throughHull: true });
    // Ship control: helm and planes console with two seats, screens above.
    box('control', [x1 - 0.8, -1.4, on(up, 0.9)], [0.9, 1.6, 0.9], 'console');
    box('control', [x1 - 0.55, -1.4, up - 1.25], [0.08, 1.4, 0.6], 'screen');
    for (const y of [-1.85, -0.95]) {
      box('control', [x1 - 1.7, y, on(up, 0.45)], [0.5, 0.5, 0.45], 'fabric');
      box('control', [x1 - 1.95, y, on(up, 1.1)], [0.08, 0.5, 0.65], 'fabric');
    }
    // Ballast control panel on the port side, plot table, sonar and radio cabin.
    box('control', [x0 + 3.0, -1.95, on(up, 1.4)], [2.0, 0.25, 1.4], 'console');
    box('control', [x0 + 3.0, -1.8, up - 1.1], [1.6, 0.06, 0.5], 'screen');
    box('control', [x0 + 4.8, -0.7, on(up, 0.9)], [1.4, 1.0, 0.9], 'furniture'); // plot table
    box('control', [x0 + 1.9, -1.0, on(up, 1.8)], [0.05, 1.4, 1.8], 'steel'); // cabin wall
    box('control', [x0 + 0.9, -1.85, on(up, 1.1)], [1.2, 0.5, 1.1], 'console'); // sonar console
    box('control', [x0 + 0.9, -1.6, up - 1.4], [1.0, 0.06, 0.45], 'screen');
    box('control', [x0 + 0.9, -0.9, on(up, 0.45)], [0.45, 0.45, 0.45], 'fabric');
    // Starboard: the navigation console and the radio rack (seen in the control room view and from above).
    box('control', [x1 - 3.6, 1.75, on(up, 1.3)], [1.2, 0.5, 1.3], 'console');
    box('control', [x1 - 3.6, 1.48, up - 1.05], [1.0, 0.05, 0.4], 'screen');
    box('control', [x0 + 1.6, 1.85, on(up, 1.5)], [1.0, 0.4, 1.5], 'electric');
    // Lower deck: pumps, pipes and the HP air bottles.
    for (const x of [x1 - 2.5, x1 - 1.4]) cyl('control', [x, -1.0, on(low, 0.8)], 0.28, 0.8, 'z', 'engine');
    box('control', [x1 - 2.0, -1.6, low - 1.1], [3.0, 0.1, 0.1], 'pipe');
    for (const z of [low - 0.35, low - 0.85])
      for (const y of [-1.5, -1.05, -0.6]) cyl('control', [x0 + 3.0, y, z], 0.21, 3.2, 'x', 'air');
  }

  // The pump room's starboard side: the two compressors that fill the bottles, the drain pump and its starter.
  {
    const [x0, x1] = comp('control');
    const low = deck('control', 1);
    for (const x of [x0 + 1.2, x0 + 2.4]) {
      box('control', [x, 1.35, on(low, 0.5)], [0.9, 0.6, 0.5], 'engine');
      cyl('control', [x, 1.35, low - 0.7], 0.16, 0.7, 'x', 'air');
    }
    cyl('control', [x1 - 1.6, 1.3, on(low, 0.7)], 0.28, 0.7, 'z', 'engine');
    box('control', [x1 - 2.7, 1.55, on(low, 1.1)], [0.7, 0.35, 1.1], 'electric');
    box('control', [x0 + 5.0, 2.1, low - 1.1], [8.0, 0.1, 0.1], 'pipe');
  }

  // ---- Living and battery spaces.
  {
    const [x0, x1] = comp('living');
    const up = deck('living', 0);
    const low = deck('living', 1);
    // Mess: table and benches; galley; bunks in two tiers; lockers.
    box('living', [x1 - 1.9, -0.9, on(up, 0.75)], [2.0, 0.9, 0.06], 'furniture');
    box('living', [x1 - 1.9, -0.9, on(up, 0.72) + 0.36], [0.1, 0.1, 0.7], 'steel');
    for (const y of [-1.6, -0.2]) box('living', [x1 - 1.9, y, on(up, 0.45)], [2.0, 0.4, 0.45], 'fabric');
    box('living', [x1 - 4.0, -1.85, on(up, 0.9)], [1.6, 0.6, 0.9], 'steel'); // galley
    box('living', [x1 - 4.0, -1.8, up - 1.45], [1.6, 0.35, 0.5], 'furniture'); // cupboards
    for (const x of [x0 + 1.0, x0 + 2.95])
      for (const z of [up - 0.45, up - 1.25]) {
        box('living', [x, -1.75, z], [1.9, 0.7, 0.12], 'furniture');
        box('living', [x, -1.75, z - 0.1], [1.8, 0.6, 0.08], 'fabric'); // mattress
      }
    box('living', [x0 + 0.25, -1.2, on(up, 1.8)], [0.4, 0.9, 1.8], 'steel'); // lockers
    // Starboard: the wardroom's table and sofa, the washroom, bunks in two tiers, lockers.
    box('living', [x1 - 1.4, 1.35, on(up, 0.72)], [1.4, 0.6, 0.06], 'furniture');
    box('living', [x1 - 1.4, 1.35, on(up, 0.69)], [0.1, 0.1, 0.69], 'steel');
    box('living', [x1 - 1.4, 1.95, on(up, 0.45)], [1.8, 0.45, 0.45], 'fabric');
    box('living', [x1 - 3.4, 1.48, on(up, 1.8)], [1.3, 0.8, 1.8], 'steel');
    for (const x of [x0 + 1.3, x0 + 3.3])
      for (const z of [up - 0.45, up - 1.25]) {
        box('living', [x, 1.75, z], [1.9, 0.7, 0.12], 'furniture');
        box('living', [x, 1.75, z - 0.1], [1.8, 0.6, 0.08], 'fabric');
      }
    // Battery room: rows of cells.
    for (let x = x0 + 0.4; x <= x1 - 0.4; x += 0.42)
      for (let y = -1.85; y <= 1.86; y += 0.37) box('living', [x, y, on(low, 1.0)], [0.36, 0.31, 1.0], 'battery');
  }

  // ---- Engine room: two diesel generators, the snorkel induction and exhaust.
  {
    const [x0, x1] = comp('engine');
    const floor = deck('engine', 0);
    for (const y of [-1.05, 1.05]) {
      box('engine', [x0 + 3.5, y, on(floor, 1.4)], [3.4, 0.9, 1.4], 'engine');
      for (let x = x0 + 2.1; x <= x0 + 4.9; x += 0.7) box('engine', [x, y, on(floor, 1.4) - 0.85], [0.5, 0.6, 0.3], 'steel'); // cylinder heads
      cyl('engine', [x1 - 1.0, y, on(floor, 1.2)], 0.55, 1.6, 'x', 'electric'); // generator
    }
    // The snorkel induction, up through the hull over the port generator: clear of the way to the door.
    cyl('engine', [x1 - 1.6, -1.05, (floor - 2.4) / 2 - 0.4], 0.17, 2.6, 'z', 'pipe', { throughHull: true });
    box('engine', [x0 + 0.5, -1.6, on(floor, 1.6)], [0.6, 0.6, 1.6], 'console'); // engine control
    cyl('engine', [x0 + 0.9, 1.55, on(floor, 1.4)], 0.42, 1.4, 'z', 'steel'); // fuel day tank
    // Exhaust pipes over the diesels, and the ventilation trunk between them.
    for (const y of [-1.05, 1.05]) cyl('engine', [x0 + 3.6, y, floor - 2.6], 0.14, 4.4, 'x', 'pipe');
    box('engine', [(x0 + x1) / 2, 0, floor - 3.6], [6.5, 0.6, 0.25], 'steel');
  }

  // ---- Motor room: main motor, switchboards, shaft.
  {
    const [x0, x1] = comp('motor');
    const floor = deck('motor', 0);
    cyl('motor', [x0 + 2.8, 0, 0], 1.05, 3.0, 'x', 'electric');
    box('motor', [x1 - 1.4, -1.85, on(floor, 1.8)], [2.0, 0.4, 1.8], 'console'); // switchboards
    box('motor', [x1 - 1.4, -1.62, on(floor, 1.8) - 0.3], [1.8, 0.05, 0.6], 'screen');
    // Starboard: the workbench with its tool board, and the propulsion's cooling.
    box('motor', [x1 - 1.4, 1.95, on(floor, 0.9)], [2.0, 0.5, 0.9], 'furniture');
    box('motor', [x1 - 1.4, 2.17, floor - 1.45], [1.8, 0.06, 0.7], 'steel');
    for (const y of [-2.0, 2.0]) box('motor', [x0 + 1.5, y, on(floor, 1.4)], [0.9, 0.4, 1.4], 'electric');
    for (const x of [x0 + 1.9, x0 + 3.7]) cyl('motor', [x, 0, -1.3], 0.22, 0.9, 'y', 'pipe');
    box('motor', [x0 + 0.6, 0, on(floor, 0.8)], [0.6, 1.0, 0.8], 'steel'); // thrust bearing
  }
  // Shaft from the motor through the aft end to the propeller (turns with it).
  {
    const x0 = cfg.propulsion.position[0];
    const x1 = comp('motor')[0] + 1.3;
    cyl('motor', [(x0 + x1) / 2, 0, 0], 0.16, x1 - x0, 'x', 'pipe', { throughHull: true, shaft: true });
  }

  // ---- Outside the pressure hull.
  cyl('sonar', [28.0, 0, 0], 1.1, 1.8, 'x', 'electric'); // hydrophone array
  for (const a of [0, 1, 2, 3, 4, 5]) {
    const ang = (a / 6) * 2 * Math.PI;
    box('sonar', [28.0, 1.25 * Math.cos(ang), 1.25 * Math.sin(ang)], [1.6, 0.12, 0.12], 'screen');
  }
  for (const y of [-0.4, 0.4]) cyl('aftPeak', [-27.3, y, 0.25], 0.12, 0.8, 'x', 'engine'); // steering rams
  // Sail: the bridge cockpit floor and the hatch.
  const s = cfg.hull.sail;
  box('sail', [cfg.bridge.deck[0], 0, cfg.bridge.deck[2] + 0.04], [2.2, 0.9, 0.08], 'deck');
  cyl('sail', [cfg.bridge.deck[0] + 0.6, 0, cfg.bridge.deck[2] + 0.1], 0.45, 0.12, 'z', 'steel');
  box('sail', [s.position[0] - 2.4, 0, s.position[2]], [0.06, 0.8, s.height - 0.6], 'steel'); // inner frame
  return items;
}

/** The corners of an item (boxes) or points around its ends (cylinders), body frame. For the tests. */
export function itemExtremes(item: Item): Vec3[] {
  const [cx, cy, cz] = item.at;
  if (item.shape.type === 'box') {
    const [sx, sy, sz] = item.shape.size;
    const out: Vec3[] = [];
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) out.push([cx + (a * sx) / 2, cy + (b * sy) / 2, cz + (c * sz) / 2]);
    return out;
  }
  const { radius: r, length: l, axis } = item.shape;
  const out: Vec3[] = [];
  for (const e of [-l / 2, l / 2])
    for (let k = 0; k < 8; k++) {
      const u = r * Math.cos((k * Math.PI) / 4);
      const v = r * Math.sin((k * Math.PI) / 4);
      if (axis === 'x') out.push([cx + e, cy + u, cz + v]);
      else if (axis === 'y') out.push([cx + u, cy + e, cz + v]);
      else out.push([cx + u, cy + v, cz + e]);
    }
  return out;
}
