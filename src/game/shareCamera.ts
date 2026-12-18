/**
 * The shared screen's common camera (docs/multiplayer.md, "Gemensam kamera"): when both players have the external
 * view and one camera can show both boats clearly, the two halves of the screen become one picture.
 *
 * Whether it can depends on what the camera would see. Each boat must be big enough in the picture: its length as
 * seen from the camera (shorter seen from ahead or astern, `seenShare`) at least `MERGE_SHARE` of the picture's
 * width to go together, and the halves go apart again under `SPLIT_SHARE`. Under the water the fog must also let it through, as the scene draws it (`waterSight`, the distance
 * where the fog lets half the contrast through): together under `MERGE_AT` of that and apart beyond it. Each state
 * lasts at least `HOLD` s, so the screen does not flicker when the boats run side by side at the limit.
 *
 * The camera looks across the line between the boats from the side where player 1 is on the left, as in the split
 * screen, far enough back for both and never closer than the external view's usual distance. The more it would see
 * the boats end-on (two boats abeam on the same course), the higher it looks down on them (`endOn`), so that their
 * length shows. Its place and
 * direction are damped over about a second, so it does not turn sharply when the boats change places. Pure: the
 * tests run it without graphics.
 */

/** A point in the world, NED [m]. */
export type Ned = readonly [number, number, number];

export type ShareMode = 'split' | 'merging' | 'merged' | 'splitting';

export interface ShareInput {
  /** Player 1's boat and player 2's (centre, NED), and their headings [rad, from north]. */
  a: Ned;
  b: Ned;
  headings: readonly [number, number];
  /** Both players have the external view (the periscope and the control room are personal). */
  external: boolean;
  /** The world's time [s] (the page's own clock does as well). */
  t: number;
  /** Time since the last call [s]. */
  dt: number;
  /** The camera's vertical field of view [deg], and the whole screen's width over its height. */
  fov: number;
  aspect: number;
  /** Where the fog under the water lets half the contrast through, from a camera at this depth [m]. */
  waterSight(depth: number): number;
}

export interface ShareState {
  mode: ShareMode;
  /** When the mode began [s]. */
  since: number;
  /** How far the halves are towards one picture: 0 split, 1 merged. */
  f: number;
  /** The damped camera: the point looked at, the horizontal direction from it to the eye [rad], the distance and the eye's depth. */
  centre: [number, number, number];
  yaw: number;
  distance: number;
  eyeDepth: number;
  /** The camera, NED. */
  eye: [number, number, number];
  target: [number, number, number];
}

/**
 * The smaller boat's length as the camera sees it, over the picture's width: together from this share, apart again
 * under `SPLIT_SHARE`. Two boats 400 m abeam on the same course on the surface (as two players start), looked down
 * on, are about 7 % of a 16:9 picture wide: together up to about 500 m apart.
 */
export const MERGE_SHARE = 0.055;
export const SPLIT_SHARE = 0.043;
/** The camera's height over its distance: a little above the boats seen from the side, higher end-on (higher still showed the seam between the wave grid and the flat sea). */
export const LOOK_DOWN = { side: 0.25, endOn: 0.5 } as const;
/** Seen end-on a boat still shows its hull and tower [m]. */
const END_ON = 12;
/** Deeper than this [m], a boat is not seen from a camera in the air. */
export const AIR_VISIBLE_DEPTH = 12;
/** Under the water, the halves go together within this share of the fog's sight, and apart beyond all of it. */
export const MERGE_AT = 0.8;
/** Least time in the split or the merged state [s]. */
export const HOLD = 3;
/** How long the halves take to glide together or apart [s]. */
export const GLIDE = 1;
/** Never closer than the external view's usual distance [m] (scene.ts: the orbit camera starts 73 m off). */
export const MIN_DISTANCE = 73;
/** The camera's damping [s]: settled after about a second. */
const TAU = 0.3;
/** Closer than this [m], the line between the boats says nothing about the side: the camera keeps its own. */
const SAME_PLACE = 15;
/** Room round the boats in the picture. */
const MARGIN = 1.2;
/** The boats' length [m] (`SUBMARINE.hull.length`, about 67 m), for the room they need in the picture. */
const BOAT_LENGTH = 70;

const DEG = Math.PI / 180;

/**
 * How much the camera looking along `look` [rad] sees the boats end-on: 1 straight along their courses, 0 from the
 * side, less when their courses cross. A heading and its reverse are the same axis, so the angles are doubled.
 */
export function endOn(look: number, headings: readonly [number, number]): number {
  return Math.max(0, (Math.cos(2 * (look - headings[0])) + Math.cos(2 * (look - headings[1]))) / 2);
}

/** Where the camera wants to be now, undamped: the side, the distance and the medium. */
export function desiredCamera(i: Pick<ShareInput, 'a' | 'b' | 'headings' | 'fov' | 'aspect'>, prevYaw: number | null) {
  const { a, b } = i;
  const dN = b[0] - a[0];
  const dE = b[1] - a[1];
  const along = Math.hypot(dN, dE);
  const centre: [number, number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const inAir = a[2] < AIR_VISIBLE_DEPTH && b[2] < AIR_VISIBLE_DEPTH;
  // Looking along −n, the right hand is (nE, −nN): b on the right when n = (−dE, dN)/|d|.
  const yaw = along < SAME_PLACE && prevYaw !== null ? prevYaw : along < 1e-9 ? 0 : Math.atan2(dN, -dE);
  const end = endOn(yaw + Math.PI, i.headings);
  const down = LOOK_DOWN.side + (LOOK_DOWN.endOn - LOOK_DOWN.side) * end;
  // In the air above, looking down on the boats; under the water above them as far as the surface allows.
  const depthFor = (distance: number) => (inAir ? -(10 + down * distance) : Math.max(6, centre[2] - (down - 0.1) * distance));
  const hHalf = Math.atan(Math.tan((i.fov / 2) * DEG) * i.aspect);
  const vHalf = (i.fov / 2) * DEG;
  // Seen end-on the boats take little room across the picture: the camera may come nearer (the check below sees to it).
  const half = along / 2 + (BOAT_LENGTH / 2) * (1 - 0.7 * end);
  const rise = Math.abs(b[2] - a[2]) / 2 + 10;
  let distance = Math.max(MIN_DISTANCE, (half / Math.tan(hHalf)) * MARGIN, (rise / Math.tan(vHalf)) * MARGIN);
  // Both boats, bow and stern, inside the picture with room round them.
  const ends = (p: Ned, h: number): Ned[] => [-1, 1].map((s) => [p[0] + (s * BOAT_LENGTH * Math.cos(h)) / 2, p[1] + (s * BOAT_LENGTH * Math.sin(h)) / 2, p[2]] as Ned);
  const points = [...ends(a, i.headings[0]), ...ends(b, i.headings[1])];
  for (let k = 0; k < 30; k++) {
    const eye = eyeOf(centre, yaw, distance, depthFor(distance));
    const fits = points.every((p) => {
      const q = projectShared({ eye, target: centre }, p, i.fov, i.aspect);
      return q.front && Math.abs(q.x) * MARGIN <= 1 && Math.abs(q.y) * MARGIN <= 1;
    });
    if (fits) break;
    distance *= 1.08;
  }
  return { yaw, distance, centre, eyeDepth: depthFor(distance), inAir };
}

/** The eye for a camera at `centre`, `distance` off in the direction `yaw`, at `eyeDepth`. */
export function eyeOf(centre: Ned, yaw: number, distance: number, eyeDepth: number): [number, number, number] {
  return [centre[0] + Math.cos(yaw) * distance, centre[1] + Math.sin(yaw) * distance, eyeDepth];
}

/**
 * A boat's length as seen from `eye` over the picture's width: its whole length seen from the side, less seen
 * from ahead or astern (at least its hull and tower, `END_ON`).
 */
export function seenShare(eye: Ned, p: Ned, heading: number, fov: number, aspect: number): number {
  const v = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
  const far = Math.hypot(v[0]!, v[1]!, v[2]!);
  if (far < 1e-6) return 1;
  const along = (v[0]! * Math.cos(heading) + v[1]! * Math.sin(heading)) / far;
  const seen = Math.max(END_ON, BOAT_LENGTH * Math.sqrt(Math.max(0, 1 - along * along)));
  return seen / (2 * far * Math.tan((fov / 2) * DEG) * aspect);
}

/** How far the camera is from the farther boat, how big the smaller boat is in the picture, and how far the fog lets it see. */
function sight(i: ShareInput, d: ReturnType<typeof desiredCamera>): { far: number; share: number; limit: number } {
  const eye = eyeOf(d.centre, d.yaw, d.distance, d.eyeDepth);
  const far = Math.max(...[i.a, i.b].map((p) => Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2])));
  const share = Math.min(seenShare(eye, i.a, i.headings[0], i.fov, i.aspect), seenShare(eye, i.b, i.headings[1], i.fov, i.aspect));
  // In the air the haze is kilometres off: the size in the picture decides.
  return { far, share, limit: d.inAir ? Infinity : i.waterSight(d.eyeDepth) };
}

const wrap = (x: number) => Math.atan2(Math.sin(x), Math.cos(x));

/** The next state of the shared camera, from the last one (null at the start). */
export function shareCamera(i: ShareInput, prev: ShareState | null): ShareState {
  const want = desiredCamera(i, prev?.yaw ?? null);
  const { far, share, limit } = sight(i, want);
  const k = prev ? 1 - Math.exp(-Math.max(0, i.dt) / TAU) : 1;
  const centre: [number, number, number] = prev ? [0, 1, 2].map((n) => prev.centre[n]! + (want.centre[n]! - prev.centre[n]!) * k) as [number, number, number] : want.centre;
  const yaw = prev ? prev.yaw + wrap(want.yaw - prev.yaw) * k : want.yaw;
  const distance = prev ? prev.distance + (want.distance - prev.distance) * k : want.distance;
  const eyeDepth = prev ? prev.eyeDepth + (want.eyeDepth - prev.eyeDepth) * k : want.eyeDepth;

  let mode: ShareMode = prev?.mode ?? 'split';
  let since = prev?.since ?? i.t;
  const go = (m: ShareMode) => {
    mode = m;
    since = i.t;
  };
  const held = i.t - since >= HOLD;
  const close = share >= MERGE_SHARE && far <= MERGE_AT * limit;
  const apart = share < SPLIT_SHARE || far > limit;
  if (!i.external) {
    // A player in the periscope or the control room gets the half back at once.
    if (mode !== 'split') go('split');
  } else if (mode === 'split' && close && (held || !prev)) go('merging');
  else if (mode === 'merging' && i.t - since >= GLIDE) go('merged');
  else if (mode === 'merged' && apart && held) go('splitting');
  else if (mode === 'splitting' && i.t - since >= GLIDE) go('split');
  const glide = Math.min(1, (i.t - since) / GLIDE);
  const f = mode === 'merged' ? 1 : mode === 'merging' ? glide : mode === 'splitting' ? 1 - glide : 0;
  return { mode, since, f, centre, yaw, distance, eyeDepth, eye: eyeOf(centre, yaw, distance, eyeDepth), target: [...centre] };
}

/**
 * Where a point is in the camera's picture: x across [−1 left, 1 right] and y up [−1, 1] of the whole screen, and
 * whether it is in front. For the labels, the sound's panning, and the tests.
 */
export function projectShared(s: Pick<ShareState, 'eye' | 'target'>, p: Ned, fov: number, aspect: number): { x: number; y: number; front: boolean } {
  const f = [s.target[0] - s.eye[0], s.target[1] - s.eye[1], s.target[2] - s.eye[2]];
  const fl = Math.hypot(f[0]!, f[1]!, f[2]!) || 1;
  const fw = f.map((v) => v / fl) as [number, number, number];
  // Right = down × forward, levelled; up = forward × right (NED: down is +z).
  const r0 = [-fw[1], fw[0], 0];
  const rl = Math.hypot(r0[0]!, r0[1]!) || 1;
  const right = [r0[0]! / rl, r0[1]! / rl, 0];
  const up = [fw[1] * right[2]! - fw[2] * right[1]!, fw[2] * right[0]! - fw[0] * right[2]!, fw[0] * right[1]! - fw[1] * right[0]!].map((v) => -v);
  const d = [p[0] - s.eye[0], p[1] - s.eye[1], p[2] - s.eye[2]];
  const z = d[0]! * fw[0] + d[1]! * fw[1] + d[2]! * fw[2];
  const x = d[0]! * right[0]! + d[1]! * right[1]! + d[2]! * right[2]!;
  const y = d[0]! * up[0]! + d[1]! * up[1]! + d[2]! * up[2]!;
  const tv = Math.tan((fov / 2) * DEG);
  return { x: x / (z * tv * aspect), y: y / (z * tv), front: z > 0 };
}
