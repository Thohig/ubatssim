/**
 * The shared screen's common camera (docs/multiplayer.md, "Gemensam kamera"): when both players have the external
 * view and one camera can show both boats clearly, the two halves of the screen become one picture.
 *
 * Whether it can depends on what the camera would see. Each boat must be big enough in the picture: its length at
 * least `MERGE_SHARE` of the picture's width to go together, and the halves go apart again under `SPLIT_SHARE`
 * (`boatShare`). Under the water the fog must also let it through, as the scene draws it (`waterSight`, the distance
 * where the fog lets half the contrast through): together under `MERGE_AT` of that and apart beyond it. Each state
 * lasts at least `HOLD` s, so the screen does not flicker when the boats run side by side at the limit.
 *
 * The camera looks across the line between the boats from the side where player 1 is on the left, as in the split
 * screen, far enough back for both and never closer than the external view's usual distance. Its place and
 * direction are damped over about a second, so it does not turn sharply when the boats change places. Pure: the
 * tests run it without graphics.
 */

/** A point in the world, NED [m]. */
export type Ned = readonly [number, number, number];

export type ShareMode = 'split' | 'merging' | 'merged' | 'splitting';

export interface ShareInput {
  /** Player 1's boat and player 2's (centre, NED). */
  a: Ned;
  b: Ned;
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
 * The farther boat's length over the picture's width: together from this share, apart again under `SPLIT_SHARE`.
 * Two boats 400 m apart on the surface (as two players start) are about a tenth of a 16:9 picture wide.
 */
export const MERGE_SHARE = 0.095;
export const SPLIT_SHARE = 0.075;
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

/** Where the camera wants to be now, undamped: the side, the distance and the medium. */
export function desiredCamera(i: Pick<ShareInput, 'a' | 'b' | 'fov' | 'aspect'>, prevYaw: number | null) {
  const { a, b } = i;
  const dN = b[0] - a[0];
  const dE = b[1] - a[1];
  const along = Math.hypot(dN, dE);
  // Looking along −n, the right hand is (nE, −nN): b on the right when n = (−dE, dN)/|d|.
  const yaw = along < SAME_PLACE && prevYaw !== null ? prevYaw : along < 1e-9 ? 0 : Math.atan2(dN, -dE);
  const half = along / 2 + BOAT_LENGTH / 2;
  const hHalf = Math.atan(Math.tan((i.fov / 2) * DEG) * i.aspect);
  const vHalf = (i.fov / 2) * DEG;
  const rise = Math.abs(b[2] - a[2]) / 2 + 10;
  const distance = Math.max(MIN_DISTANCE, (half / Math.tan(hHalf)) * MARGIN, (rise / Math.tan(vHalf)) * MARGIN);
  const centre: [number, number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const inAir = a[2] < AIR_VISIBLE_DEPTH && b[2] < AIR_VISIBLE_DEPTH;
  // In the air a little above, looking down on the boats; under the water a little above them, and never at the surface.
  const eyeDepth = inAir ? -(10 + 0.25 * distance) : Math.max(6, centre[2] - 0.15 * distance);
  return { yaw, distance, centre, eyeDepth, inAir };
}

/** The eye for a camera at `centre`, `distance` off in the direction `yaw`, at `eyeDepth`. */
export function eyeOf(centre: Ned, yaw: number, distance: number, eyeDepth: number): [number, number, number] {
  return [centre[0] + Math.cos(yaw) * distance, centre[1] + Math.sin(yaw) * distance, eyeDepth];
}

/** A boat's length `far` m from the camera, over the picture's width. */
export function boatShare(far: number, fov: number, aspect: number): number {
  const across = 2 * far * Math.tan((fov / 2) * DEG) * aspect;
  return across > 0 ? BOAT_LENGTH / across : 1;
}

/** How far the camera is from the farther boat, how big that boat is in the picture, and how far the fog lets it see. */
function sight(i: ShareInput, d: ReturnType<typeof desiredCamera>): { far: number; share: number; limit: number } {
  const eye = eyeOf(d.centre, d.yaw, d.distance, d.eyeDepth);
  const far = Math.max(...[i.a, i.b].map((p) => Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2])));
  // In the air the haze is kilometres off: the size in the picture decides.
  return { far, share: boatShare(far, i.fov, i.aspect), limit: d.inAir ? Infinity : i.waterSight(d.eyeDepth) };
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
