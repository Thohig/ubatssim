/**
 * The control room view (Manöverrum) as data, without Three.js: where the
 * camera stands at each station, which panel a tap on the station's screen
 * opens, and what the log lines mean in the room (shaking, alarm lamp).
 * controlRoom.ts builds and draws the room, views.ts moves between the
 * stations, the tests check that every eye is in the room and clear of the
 * furniture.
 *
 * Body frame (FRD): x forward, y starboard, z down [m]. `yaw` is positive to
 * starboard and `pitch` upwards, relative to the bow (as the bridge look).
 */
import type { SubmarineConfig } from '../sim/config/submarine';
import type { Vec3 } from '../sim/math/vec3';
import { T } from '../i18n/mark';
import { AT_BULKHEAD, DOOR, PUMP_HATCH, STEPS, doorways, ladders } from './boatPlan';
import { interiorItems } from './interior';

export type StationId = 'periscope' | 'helm' | 'ballast' | 'plot' | 'sonar' | 'pumps' | 'living' | 'engine' | 'motor' | 'fore';
/** The stations in the order ←/→ and the Plats button go through them, with their names. */
export const STATION_ORDER: readonly StationId[] = ['periscope', 'helm', 'ballast', 'plot', 'sonar', 'pumps', 'living', 'engine', 'motor', 'fore'];
export const STATION_NAME: Record<StationId, string> = { periscope: T`Periskopet`, helm: T`Pulpeten`, ballast: T`Ballastpanelen`, plot: T`Plottbordet`, sonar: T`Sonarhytten`, pumps: T`Pumparna`, living: T`Mässen`, engine: T`Dieslarna`, motor: T`Huvudmotorn`, fore: T`Förrådet` };
/** What a tap on a station's screen opens: a helm panel, or the chart or the sonar. */
export type StationPanel = 'manoeuvre' | 'ballast' | 'chart' | 'sonar';

export interface Station {
  id: StationId;
  name: string;
  /** The compartment it is in, and its deck there (0 when not said, 1 the pump room). */
  space: string;
  deck?: number;
  eye: Vec3;
  yaw: number;
  pitch: number;
  /** The screen there and what a tap on it opens (null: none). */
  panel: StationPanel | null;
}

/** Eye height above the deck [m]. */
export const EYE = 1.62;

/** The stations, in `STATION_ORDER`: the control room's, then one in each of the other rooms. */
export function controlStations(cfg: SubmarineConfig): Station[] {
  const c = cfg.compartments.find((x) => x.id === 'control')!;
  const [x0, x1] = c.xRange;
  const up = c.decks[0]!.floor;
  const z = up - EYE;
  const per = cfg.periscope.base[0];
  /** A station in another room, `from` its after or forward bulkhead. */
  const inRoom = (id: StationId, from: 'aft' | 'fwd', dx: number, y: number, yaw: number, pitch: number): Station => {
    const q = cfg.compartments.find((x) => x.id === id)!;
    return { id, name: STATION_NAME[id], space: id, eye: [from === 'aft' ? q.xRange[0] + dx : q.xRange[1] - dx, y, q.decks[0]!.floor - EYE], yaw, pitch, panel: null };
  };
  return [
    // At the periscope well, on its port side, looking forward along the room to the helm.
    { id: 'periscope', name: STATION_NAME.periscope, space: 'control', eye: [per + 0.5, -0.6, z], yaw: -0.25, pitch: -0.1, panel: null },
    // Between the two seats at the helm and planes console, its screens ahead.
    { id: 'helm', name: STATION_NAME.helm, space: 'control', eye: [x1 - 2.65, -1.4, z + 0.05], yaw: 0, pitch: -0.15, panel: 'manoeuvre' },
    // The ballast panel on the port side.
    { id: 'ballast', name: STATION_NAME.ballast, space: 'control', eye: [x0 + 3.0, 0.35, z], yaw: -Math.PI / 2, pitch: -0.24, panel: 'ballast' },
    // Standing at the plot table, looking down on it.
    { id: 'plot', name: STATION_NAME.plot, space: 'control', eye: [x0 + 4.8, 0.75, z - 0.08], yaw: -Math.PI / 2, pitch: -0.5, panel: 'chart' },
    // In the door of the sonar cabin.
    { id: 'sonar', name: STATION_NAME.sonar, space: 'control', eye: [x0 + 0.9, 0.25, z + 0.07], yaw: -Math.PI / 2, pitch: -0.08, panel: 'sonar' },
    // Down in the pump room by the ladder, looking forward at the pumps.
    { id: 'pumps', name: STATION_NAME.pumps, space: 'control', deck: 1, eye: [PUMP_HATCH.x + 1.2, 0.35, c.decks[1]!.floor - EYE], yaw: -0.35, pitch: -0.25, panel: null },
    // Just inside the door from the control room, looking aft through the living spaces.
    inRoom('living', 'fwd', 0.6, 0.5, Math.PI, -0.12),
    // At the after end of the engine room, looking forward between the diesels.
    inRoom('engine', 'aft', 1.0, 0, 0, -0.15),
    // Right aft beside the shaft, looking forward along the main motor.
    inRoom('motor', 'aft', 0.75, 1.3, -0.3, -0.25),
    // Aft in the fore room, looking forward between the cabinets.
    inRoom('fore', 'aft', 1.6, 0.2, 0, -0.08),
  ];
}

/** A screen's face: centre, the texture's right and up (unit vectors), and its size [m] (body frame). */
export interface ScreenFace {
  panel: StationPanel;
  center: Vec3;
  right: Vec3;
  up: Vec3;
  width: number;
  height: number;
}

/**
 * The screens, just in front of the screens in interior.ts: the helm
 * console's facing aft, the ballast panel's and the sonar's facing
 * starboard, and the chart on the plot table's top (port side up, so it
 * reads from the starboard side).
 */
export function screenFaces(cfg: SubmarineConfig): ScreenFace[] {
  const c = cfg.compartments.find((x) => x.id === 'control')!;
  const [x0, x1] = c.xRange;
  const up = c.decks[0]!.floor;
  return [
    { panel: 'manoeuvre', center: [x1 - 0.6, -1.4, up - 1.25], right: [0, 1, 0], up: [0, 0, -1], width: 1.36, height: 0.58 },
    { panel: 'ballast', center: [x0 + 3.0, -1.765, up - 1.1], right: [1, 0, 0], up: [0, 0, -1], width: 1.56, height: 0.48 },
    { panel: 'sonar', center: [x0 + 0.9, -1.565, up - 1.4], right: [1, 0, 0], up: [0, 0, -1], width: 0.98, height: 0.44 },
    { panel: 'chart', center: [x0 + 4.8, -0.7, up - 0.905], right: [1, 0, 0], up: [0, -1, 0], width: 1.36, height: 0.97 },
  ];
}

/** How far the look may tilt from a station's own direction [rad]; it turns all the way round. */
export const LOOK_PITCH = 1.0;

// ------------------------------------------------------------ walking

/** Walking in the room. */
export const WALK = {
  /** Walking pace with the keys [m/s]. */
  speed: 1.4,
  /** The pace to a station or to a tapped place on the deck [m/s], and the longest a way through the boat takes [s]. */
  glide: 2.2,
  longest: 7,
  /** How near the body comes to the furniture [m]. */
  margin: 0.2,
  /** The grid the way round the furniture is found on [m]. */
  cell: 0.1,
  /** A turn of the look counts as this much way when going to a station [m/rad]. */
  turn: 0.6,
  /** The eye's bob: height [m] and the length of a step [m]. */
  bob: 0.02,
  stride: 1.4,
} as const;

/**
 * Where an eye may stand on a deck (body x and y [m]): within the room and the hull, and clear of the
 * furniture by `WALK.margin`. From the same items the room is drawn from (interior.ts), so that new furniture is
 * in the way without more data.
 */
export interface WalkSpace {
  x0: number;
  x1: number;
  /** The hull's side at eye height: |y| stays within it. */
  yMax: number;
  /** The eye's height while walking, body z [m]. */
  z: number;
  /** The furniture's footprints with the margin: boxes [x0, x1, y0, y1] and circles [x, y, r]. */
  boxes: readonly (readonly [number, number, number, number])[];
  circles: readonly (readonly [number, number, number])[];
}

/** The walking on a compartment's deck (0 the upper one): the control room's upper deck unless said otherwise. */
export function walkSpace(cfg: SubmarineConfig, space = 'control', deck = 0): WalkSpace {
  const c = cfg.compartments.find((x) => x.id === space)!;
  const floor = c.decks[deck]!.floor;
  const z = floor - EYE;
  const reach = cfg.hull.pressureHullRadius - 0.4;
  const m = WALK.margin;
  const boxes: [number, number, number, number][] = [];
  const circles: [number, number, number][] = [];
  for (const it of interiorItems(cfg)) {
    if (it.space !== space || it.material === 'deck' || it.climb) continue;
    const [x, y, at] = it.at;
    const s = it.shape;
    const half = s.type === 'box' ? s.size[2] / 2 : s.axis === 'z' ? s.length / 2 : s.radius;
    // Overhead things (above the eye) and the lower deck's (under the floor) are no obstacle.
    if (!(at + half > z - 0.1 && at - half < floor - 0.05)) continue;
    if (s.type === 'box') boxes.push([x - s.size[0] / 2 - m, x + s.size[0] / 2 + m, y - s.size[1] / 2 - m, y + s.size[1] / 2 + m]);
    else if (s.axis === 'z') circles.push([x, y, s.radius + m]);
    else if (s.axis === 'x') boxes.push([x - s.length / 2, x + s.length / 2, y - s.radius - m, y + s.radius + m]);
    else boxes.push([x - s.radius - m, x + s.radius + m, y - s.length / 2, y + s.length / 2]);
  }
  return { x0: c.xRange[0] + 0.35, x1: c.xRange[1] - 0.35, yMax: Math.sqrt(reach * reach - z * z), z, boxes, circles };
}

/**
 * The deck under a place (body z [m]): each room's upper floor, the sill in a door, and down the steps from it.
 * With `deck` 1 the pump room's.
 */
export function floorAt(cfg: SubmarineConfig, x: number, y: number, deck = 0): number {
  if (deck === 1) return cfg.compartments.find((q) => q.id === 'control')!.decks[1]!.floor;
  for (const l of ladders(cfg)) {
    if (l.kind !== 'steps') continue;
    const along = (x - l.top[0]) * Math.sign(l.foot[0] - l.top[0]);
    if (along >= 0 && along < STEPS.length && Math.abs(y - l.top[1]) < STEPS.width / 2 + 0.1) return l.top[2] + ((l.foot[2] - l.top[2]) * along) / STEPS.length;
  }
  const c = cfg.compartments.find((q) => x >= q.xRange[0]) ?? cfg.compartments[cfg.compartments.length - 1]!;
  return c.decks[0]!.floor;
}

/** An eye's height (body z [m]) while walking at a place. */
export const eyeHeight = (cfg: SubmarineConfig, x: number, y: number, deck = 0): number => floorAt(cfg, x, y, deck) - EYE;

/** A place on the way through the boat: on the main decks (0) or in the pump room (1). */
export interface Leg {
  x: number;
  y: number;
  deck: number;
}

/**
 * Whether an eye is under the control room's deck, or on its way through the hatch: the pump room is shown and the
 * hatch stands open.
 */
export function underDeck(cfg: SubmarineConfig, eye: Vec3): boolean {
  const c = cfg.compartments.find((q) => q.id === 'control')!;
  return eye[0] > c.xRange[0] && eye[0] < c.xRange[1] && eye[2] > c.decks[0]!.floor - EYE + 0.15;
}

/** Whether a place is on the hatch to the pump room (or at the ladder under it). */
export const atHatch = (x: number, y: number): boolean => Math.abs(x - PUMP_HATCH.x) < PUMP_HATCH.size / 2 && Math.abs(y - PUMP_HATCH.y) < PUMP_HATCH.size / 2;

/** The way through the hatch from a deck to the other one: beside it, on to it, down or up the ladder, and off it. */
export function hatchLegs(cfg: SubmarineConfig, from: number): Leg[] {
  const l = ladders(cfg).find((q) => q.kind === 'hatch')!;
  const { x, y } = PUMP_HATCH;
  return [{ x: l.top[0], y: l.top[1], deck: from }, { x, y, deck: from }, { x, y, deck: 1 - from }, { x: l.foot[0], y: l.foot[1], deck: 1 - from }];
}

/**
 * Where an eye may stand in the whole boat, from the fore room to the motor room: every compartment's upper deck,
 * with the bulkheads in the way but for the doors that are not `shut` (from forward). The steps are walked along,
 * not on to from the side.
 */
export function boatWalk(cfg: SubmarineConfig, shut: readonly boolean[] = []): WalkSpace {
  const decks = cfg.compartments.map((c) => ({ c, walk: walkSpace(cfg, c.id) }));
  const yMax = Math.max(...decks.map((d) => d.walk.yMax));
  const far = yMax + 1;
  const boxes: (readonly [number, number, number, number])[] = [];
  const circles: (readonly [number, number, number])[] = [];
  for (const { c, walk } of decks) {
    boxes.push(...walk.boxes);
    circles.push(...walk.circles);
    // The hull's sides where the deck lies high.
    if (walk.yMax < yMax) boxes.push([c.xRange[0], c.xRange[1], walk.yMax, far], [c.xRange[0], c.xRange[1], -far, -walk.yMax]);
  }
  doorways(cfg).forEach((d, i) => {
    const [a, b] = [d.x - AT_BULKHEAD, d.x + AT_BULKHEAD];
    if (shut[i]) boxes.push([a, b, -far, far]);
    else boxes.push([a, b, -far, d.y - DOOR.width / 2 + WALK.margin], [a, b, d.y + DOOR.width / 2 - WALK.margin, far]);
  });
  for (const l of ladders(cfg)) {
    if (l.kind !== 'steps') continue;
    const end = l.top[0] + Math.sign(l.foot[0] - l.top[0]) * (STEPS.length + 0.1);
    const [a, b] = [Math.min(l.top[0], end), Math.max(l.top[0], end)];
    const [y, side, out] = [l.top[1], 0.2, STEPS.width / 2 + WALK.margin];
    boxes.push([a, b, y - out, y - side], [a, b, y + side, y + out]);
  }
  return { x0: decks[decks.length - 1]!.walk.x0, x1: decks[0]!.walk.x1, yMax, z: walkSpace(cfg).z, boxes, circles };
}

/** Whether an eye may stand at (x, y); `pad` [m] keeps it that much further from the furniture (the sides aside). */
export function canStand(w: WalkSpace, x: number, y: number, pad = 0): boolean {
  if (x < w.x0 || x > w.x1 || Math.abs(y) > w.yMax) return false;
  for (const b of w.boxes) if (x > b[0] - pad && x < b[1] + pad && y > b[2] - pad && y < b[3] + pad) return false;
  for (const c of w.circles) if (Math.hypot(x - c[0], y - c[1]) < c[2] + pad) return false;
  return true;
}

/** A step (dx, dy) from a place: all of it, or along the furniture it meets (one axis), or none. */
export function walkStep(w: WalkSpace, from: readonly [number, number], dx: number, dy: number): [number, number] {
  const [x, y] = from;
  if (canStand(w, x + dx, y + dy)) return [x + dx, y + dy];
  if (dx !== 0 && canStand(w, x + dx, y)) return [x + dx, y];
  if (dy !== 0 && canStand(w, x, y + dy)) return [x, y + dy];
  return [x, y];
}

/** Whether the straight line between two places is free, with a little to spare (it is sampled). */
function clearLine(w: WalkSpace, a: readonly [number, number], b: readonly [number, number]): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.03));
  for (let i = 1; i < n; i++) if (!canStand(w, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, 0.02)) return false;
  return true;
}

/**
 * The way from one place to another round the furniture: the corners to pass, the last one the goal (or the free
 * place nearest to it, within half a metre). Null when there is none. Breadth first on a grid of `WALK.cell`,
 * then straightened.
 */
export function walkPath(w: WalkSpace, from: readonly [number, number], to: readonly [number, number]): [number, number][] | null {
  const h = WALK.cell;
  const nx = Math.floor((w.x1 - w.x0) / h) + 1;
  const ny = Math.floor((2 * w.yMax) / h) + 1;
  const px = (i: number) => w.x0 + i * h;
  const py = (j: number) => -w.yMax + j * h;
  const known = new Int8Array(nx * ny);
  const free = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= nx || j >= ny) return false;
    const k = i * ny + j;
    if (known[k] === 0) known[k] = canStand(w, px(i), py(j)) ? 1 : -1;
    return known[k] === 1;
  };
  /** The free cell nearest to a place, within half a metre. */
  const cell = (p: readonly [number, number]): [number, number] | null => {
    const i0 = Math.round((p[0] - w.x0) / h);
    const j0 = Math.round((p[1] + w.yMax) / h);
    let best: [number, number] | null = null;
    let d = 0.5;
    for (let i = i0 - 5; i <= i0 + 5; i++) {
      for (let j = j0 - 5; j <= j0 + 5; j++) {
        const r = Math.hypot(px(i) - p[0], py(j) - p[1]);
        if (r < d && free(i, j)) {
          d = r;
          best = [i, j];
        }
      }
    }
    return best;
  };
  const a = cell(from);
  const b = cell(to);
  if (!a || !b) return null;
  const prev = new Int32Array(nx * ny).fill(-1);
  const start = a[0] * ny + a[1];
  const goal = b[0] * ny + b[1];
  prev[start] = start;
  const queue = [start];
  for (let q = 0; q < queue.length && prev[goal] === -1; q++) {
    const k = queue[q]!;
    const i = Math.floor(k / ny);
    const j = k % ny;
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        if (di === 0 && dj === 0) continue;
        const n = (i + di) * ny + j + dj;
        if (!free(i + di, j + dj) || prev[n] !== -1) continue;
        // Not across a corner.
        if (di !== 0 && dj !== 0 && (!free(i + di, j) || !free(i, j + dj))) continue;
        prev[n] = k;
        queue.push(n);
      }
    }
  }
  if (prev[goal] === -1) return null;
  const cells: [number, number][] = [];
  for (let k = goal; k !== start; k = prev[k]!) cells.push([px(Math.floor(k / ny)), py(k % ny)]);
  cells.reverse();
  if (canStand(w, to[0], to[1])) cells.push([to[0], to[1]]);
  // Straighten: from each corner on to the furthest one in a free line.
  const path: [number, number][] = [];
  let at: readonly [number, number] = canStand(w, from[0], from[1]) ? from : [px(a[0]), py(a[1])];
  let i = 0;
  while (i < cells.length) {
    let j = cells.length - 1;
    while (j > i && !clearLine(w, at, cells[j]!)) j--;
    path.push(cells[j]!);
    at = cells[j]!;
    i = j + 1;
  }
  return path;
}

/** How hard a log line shakes the room, 0…1, or 0: a grounding or a collision hard. */
export function shakeFor(text: string): number {
  if (/^Grundstötning/.test(text)) return 0.8;
  if (/^Kollision/.test(text)) return 0.8;
  return 0;
}

/**
 * A collision shakes the room by the blow's energy instead of the fixed 0.8 (`shakeFor`): √(E / 5 MJ), from 0.08
 * for a light touch to 1 for a freighter running into the boat at a couple of knots. From the Swift port
 * (milestone 10).
 */
export function collisionShake(energy: number): number {
  return Math.max(0.08, Math.min(1, Math.sqrt(energy / 5e6)));
}

/**
 * The first touch of a blow ("Smäll mot skrovet!", in the step the hulls meet) shakes the room by this share of what
 * the energy in the closing motion would give: the blow's own line, 0.3–1 s later, brings the shake up to the energy
 * that was counted, so that the room shakes once and not twice at full strength.
 */
export const FIRST_TOUCH_SHAKE = 0.5;
const FIRST_TOUCH = /^Smäll mot skrovet/;

/** How hard a log line with a blow's energy [J] shakes the room: the first touch's line by a share of it. */
export function blowShake(text: string, energy: number): number {
  return FIRST_TOUCH.test(text) ? FIRST_TOUCH_SHAKE * collisionShake(energy) : collisionShake(energy);
}

/** Whether a log line turns the alarm lamp on (for `ALARM_TIME`): the lines that sound the alarm. */
export function alarmFor(text: string): boolean {
  return /^Läckage i|^Skrovet kollapsade|nödblåsning|^Grundstötning|^Vatten över bryggan/.test(text);
}

/** How long a log line keeps the alarm lamp turning [s]. */
export const ALARM_TIME = 8;
/** How fast a shake dies away [1/s]. */
export const SHAKE_DECAY = 1.6;
