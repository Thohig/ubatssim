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
 * direction are damped over about a second, so it does not turn sharply when the boats change places. With both
 * boats deep it stands level with them, a little above (`LEVEL`), and does not climb towards the surface.
 *
 * The players steer it while the halves are one picture (`steer`): each phone's drags and pinches since the halves
 * went together (`trackSteer`) turn it round the point between the boats, lift it and move it closer or farther,
 * never closer than both boats in the picture and never farther than the halves would stay together.
 *
 * At the limit, boats that close fast go together a little earlier and boats that open fast apart a little
 * earlier (`LEAD_TIME`, at most `LEAD_MAX`). While split with both in the external view, the line between the
 * halves leans across the direction to the other boat as the two cameras see it (`dividerTilt`, `lean`).
 * Pure: the tests run it without graphics.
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
  /** What each player has steered the common camera since the halves went together (`trackSteer`). */
  steer?: readonly Steer[];
  /** Each half's own camera (player 1's, player 2's), for the lean of the line between the halves. */
  cams?: readonly [Pose, Pose];
}

/** A camera: where it is and what it looks at, NED. */
export interface Pose {
  eye: Ned;
  target: Ned;
}

/**
 * An offset to the common camera: `yaw` turns the eye round the point between the boats [rad, as `ShareState.yaw`],
 * `pitch` lifts it [rad], and `zoom` brings it closer (the natural logarithm of how many times).
 */
export interface Steer {
  yaw: number;
  pitch: number;
  zoom: number;
}

/** The external view's camera as the phone steers it (`ORBIT` in views.ts: the scene's frame, yaw 0 south of the boat). */
export interface Orbit {
  yaw: number;
  pitch: number;
  dist: number;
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
  /** The players' steering as the camera has it now (damped; none while split). */
  steer: Steer;
  /** The distance between the boats [m] and how fast they close [m/s, damped; opening negative]. */
  sep: number;
  closing: number;
  /** The lean of the line between the halves [rad, damped], and what the screen draws: none as the halves go together. */
  lean: number;
  tilt: number;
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
export const HOLD = 6;
/**
 * The limits look this far ahead along the boats' closing speed [s]: boats closing fast go together a little
 * earlier, boats opening fast apart a little earlier. Never more than `LEAD_MAX` of the size in the picture, well
 * inside the gap between `SPLIT_SHARE` and `MERGE_SHARE`, so boats weaving at a limit do not make the screen flicker.
 */
export const LEAD_TIME = 6;
export const LEAD_MAX = 0.12;
/** The closing speed's damping [s], and the most a boat pair can close [m/s] (a jump to a new place is no speed). */
const CLOSING_TAU = 1;
const CLOSING_MAX = 30;
/** Both boats deeper than `AIR_VISIBLE_DEPTH`: the camera this much of its distance above them, at most `max` m. */
export const LEVEL = { slope: 0.08, min: 4, max: 12 } as const;
/**
 * The players' steering: how high the camera may look from [rad above the level of the boats] in the air and under
 * the water (never from below: the bottom may be there), the room it keeps to the surface [m], the room round
 * the boats at the closest, and how far above the limit for going apart the boats stay at the farthest.
 */
export const STEER = { air: [0.08, 1.35], water: [0, 1.2], surface: 5, margin: 1.05, keep: 1.05 } as const;
/** The line between the halves leans at most this [rad], and follows the cameras over about two seconds. */
export const MAX_TILT = (15 * Math.PI) / 180;
const TILT_TAU = 0.6;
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
  const deep = a[2] >= AIR_VISIBLE_DEPTH && b[2] >= AIR_VISIBLE_DEPTH;
  // In the air above, looking down on the boats; with both deep level with them, a little above; with one at the
  // surface and one below, under the water above them as far as the surface allows.
  const depthFor = (distance: number) =>
    inAir
      ? -(10 + down * distance)
      : Math.max(6, centre[2] - (deep ? Math.min(LEVEL.max, Math.max(LEVEL.min, LEVEL.slope * distance)) : (down - 0.1) * distance));
  const hHalf = Math.atan(Math.tan((i.fov / 2) * DEG) * i.aspect);
  const vHalf = (i.fov / 2) * DEG;
  // Seen end-on the boats take little room across the picture: the camera may come nearer (the check below sees to it).
  const half = along / 2 + (BOAT_LENGTH / 2) * (1 - 0.7 * end);
  const rise = Math.abs(b[2] - a[2]) / 2 + 10;
  let distance = Math.max(MIN_DISTANCE, (half / Math.tan(hHalf)) * MARGIN, (rise / Math.tan(vHalf)) * MARGIN);
  // Both boats, bow and stern, inside the picture with room round them.
  const points = hullEnds(i);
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

/** Both boats' bows and sterns. */
function hullEnds(i: Pick<ShareInput, 'a' | 'b' | 'headings'>): Ned[] {
  const ends = (p: Ned, h: number): Ned[] => [-1, 1].map((s) => [p[0] + (s * BOAT_LENGTH * Math.cos(h)) / 2, p[1] + (s * BOAT_LENGTH * Math.sin(h)) / 2, p[2]] as Ned);
  return [...ends(i.a, i.headings[0]), ...ends(i.b, i.headings[1])];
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
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
/** The glide's ease in and out. */
export const ease = (f: number) => f * f * (3 - 2 * f);

export const NO_STEER: Steer = { yaw: 0, pitch: 0, zoom: 0 };

/** What turning the phone's camera from `base` to `now` is as an offset to the common camera. */
export function steerFrom(base: Orbit, now: Orbit): Steer {
  // The orbit's yaw is counted from south towards east in the scene, the common camera's from north: the other way round.
  return { yaw: -wrap(now.yaw - base.yaw), pitch: now.pitch - base.pitch, zoom: Math.log(Math.max(1, base.dist) / Math.max(1, now.dist)) };
}

/** A player's steering of the common camera: the phone's camera last time, and all it has turned since the halves went together. */
export interface SteerTrack {
  last: Orbit;
  sum: Steer;
}

/**
 * A player's steering, a frame on: what the phone's camera has turned since last time is added (whole turns too).
 * Null starts from no offset: the common camera begins where it stands by itself. With `home` the phone has just
 * put its camera back (a double tap) and `now` is on its way there: the offset is what is left of the way, and
 * ends at none.
 */
export function trackSteer(track: SteerTrack | null, now: Orbit, home: Orbit | null = null): SteerTrack {
  if (home) return { last: { ...now }, sum: steerFrom(home, now) };
  if (!track) return { last: { ...now }, sum: { ...NO_STEER } };
  const d = steerFrom(track.last, now);
  return { last: { ...now }, sum: { yaw: track.sum.yaw + d.yaw, pitch: track.sum.pitch + d.pitch, zoom: track.sum.zoom + d.zoom } };
}

/**
 * The players' offsets as one: the mean of those who steer. A player who has hardly touched the camera counts
 * little, so that one player alone steers it fully and the other's first touch does not halve it at once.
 */
export function meanSteer(steers: readonly Steer[]): Steer {
  let w = 0;
  const sum = { yaw: 0, pitch: 0, zoom: 0 };
  for (const s of steers) {
    const k = Math.min(1, (Math.abs(s.yaw) + Math.abs(s.pitch) + Math.abs(s.zoom)) / 0.15);
    w += k;
    sum.yaw += k * s.yaw;
    sum.pitch += k * s.pitch;
    sum.zoom += k * s.zoom;
  }
  return w < 1e-9 ? { ...NO_STEER } : { yaw: sum.yaw / w, pitch: sum.pitch / w, zoom: sum.zoom / w };
}

/** The phone's external camera in the world: the eye round the boat at `position`, looking at it. */
export function orbitPose(position: Ned, o: Orbit): Pose {
  const flat = o.dist * Math.cos(o.pitch);
  return { eye: [position[0] - flat * Math.cos(o.yaw), position[1] + flat * Math.sin(o.yaw), position[2] - o.dist * Math.sin(o.pitch)], target: position };
}

/** A half's camera on the way between the player's own (f = 0) and the common one (f = 1), eased. */
export function glideCamera(own: Pose, common: Pose, f: number): { eye: [number, number, number]; target: [number, number, number] } {
  const k = ease(clamp(f, 0, 1));
  const mix = (p: Ned, q: Ned): [number, number, number] => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
  return { eye: mix(own.eye, common.eye), target: mix(own.target, common.target) };
}

/** The common camera's eye with the players' steering: turned round the centre, lifted, and closer or farther within the limits. */
function steeredEye(i: ShareInput, cam: { centre: Ned; yaw: number; distance: number; eyeDepth: number }, steer: Steer, inAir: boolean): [number, number, number] {
  if (steer.yaw === 0 && steer.pitch === 0 && steer.zoom === 0) return eyeOf(cam.centre, cam.yaw, cam.distance, cam.eyeDepth);
  const up = cam.centre[2] - cam.eyeDepth;
  const range = Math.hypot(cam.distance, up);
  const elev0 = Math.atan2(up, cam.distance);
  const [lo, hi] = inAir ? STEER.air : STEER.water;
  const elev = clamp(elev0 + steer.pitch, Math.min(lo, elev0), Math.max(hi, elev0));
  const yaw = cam.yaw + steer.yaw;
  const at = (r: number): [number, number, number] => {
    const depth = cam.centre[2] - Math.sin(elev) * r;
    // Its own side of the surface.
    return [cam.centre[0] + Math.cos(yaw) * Math.cos(elev) * r, cam.centre[1] + Math.sin(yaw) * Math.cos(elev) * r, inAir ? Math.min(depth, -STEER.surface) : Math.max(depth, STEER.surface)];
  };
  const points = hullEnds(i);
  const fits = (r: number) => {
    const eye = at(r);
    return points.every((p) => {
      const q = projectShared({ eye, target: cam.centre }, p, i.fov, i.aspect);
      return q.front && Math.abs(q.x) * STEER.margin <= 1 && Math.abs(q.y) * STEER.margin <= 1;
    });
  };
  const seen = (r: number) => {
    const eye = at(r);
    const share = Math.min(seenShare(eye, i.a, i.headings[0], i.fov, i.aspect), seenShare(eye, i.b, i.headings[1], i.fov, i.aspect));
    if (share < SPLIT_SHARE * STEER.keep) return false;
    if (inAir) return true;
    const far = Math.max(...[i.a, i.b].map((p) => Math.hypot(p[0] - eye[0], p[1] - eye[1], p[2] - eye[2])));
    return far * STEER.keep <= i.waterSight(eye[2]);
  };
  // The closest with both boats in the picture, and the farthest from which the halves would still stay together.
  let nearest = 30;
  while (nearest < 5000 && !fits(nearest)) nearest *= 1.05;
  let farthest = nearest;
  while (farthest < 5000 && seen(farthest * 1.05)) farthest *= 1.05;
  // Where the camera stands by itself is never too far; both boats in the picture comes first.
  return at(Math.max(nearest, Math.min(Math.max(farthest, range), range * Math.exp(-steer.zoom))));
}

/** The camera's right and up in the world (NED), levelled, and its forward. */
function basis(cam: Pose): { fw: [number, number, number]; right: [number, number, number]; up: [number, number, number] } {
  const f = [cam.target[0] - cam.eye[0], cam.target[1] - cam.eye[1], cam.target[2] - cam.eye[2]];
  const fl = Math.hypot(f[0]!, f[1]!, f[2]!) || 1;
  const fw = f.map((v) => v / fl) as [number, number, number];
  // Right = down × forward, levelled; up = forward × right (NED: down is +z).
  const rl = Math.hypot(fw[0], fw[1]);
  // Looking straight down or up: north is up in the picture.
  const right: [number, number, number] = rl < 1e-9 ? [0, 1, 0] : [-fw[1] / rl, fw[0] / rl, 0];
  const up = [fw[1] * right[2] - fw[2] * right[1], fw[2] * right[0] - fw[0] * right[2], fw[0] * right[1] - fw[1] * right[0]].map((v) => -v) as [number, number, number];
  return { fw, right, up };
}

/** A direction in the world as the camera's picture has it: x to the right and y up (shorter the more it points into the picture). */
export function screenDirection(cam: Pose, d: Ned): { x: number; y: number } {
  const { right, up } = basis(cam);
  return { x: d[0] * right[0] + d[1] * right[1] + d[2] * right[2], y: d[0] * up[0] + d[1] * up[1] + d[2] * up[2] };
}

/**
 * How the line between the halves leans [rad, positive: its top to the left, so that the right half reaches up
 * over the middle]: across the direction from player 1's boat to player 2's as the two halves' cameras see it,
 * taken together. Cameras that see it in opposite ways give no lean; never more than `MAX_TILT`.
 */
export function dividerTilt(cams: readonly [Pose, Pose], a: Ned, b: Ned): number {
  const d: Ned = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(d[0], d[1], d[2]);
  if (len < 1e-6) return 0;
  const v = cams.map((c) => screenDirection(c, d));
  const x = (v[0]!.x + v[1]!.x) / (2 * len);
  const y = (v[0]!.y + v[1]!.y) / (2 * len);
  // Player 2 is the right half whichever way the boat is: the lean says up or down only.
  const sure = Math.min(1, Math.hypot(x, y) / 0.5);
  return clamp(Math.atan2(y, Math.abs(x)) * sure, -MAX_TILT, MAX_TILT);
}

/**
 * Where on the edge of a box `w` by `h` (inside its `pad`) a pointer in the direction `x`, `y` (right, up) from
 * the middle stands: the place from the box's top left corner [px, y down], and the direction as an angle
 * clockwise from pointing right [rad], as CSS turns.
 */
export function edgePoint(x: number, y: number, w: number, h: number, pad: number): { x: number; y: number; angle: number } {
  const len = Math.hypot(x, y);
  const [dx, dy] = len < 1e-9 ? [1, 0] : [x / len, -y / len];
  const hw = Math.max(1, w / 2 - pad);
  const hh = Math.max(1, h / 2 - pad);
  const t = Math.min(hw / Math.max(1e-9, Math.abs(dx)), hh / Math.max(1e-9, Math.abs(dy)));
  return { x: w / 2 + dx * t, y: h / 2 + dy * t, angle: Math.atan2(dy, dx) };
}

/** The next state of the shared camera, from the last one (null at the start). */
export function shareCamera(i: ShareInput, prev: ShareState | null): ShareState {
  const want = desiredCamera(i, prev?.yaw ?? null);
  const { far, share, limit } = sight(i, want);
  const k = prev ? 1 - Math.exp(-Math.max(0, i.dt) / TAU) : 1;
  const centre: [number, number, number] = prev ? [0, 1, 2].map((n) => prev.centre[n]! + (want.centre[n]! - prev.centre[n]!) * k) as [number, number, number] : want.centre;
  const yaw = prev ? prev.yaw + wrap(want.yaw - prev.yaw) * k : want.yaw;
  const distance = prev ? prev.distance + (want.distance - prev.distance) * k : want.distance;
  const eyeDepth = prev ? prev.eyeDepth + (want.eyeDepth - prev.eyeDepth) * k : want.eyeDepth;

  // How fast the boats close: the limits look a little ahead along it.
  const sep = Math.hypot(i.b[0] - i.a[0], i.b[1] - i.a[1], i.b[2] - i.a[2]);
  let closing = 0;
  if (prev && i.dt > 0) {
    const now = clamp((prev.sep - sep) / i.dt, -CLOSING_MAX, CLOSING_MAX);
    closing = prev.closing + (now - prev.closing) * (1 - Math.exp(-i.dt / CLOSING_TAU));
  } else if (prev) closing = prev.closing;
  const lead = clamp((closing * LEAD_TIME) / Math.max(sep, 2 * BOAT_LENGTH), -LEAD_MAX, LEAD_MAX);
  const ahead = share * (1 + lead);
  const farAhead = far * (1 - lead);

  let mode: ShareMode = prev?.mode ?? 'split';
  let since = prev?.since ?? i.t;
  const go = (m: ShareMode) => {
    mode = m;
    since = i.t;
  };
  const held = i.t - since >= HOLD;
  const close = ahead >= MERGE_SHARE && farAhead <= MERGE_AT * limit;
  const apart = ahead < SPLIT_SHARE || farAhead > limit;
  if (!i.external) {
    // A player in the periscope or the control room gets the half back at once.
    if (mode !== 'split') go('split');
  } else if (mode === 'split' && close && (held || !prev)) go('merging');
  else if (mode === 'merging' && i.t - since >= GLIDE) go('merged');
  else if (mode === 'merged' && apart && held) go('splitting');
  else if (mode === 'splitting' && i.t - since >= GLIDE) go('split');
  const glide = Math.min(1, (i.t - since) / GLIDE);
  const f = mode === 'merged' ? 1 : mode === 'merging' ? glide : mode === 'splitting' ? 1 - glide : 0;

  // The players' steering, damped as the camera; none while split, so that the halves go together from the camera's own place.
  let steer: Steer = { ...NO_STEER };
  if (mode !== 'split') {
    const to = meanSteer(i.steer ?? []);
    const from = prev?.steer ?? NO_STEER;
    steer = { yaw: from.yaw + (to.yaw - from.yaw) * k, pitch: from.pitch + (to.pitch - from.pitch) * k, zoom: from.zoom + (to.zoom - from.zoom) * k };
    for (const n of ['yaw', 'pitch', 'zoom'] as const) if (Math.abs(steer[n] - to[n]) < 1e-5) steer[n] = to[n];
  }
  const eye = steeredEye(i, { centre, yaw, distance, eyeDepth }, steer, want.inAir);

  // The line between the halves: leaning while both have the external view, straight as the halves go together.
  let lean = 0;
  if (i.external && i.cams) {
    const to = dividerTilt(i.cams, i.a, i.b);
    lean = prev ? prev.lean + (to - prev.lean) * (1 - Math.exp(-Math.max(0, i.dt) / TILT_TAU)) : to;
  }
  return { mode, since, f, centre, yaw, distance, eyeDepth, eye, target: [...centre], steer, sep, closing, lean, tilt: lean * (1 - ease(f)) };
}

/**
 * Where a point is in the camera's picture: x across [−1 left, 1 right] and y up [−1, 1] of the whole screen, and
 * whether it is in front. For the labels, the sound's panning, and the tests.
 */
export function projectShared(s: Pose, p: Ned, fov: number, aspect: number): { x: number; y: number; front: boolean } {
  const { fw, right, up } = basis(s);
  const d = [p[0] - s.eye[0], p[1] - s.eye[1], p[2] - s.eye[2]];
  const z = d[0]! * fw[0] + d[1]! * fw[1] + d[2]! * fw[2];
  const x = d[0]! * right[0] + d[1]! * right[1] + d[2]! * right[2];
  const y = d[0]! * up[0] + d[1]! * up[1] + d[2]! * up[2];
  const tv = Math.tan((fov / 2) * DEG);
  return { x: x / (z * tv * aspect), y: y / (z * tv), front: z > 0 };
}
