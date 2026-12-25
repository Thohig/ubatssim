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
import { interiorItems } from './interior';

export type StationId = 'periscope' | 'helm' | 'ballast' | 'plot' | 'sonar';
/** The stations in the order ←/→ and the Plats button go through them, with their names. */
export const STATION_ORDER: readonly StationId[] = ['periscope', 'helm', 'ballast', 'plot', 'sonar'];
export const STATION_NAME: Record<StationId, string> = { periscope: T`Periskopet`, helm: T`Pulpeten`, ballast: T`Ballastpanelen`, plot: T`Plottbordet`, sonar: T`Sonarhytten` };
/** What a tap on a station's screen opens: a helm panel, or the chart or the sonar. */
export type StationPanel = 'manoeuvre' | 'ballast' | 'chart' | 'sonar';

export interface Station {
  id: StationId;
  name: string;
  eye: Vec3;
  yaw: number;
  pitch: number;
  /** The screen there and what a tap on it opens (null: none). */
  panel: StationPanel | null;
}

/** Eye height above the deck [m]. */
const EYE = 1.62;

/** The stations, in `STATION_ORDER`. */
export function controlStations(cfg: SubmarineConfig): Station[] {
  const c = cfg.compartments.find((x) => x.id === 'control')!;
  const [x0, x1] = c.xRange;
  const up = c.decks[0]!.floor;
  const z = up - EYE;
  const per = cfg.periscope.base[0];
  return [
    // At the periscope well, on its port side, looking forward along the room to the helm.
    { id: 'periscope', name: STATION_NAME.periscope, eye: [per + 0.5, -0.6, z], yaw: -0.25, pitch: -0.1, panel: null },
    // Between the two seats at the helm and planes console, its screens ahead.
    { id: 'helm', name: STATION_NAME.helm, eye: [x1 - 2.65, -1.4, z + 0.05], yaw: 0, pitch: -0.15, panel: 'manoeuvre' },
    // The ballast panel on the port side.
    { id: 'ballast', name: STATION_NAME.ballast, eye: [x0 + 3.0, 0.35, z], yaw: -Math.PI / 2, pitch: -0.24, panel: 'ballast' },
    // Standing at the plot table, looking down on it.
    { id: 'plot', name: STATION_NAME.plot, eye: [x0 + 4.8, 0.75, z - 0.08], yaw: -Math.PI / 2, pitch: -0.5, panel: 'chart' },
    // In the door of the sonar cabin.
    { id: 'sonar', name: STATION_NAME.sonar, eye: [x0 + 0.9, 0.25, z + 0.07], yaw: -Math.PI / 2, pitch: -0.08, panel: 'sonar' },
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
  /** The pace to a station or to a tapped place on the deck [m/s]. */
  glide: 2.2,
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
  const free = (i: number, j: number) => i >= 0 && j >= 0 && i < nx && j < ny && canStand(w, px(i), py(j));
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
