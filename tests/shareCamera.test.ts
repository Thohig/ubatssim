// The shared screen's common camera without graphics: the boats' size in the picture, the fog under the water,
// the hysteresis and the least time, both boats in the picture, player 1 always on the left, and a player in the
// periscope splitting the screen; the players' steering of it, the glide between a player's own camera and it, the
// lean of the line between the halves, the arrow to the other boat, the closing speed at the limits, and deep boats.
import { describe, expect, it } from 'vitest';
import { underwaterSight } from '../src/render/environment';
import {
  AIR_VISIBLE_DEPTH,
  dividerTilt,
  edgePoint,
  endOn,
  eyeOf,
  GLIDE,
  glideCamera,
  HOLD,
  LEVEL,
  LOOK_DOWN,
  MAX_TILT,
  meanSteer,
  MERGE_SHARE,
  NO_STEER,
  orbitPose,
  projectShared,
  screenDirection,
  seenShare,
  shareCamera,
  SPLIT_SHARE,
  STEER,
  steerFrom,
  trackSteer,
  type Ned,
  type Pose,
  type ShareInput,
  type ShareState,
  type Steer,
  type SteerTrack,
} from '../src/game/shareCamera';

const FOV = 55;
const ASPECT = 16 / 9;
/** Clear water: half the contrast at ~100 m. */
const CLEAR: (depth: number) => number = () => 100;

/** Runs the camera for `seconds` with the boats where `at(t)` puts them; returns every state. */
function run(at: (t: number) => { a: Ned; b: Ned; headings?: [number, number]; external?: boolean; steer?: Steer[]; cams?: [Pose, Pose] }, seconds: number, waterSight: (depth: number) => number = CLEAR, start: ShareState | null = null, t0 = 0, aspect = ASPECT) {
  const dt = 0.1;
  const out: ShareState[] = [];
  let s = start;
  for (let t = t0; t < t0 + seconds - 1e-9; t += dt) {
    const p = at(t);
    const i: ShareInput = { a: p.a, b: p.b, headings: p.headings ?? [0, 0], external: p.external ?? true, t, dt, fov: FOV, aspect, waterSight, steer: p.steer, cams: p.cams };
    s = shareCamera(i, s);
    out.push(s);
  }
  return out;
}

const surfaced = (sep: number) => () => ({ a: [0, 0, 4] as Ned, b: [0, sep, 4] as Ned });
const submerged = (sep: number, depth = 40) => () => ({ a: [0, 0, depth] as Ned, b: [sep, 0, depth] as Ned });

describe('the common camera of the shared screen', () => {
  it('goes together for boats on the surface 400 m apart (as two players start), gliding for a second', () => {
    const s = run(surfaced(400), 3);
    expect(s[0]!.mode).toBe('merging');
    expect(s.at(-1)!.mode).toBe('merged');
    expect(s.at(-1)!.f).toBe(1);
    const halfway = s[Math.round(GLIDE / 0.1 / 2)]!;
    expect(halfway.f).toBeGreaterThan(0.3);
    expect(halfway.f).toBeLessThan(0.7);
  });

  it('stays split for boats on the surface far apart', () => {
    const s = run(surfaced(900), 10);
    expect(s.every((x) => x.mode === 'split')).toBe(true);
  });

  it('goes by the size of the boats as the camera sees them: shorter end-on, smaller the farther and the wider', () => {
    // From the side a boat's whole length: a tenth of a 16:9 picture 350 m off.
    const side = seenShare([0, -350, 0], [0, 0, 0], 0, FOV, ASPECT);
    expect(side).toBeCloseTo(0.108, 2);
    expect(seenShare([0, -700, 0], [0, 0, 0], 0, FOV, ASPECT)).toBeCloseTo(side / 2, 6);
    expect(seenShare([0, -350, 0], [0, 0, 0], 0, FOV, 21 / 9)).toBeLessThan(side);
    // From astern only its hull and tower; from the quarter in between.
    const astern = seenShare([-350, 0, 0], [0, 0, 0], 0, FOV, ASPECT);
    expect(astern).toBeCloseTo((side * 12) / 70, 6);
    const quarter = seenShare([-250, -250, 0], [0, 0, 0], 0, FOV, ASPECT);
    expect(quarter).toBeGreaterThan(astern);
    expect(quarter).toBeLessThan(side);
    // 400 m abeam on the same course, as two players start: together, also on an ultra-wide screen.
    expect(run(surfaced(400), 3).at(-1)!.mode).toBe('merged');
    expect(run(surfaced(400), 3, CLEAR, null, 0, 21 / 9).at(-1)!.mode).toBe('merged');
    // Broadside to the camera, boats go together farther apart than abeam on the same course.
    const broadside = () => ({ a: [0, 0, 4] as Ned, b: [0, 550, 4] as Ned, headings: [Math.PI / 2, Math.PI / 2] as [number, number] });
    expect(run(broadside, 3).at(-1)!.mode).toBe('merged');
    expect(run(surfaced(550), 10).every((x) => x.mode === 'split')).toBe(true);
  });

  it('looks down on boats seen end-on, so that their length shows, and from a little above seen from the side', () => {
    expect(endOn(0, [0, 0])).toBe(1);
    expect(endOn(Math.PI, [0, 0])).toBe(1);
    expect(endOn(Math.PI / 2, [0, 0])).toBeCloseTo(0, 9);
    expect(endOn(0, [0, Math.PI / 2])).toBeCloseTo(0, 9);
    const steep = (s: ShareState) => -s.eyeDepth / s.distance;
    // Abeam on the same course: straight across is along their courses, so the camera is high above them.
    const abeam = run(surfaced(400), 3).at(-1)!;
    expect(steep(abeam)).toBeGreaterThan(LOOK_DOWN.endOn * 0.95);
    // Broadside to the camera: a little above.
    const side = run(() => ({ a: [0, 0, 4] as Ned, b: [0, 400, 4] as Ned, headings: [Math.PI / 2, Math.PI / 2] as [number, number] }), 3).at(-1)!;
    expect(steep(side)).toBeLessThan(LOOK_DOWN.side + 0.1);
    // Looked down on, both boats show most of their length, and both are in the picture with player 1 on the left.
    const eye = eyeOf(abeam.centre, abeam.yaw, abeam.distance, abeam.eyeDepth);
    const low = eyeOf(abeam.centre, abeam.yaw, abeam.distance, -(10 + LOOK_DOWN.side * abeam.distance));
    for (const p of [[0, 0, 4], [0, 400, 4]] as Ned[]) {
      expect(seenShare(eye, p, 0, FOV, ASPECT)).toBeGreaterThan(MERGE_SHARE);
      // Looked down on, it shows more of its length than from the low camera at the same distance.
      expect(seenShare(eye, p, 0, FOV, ASPECT)).toBeGreaterThan(seenShare(low, p, 0, FOV, ASPECT));
    }
    const pa = projectShared(abeam, [0, 0, 4], FOV, ASPECT);
    const pb = projectShared(abeam, [0, 400, 4], FOV, ASPECT);
    expect(pa.x).toBeLessThan(pb.x);
    for (const p of [pa, pb]) expect(Math.abs(p.y)).toBeLessThan(1);
  });

  it('under the water follows the fog: close boats go together in clear water, not in murky', () => {
    expect(run(submerged(30), 3).at(-1)!.mode).toBe('merged');
    expect(run(submerged(150), 10).every((x) => x.mode === 'split')).toBe(true);
    // Murky water: the external view's distance alone is beyond what the fog lets through.
    expect(run(submerged(30), 10, () => 60).every((x) => x.mode === 'split')).toBe(true);
    // The scene's fog gives the limit: clearer in the day in the Atlantic than at night in the Baltic.
    expect(underwaterSight('day', 'atlantic', 20)).toBeGreaterThan(underwaterSight('night', 'baltic', 20));
    expect(run(submerged(30), 3, (d) => underwaterSight('day', 'atlantic', d)).at(-1)!.mode).toBe('merged');
    expect(run(submerged(30), 10, (d) => underwaterSight('night', 'baltic', d)).every((x) => x.mode === 'split')).toBe(true);
  });

  it('keeps a state at least its least time, and has hysteresis at the limit', () => {
    // Merged at 400 m; then out to a distance between the two limits: stays merged.
    const merged = run(surfaced(400), 3);
    const between = run(surfaced(480), 10, CLEAR, merged.at(-1)!, 3);
    expect(between.every((x) => x.mode === 'merged')).toBe(true);
    // Beyond the limit: apart, but not before the merged state has lasted its least time.
    const far = run(surfaced(1000), 6, CLEAR, merged.at(-1)!, 3);
    const firstApart = far.findIndex((x) => x.mode === 'splitting');
    expect(firstApart).toBeGreaterThanOrEqual(0);
    expect(far.at(-1)!.mode).toBe('split');
    // Back close at once: split at least its least time before going together again.
    const back = run(surfaced(400), 6, CLEAR, far.at(-1)!, 9);
    const again = back.findIndex((x) => x.mode === 'merging');
    const splitAt = far.at(-1)!.since;
    expect(9 + again * 0.1 - splitAt).toBeGreaterThanOrEqual(HOLD - 1e-6);
    expect(SPLIT_SHARE).toBeLessThan(MERGE_SHARE);
  });

  it('splits at once when a player goes to the periscope', () => {
    const merged = run(surfaced(400), 3);
    const s = shareCamera({ a: [0, 0, 4], b: [0, 400, 4], headings: [0, 0], external: false, t: 3, dt: 0.1, fov: FOV, aspect: ASPECT, waterSight: CLEAR }, merged.at(-1)!);
    expect(s.mode).toBe('split');
    expect(s.f).toBe(0);
  });

  it('has both boats in the picture, player 1 on the left, also after they change places', () => {
    const check = (s: ShareState, a: Ned, b: Ned) => {
      const pa = projectShared(s, a, FOV, ASPECT);
      const pb = projectShared(s, b, FOV, ASPECT);
      for (const p of [pa, pb]) {
        expect(p.front).toBe(true);
        expect(Math.abs(p.x)).toBeLessThan(1);
        expect(Math.abs(p.y)).toBeLessThan(1);
      }
      expect(pa.x).toBeLessThan(pb.x);
    };
    for (const [a, b] of [
      [[0, 0, 4], [0, 300, 4]],
      [[0, 0, 4], [300, 0, 4]],
      [[100, 50, 30], [60, 20, 45]],
    ] as [Ned, Ned][]) {
      const s = run(() => ({ a, b }), 4).at(-1)!;
      check(s, a, b);
    }
    // B goes round A: half a turn in 20 s. The camera turns with them, never sharply, and A stays on the left.
    const round = (t: number) => ({ a: [0, 0, 4] as Ned, b: [200 * Math.cos((t / 20) * Math.PI), 200 * Math.sin((t / 20) * Math.PI), 4] as Ned });
    const s = run(round, 24);
    for (let k = 1; k < s.length; k++) expect(Math.abs(Math.atan2(Math.sin(s[k]!.yaw - s[k - 1]!.yaw), Math.cos(s[k]!.yaw - s[k - 1]!.yaw)))).toBeLessThan(0.1);
    const p = round(24);
    check(s.at(-1)!, p.a, p.b);
  });

  it('is never closer than the external view', () => {
    const s = run(() => ({ a: [0, 0, 4], b: [0, 1, 4] }), 2).at(-1)!;
    expect(s.distance).toBeGreaterThanOrEqual(73);
  });

  it('keeps a state for six seconds', () => {
    expect(HOLD).toBe(6);
    const merged = run(surfaced(400), 3);
    // Far apart at once: not apart before the merged state (from t = 1) has lasted its least time.
    const far = run(surfaced(1000), 8, CLEAR, merged.at(-1)!, 3);
    const at = 3 + far.findIndex((x) => x.mode === 'splitting') * 0.1;
    expect(at).toBeGreaterThanOrEqual(merged.at(-1)!.since + HOLD - 1e-6);
    expect(at).toBeLessThan(merged.at(-1)!.since + HOLD + 0.3);
  });
});

/** How many times the screen began to go together or apart. */
const changes = (s: ShareState[], start: ShareState | null = null) => s.filter((x, k) => (x.mode === 'merging' || x.mode === 'splitting') && (k === 0 ? start?.mode : s[k - 1]!.mode) !== x.mode).length;

describe('the common camera at the limit', () => {
  /** Boats abeam on the same course on the surface, the distance going from `from` at `speed` m/s (negative: closing) for `seconds`. */
  const drift = (from: number, speed: number, seconds: number, start: ShareState | null, t0 = 0) => run((t) => ({ a: [0, 0, 4] as Ned, b: [0, from + speed * (t - t0), 4] as Ned }), seconds, CLEAR, start, t0);
  /** The distance where the screen changes for boats hardly moving: together coming in, apart going out. */
  const mergeAt = drift(700, -0.5, 800, null).find((x) => x.mode === 'merging')!.sep;
  const out = drift(300, 0.5, 1200, null);
  const splitAt = out.find((x) => x.mode === 'splitting')!.sep;
  /** Together, a little inside the limit for going apart, and when. */
  const edge = out.findIndex((x) => x.sep > splitAt - 12);
  const settled = out[edge]!;
  const settledT = edge * 0.1 + 0.1;

  it('has the limits where the documentation says: together to about 500 m abeam, apart a good way beyond', () => {
    expect(mergeAt).toBeGreaterThan(420);
    expect(mergeAt).toBeLessThan(560);
    expect(splitAt).toBeGreaterThan(mergeAt * 1.15);
  });

  it('does not flicker for boats weaving at the limit for going together, or at the one for going apart', () => {
    // Side by side at the limit, the distance swinging 3 % each way every ten seconds, for three minutes.
    const weave = (mid: number) => (t: number) => ({ a: [0, 0, 4] as Ned, b: [0, mid * (1 + 0.03 * Math.sin((t * 2 * Math.PI) / 10)), 4] as Ned });
    for (const mid of [mergeAt, mergeAt + 5]) {
      const s = run(weave(mid), 180);
      expect(changes(s)).toBeLessThanOrEqual(1);
    }
    for (const mid of [splitAt - 12, splitAt, splitAt + 5]) {
      const s = run((t) => weave(mid)(t - settledT), 180, CLEAR, settled, settledT);
      expect(changes(s, settled)).toBeLessThanOrEqual(1);
    }
    // The size in the picture itself swinging round each limit, as the fastest boats could make it.
    const fast = (mid: number) => (t: number) => ({ a: [0, 0, 4] as Ned, b: [0, mid * (1 + 0.05 * Math.sin((t * 2 * Math.PI) / 6)), 4] as Ned });
    expect(changes(run(fast(mergeAt), 120))).toBeLessThanOrEqual(1);
    expect(changes(run((t) => fast(splitAt)(t - settledT), 120, CLEAR, settled, settledT), settled)).toBeLessThanOrEqual(1);
  });

  it('goes together a little earlier for boats closing fast, and apart a little earlier for boats opening fast', () => {
    const changeAt = (states: ShareState[], mode: string) => {
      const hit = states.find((x) => x.mode === mode);
      expect(hit).toBeDefined();
      return hit!.sep;
    };
    // Closing at ten metres a second (two boats at ten knots towards each other), from well outside.
    const fastIn = changeAt(drift(mergeAt + 300, -10, 60, null), 'merging');
    expect(fastIn).toBeGreaterThan(mergeAt + 15);
    expect(fastIn).toBeLessThan(mergeAt * 1.15);
    // Opening as fast, from together well inside.
    const inside = out[out.findIndex((x) => x.sep > splitAt - 250)]!;
    const insideT = out.indexOf(inside) * 0.1 + 0.1;
    const fastOut = changeAt(drift(inside.sep, 10, 60, inside, insideT), 'splitting');
    expect(fastOut).toBeLessThan(splitAt - 15);
    expect(fastOut).toBeGreaterThan(splitAt * 0.85);
    // The speed is damped and bounded: a jump to a new place is no speed.
    const jump = run(surfaced(2000), 1, CLEAR, settled, settledT);
    expect(Math.abs(jump[0]!.closing)).toBeLessThan(5);
  });
});

describe('the players steering the common camera', () => {
  const A: Ned = [0, 0, 4];
  const B: Ned = [0, 300, 4];
  const inPicture = (s: ShareState, a: Ned = A, b: Ned = B, headings: [number, number] = [0, 0]) => {
    for (const [p, h] of [[a, headings[0]], [b, headings[1]]] as [Ned, number][]) {
      for (const e of [-35, 35]) {
        const q = projectShared(s, [p[0] + e * Math.cos(h), p[1] + e * Math.sin(h), p[2]], FOV, ASPECT);
        expect(q.front).toBe(true);
        expect(Math.abs(q.x)).toBeLessThan(1);
        expect(Math.abs(q.y)).toBeLessThan(1);
      }
    }
  };
  const steered = (steer: Steer[], seconds = 6, at: { a: Ned; b: Ned } = { a: A, b: B }, sight = CLEAR) => run(() => ({ ...at, steer }), seconds, sight, run(() => at, 3, sight).at(-1)!, 3).at(-1)!;
  const bearing = (s: ShareState) => Math.atan2(s.eye[1] - s.centre[1], s.eye[0] - s.centre[0]);
  const range = (s: ShareState) => Math.hypot(s.eye[0] - s.centre[0], s.eye[1] - s.centre[1], s.eye[2] - s.centre[2]);

  it('starts from the camera standing by itself, and no steering leaves it there', () => {
    const s = steered([]);
    expect(s.eye).toEqual(eyeOf(s.centre, s.yaw, s.distance, s.eyeDepth));
    expect(steered([NO_STEER, NO_STEER]).eye).toEqual(s.eye);
    expect(s.steer).toEqual(NO_STEER);
  });

  it('turns round the point between the boats with a drag, smoothly, and looks at that point', () => {
    const free = steered([]);
    const turned = steered([{ yaw: 0.6, pitch: 0, zoom: 0 }]);
    expect(Math.atan2(Math.sin(bearing(turned) - bearing(free)), Math.cos(bearing(turned) - bearing(free)))).toBeCloseTo(0.6, 3);
    expect(turned.target).toEqual(free.target);
    expect(turned.mode).toBe('merged');
    inPicture(turned);
    // Damped: a tenth of a second after the drag the camera has only begun to turn.
    const first = shareCamera({ a: A, b: B, headings: [0, 0], external: true, t: 9, dt: 0.1, fov: FOV, aspect: ASPECT, waterSight: CLEAR, steer: [{ yaw: 0.6, pitch: 0, zoom: 0 }] }, free);
    expect(first.steer.yaw).toBeGreaterThan(0.05);
    expect(first.steer.yaw).toBeLessThan(0.3);
    // All the way round, the boats stay in the picture.
    for (const yaw of [-3, -1.5, 1.5, 3, 7]) inPicture(steered([{ yaw, pitch: 0.2, zoom: 0 }]));
  });

  it('lifts and lowers within limits: over the water in the air, never under the boats or through the surface below', () => {
    const free = steered([]);
    const high = steered([{ yaw: 0, pitch: 5, zoom: 0 }]);
    const low = steered([{ yaw: 0, pitch: -5, zoom: 0 }]);
    const elev = (s: ShareState) => Math.asin((s.centre[2] - s.eye[2]) / range(s));
    expect(elev(high)).toBeGreaterThan(elev(free));
    expect(elev(high)).toBeLessThanOrEqual(STEER.air[1] + 1e-9);
    expect(low.eye[2]).toBeLessThanOrEqual(-STEER.surface);
    expect(elev(low)).toBeLessThan(elev(free));
    for (const s of [high, low]) inPicture(s);
    // Under the water.
    const deep = { a: [0, 0, 60] as Ned, b: [40, 0, 60] as Ned };
    const up = steered([{ yaw: 0, pitch: 5, zoom: 0 }], 6, deep);
    const down = steered([{ yaw: 0, pitch: -5, zoom: 0 }], 6, deep);
    expect(up.eye[2]).toBeGreaterThanOrEqual(STEER.surface);
    expect(up.eye[2]).toBeLessThan(steered([], 6, deep).eye[2]);
    expect(down.eye[2]).toBeLessThanOrEqual(60 + 1e-6);
    for (const s of [up, down]) inPicture(s, deep.a, deep.b);
  });

  it('zooms with a pinch: never closer than both boats in the picture, never so far that the halves would go apart', () => {
    const free = steered([]);
    const near = steered([{ yaw: 0, pitch: 0, zoom: 4 }]);
    const far = steered([{ yaw: 0, pitch: 0, zoom: -4 }], 20);
    expect(range(near)).toBeLessThan(range(free));
    inPicture(near);
    expect(range(far)).toBeGreaterThan(range(free) * 1.1);
    expect(far.mode).toBe('merged');
    inPicture(far);
    for (const p of [A, B]) expect(seenShare(far.eye, p, 0, FOV, ASPECT)).toBeGreaterThanOrEqual(SPLIT_SHARE);
    // A little pinch is followed as it is.
    const little = steered([{ yaw: 0, pitch: 0, zoom: -0.1 }]);
    expect(range(little) / range(free)).toBeCloseTo(Math.exp(0.1), 2);
    // Under the water the fog is the limit.
    const deep = { a: [0, 0, 60] as Ned, b: [40, 0, 60] as Ned };
    const out = steered([{ yaw: 0, pitch: 0, zoom: -4 }], 20, deep);
    expect(out.mode).toBe('merged');
    for (const p of [deep.a, deep.b]) expect(Math.hypot(p[0] - out.eye[0], p[1] - out.eye[1], p[2] - out.eye[2])).toBeLessThanOrEqual(100);
  });

  it('takes the mean of two players steering, and one player alone fully', () => {
    const one: Steer = { yaw: 0.8, pitch: 0.2, zoom: 0.4 };
    const two: Steer = { yaw: -0.4, pitch: 0, zoom: 0 };
    expect(meanSteer([])).toEqual(NO_STEER);
    expect(meanSteer([one])).toEqual(one);
    expect(meanSteer([one, NO_STEER])).toEqual(one);
    const m = meanSteer([one, two]);
    expect(m.yaw).toBeCloseTo(0.2, 9);
    expect(m.pitch).toBeCloseTo(0.1, 9);
    expect(m.zoom).toBeCloseTo(0.2, 9);
    // The other player's first touch does not halve the offset at once.
    expect(meanSteer([one, { yaw: 0.001, pitch: 0, zoom: 0 }]).yaw).toBeGreaterThan(0.79);
    expect(steered([one, two]).steer.yaw).toBeCloseTo(0.2, 3);
  });

  it('lets go of the steering when the screen splits, so that the halves go together again from the camera itself', () => {
    const turned = steered([{ yaw: 1, pitch: 0.3, zoom: 0.2 }]);
    expect(turned.steer.yaw).toBeCloseTo(1, 3);
    const split = shareCamera({ a: A, b: B, headings: [0, 0], external: false, t: 9, dt: 0.1, fov: FOV, aspect: ASPECT, waterSight: CLEAR, steer: [{ yaw: 1, pitch: 0.3, zoom: 0.2 }] }, turned);
    expect(split.mode).toBe('split');
    expect(split.steer).toEqual(NO_STEER);
    expect(split.eye).toEqual(eyeOf(split.centre, split.yaw, split.distance, split.eyeDepth));
  });

  it("follows what each phone's camera has turned since the halves went together, and a double tap returns to the camera itself", () => {
    const start = { yaw: 3.0, pitch: 0.2, dist: 80 };
    let track: SteerTrack | null = trackSteer(null, start);
    expect(track.sum).toEqual(NO_STEER);
    // A drag past the place where the phone's angle wraps, in small steps as the screen follows it.
    let yaw = 3.0;
    for (let k = 0; k < 40; k++) {
      yaw = Math.atan2(Math.sin(yaw + 0.05), Math.cos(yaw + 0.05));
      track = trackSteer(track, { yaw, pitch: 0.2 + 0.005 * (k + 1), dist: 80 * Math.exp(-0.01 * (k + 1)) });
    }
    // The common camera turns the same way round as the player's own would.
    expect(track.sum.yaw).toBeCloseTo(-2, 9);
    expect(track.sum.pitch).toBeCloseTo(0.2, 9);
    expect(track.sum.zoom).toBeCloseTo(0.4, 9);
    // The phone's camera put back behind the boat, the screen's copy still on its way there: the offset is what is left, and ends at none.
    const home = { yaw: -0.9, pitch: 0.24, dist: 73 };
    track = trackSteer(track, { yaw: -0.8, pitch: 0.3, dist: 90 }, home);
    expect(track.sum.yaw).toBeCloseTo(-0.1, 9);
    expect(track.sum.pitch).toBeCloseTo(0.06, 9);
    track = trackSteer(track, home);
    expect(track.sum.yaw).toBeCloseTo(0, 9);
    expect(track.sum.pitch).toBeCloseTo(0, 9);
    expect(track.sum.zoom).toBeCloseTo(0, 9);
    // The same turn of the phone's camera moves the player's own eye and the common one the same way round.
    const own = (o: { yaw: number; pitch: number; dist: number }) => orbitPose([0, 0, 4], o);
    const before = own({ yaw: 0.3, pitch: 0.2, dist: 80 });
    const after = own({ yaw: 0.5, pitch: 0.2, dist: 80 });
    const turn = Math.atan2(after.eye[1], after.eye[0]) - Math.atan2(before.eye[1], before.eye[0]);
    expect(steerFrom({ yaw: 0.3, pitch: 0.2, dist: 80 }, { yaw: 0.5, pitch: 0.2, dist: 80 }).yaw).toBeCloseTo(turn, 9);
    // The usual place: behind the boat on the port quarter, above it, 73 m off (scene.ts).
    const usual = orbitPose([100, 200, 10], { yaw: Math.atan2(-55, 45), pitch: Math.asin(18 / Math.hypot(55, 18, 45)), dist: Math.hypot(55, 18, 45) });
    expect(usual.eye[0]).toBeCloseTo(100 - 45, 6);
    expect(usual.eye[1]).toBeCloseTo(200 - 55, 6);
    expect(usual.eye[2]).toBeCloseTo(10 - 18, 6);
  });
});

describe('the glide between a player\'s own camera and the common one', () => {
  it('is the own camera at the start, the common one at the end, and eased between', () => {
    const own: Pose = { eye: [10, 20, -30], target: [0, 0, 4] };
    const common: Pose = { eye: [-200, 150, -80], target: [0, 150, 4] };
    expect(glideCamera(own, common, 0)).toEqual({ eye: [...own.eye], target: [...own.target] });
    expect(glideCamera(own, common, 1)).toEqual({ eye: [...common.eye], target: [...common.target] });
    const mid = glideCamera(own, common, 0.5);
    expect(mid.eye[0]).toBeCloseTo(-95, 9);
    expect(mid.target[1]).toBeCloseTo(75, 9);
    // Slow at both ends.
    expect(glideCamera(own, common, 0.1).eye[0]).toBeGreaterThan(10 - 210 * 0.05);
    expect(glideCamera(own, common, 0.9).eye[0]).toBeLessThan(-200 + 210 * 0.05);
    let last = own.eye[0];
    for (let f = 0.05; f <= 1.0001; f += 0.05) {
      const x = glideCamera(own, common, f).eye[0];
      expect(Math.abs(x - last)).toBeLessThan(210 * 0.08);
      last = x;
    }
  });
});

describe('the line between the halves, and the arrow to the other boat', () => {
  /** A camera south of `p`, looking north at it from a little above. */
  const fromSouth = (p: Ned): Pose => ({ eye: [p[0] - 70, p[1], p[2] - 15], target: p });
  const fromNorth = (p: Ned): Pose => ({ eye: [p[0] + 70, p[1], p[2] - 15], target: p });
  const a: Ned = [0, 0, 30];

  it('leans across the direction to the other boat as the cameras see it, at most fifteen degrees', () => {
    const cams = (b: Ned): [Pose, Pose] => [fromSouth(a), fromSouth(b)];
    // Straight to the right in both pictures: upright.
    expect(dividerTilt(cams([0, 600, 30]), a, [0, 600, 30])).toBeCloseTo(0, 9);
    // To the right and ahead (up in a picture seen from above the stern): the right half reaches up over the middle.
    const ahead: Ned = [600, 600, 30];
    expect(dividerTilt(cams(ahead), a, ahead)).toBeGreaterThan(0.05);
    expect(dividerTilt(cams(ahead), a, ahead)).toBeLessThanOrEqual(MAX_TILT);
    // Deeper: the other way.
    const below: Ned = [0, 300, 200];
    expect(dividerTilt(cams(below), a, below)).toBeLessThan(-0.05);
    expect(dividerTilt(cams(below), a, below)).toBeGreaterThanOrEqual(-MAX_TILT);
    // Cameras that see it in opposite ways say nothing; nor do boats in the same place.
    const up: Ned = [0, 300, 4];
    const opposite: [Pose, Pose] = [{ eye: [0, -70, 30], target: a }, { eye: [0, 370, 4], target: up }];
    expect(Math.abs(dividerTilt(opposite, a, [0, 300, 30]))).toBeLessThan(1e-9);
    expect(dividerTilt(cams(a), a, a)).toBe(0);
    expect(MAX_TILT).toBeCloseTo((15 * Math.PI) / 180, 9);
    // From the other side the other boat is to the left in both pictures: player 2 keeps the right half, and the lean says up or down only.
    const north: [Pose, Pose] = [fromNorth(a), fromNorth(below)];
    expect(dividerTilt(north, a, below)).toBeLessThan(-0.05);
  });

  it('is drawn leaning only while split with both in the external view, smoothly, and upright as the halves go together', () => {
    const far: Ned = [900, 900, 30];
    const cams: [Pose, Pose] = [fromSouth(a), fromSouth(far)];
    const s = run(() => ({ a, b: far, cams }), 10);
    expect(s[0]!.tilt).toBeCloseTo(dividerTilt(cams, a, far), 9);
    expect(s.at(-1)!.mode).toBe('split');
    expect(s.at(-1)!.tilt).toBeGreaterThan(0.05);
    // Without the cameras, or with a player in the periscope: upright.
    expect(run(() => ({ a, b: far }), 2).at(-1)!.tilt).toBe(0);
    expect(run(() => ({ a, b: far, cams, external: false }), 2, CLEAR, s.at(-1)!, 10).at(-1)!.tilt).toBe(0);
    // A camera swung round: the line follows over a second or two, not at once.
    const swung: [Pose, Pose] = [fromSouth(a), { eye: [far[0], far[1] - 70, 100], target: far }];
    const after = run(() => ({ a, b: far, cams: swung }), 5, CLEAR, s.at(-1)!, 10);
    expect(Math.abs(after[0]!.tilt - s.at(-1)!.tilt)).toBeLessThan(0.1);
    expect(Math.abs(after[0]!.tilt - dividerTilt(swung, a, far))).toBeGreaterThan(0.2);
    expect(after.at(-1)!.tilt).toBeCloseTo(dividerTilt(swung, a, far), 2);
    // Going together: the lean goes with the glide, and is none in the one picture.
    const near: Ned = [20, 40, 22];
    const nearCams: [Pose, Pose] = [fromSouth(a), fromSouth(near)];
    const together = run(() => ({ a, b: near, cams: nearCams }), 4, () => 400);
    expect(together[0]!.mode).toBe('merging');
    expect(Math.abs(together[0]!.lean)).toBeGreaterThan(0.05);
    expect(Math.abs(together[5]!.tilt)).toBeLessThan(Math.abs(together[5]!.lean));
    expect(together.at(-1)!.mode).toBe('merged');
    expect(together.at(-1)!.tilt).toBe(0);
  });

  it('puts the arrow on the edge of the half, in the direction of the other boat in the picture', () => {
    const cam = fromSouth(a);
    // East of a camera looking north: to the right. North-east and far: to the right and up (ahead). Below: down.
    const right = screenDirection(cam, [0, 500, 0]);
    expect(right.x).toBeCloseTo(500, 6);
    expect(right.y).toBeCloseTo(0, 6);
    expect(screenDirection(cam, [500, 0, 0]).y).toBeGreaterThan(0);
    expect(screenDirection(cam, [0, 0, 100]).y).toBeLessThan(0);
    const r = edgePoint(1, 0, 400, 300, 50);
    expect([r.x, r.y]).toEqual([350, 150]);
    expect(r.angle).toBeCloseTo(0, 9);
    // Up in the picture is towards the top of the box, and the arrow turned a quarter anticlockwise.
    const u = edgePoint(0, 1, 400, 300, 50);
    expect(u.x).toBeCloseTo(200, 9);
    expect(u.y).toBeCloseTo(50, 9);
    expect(u.angle).toBeCloseTo(-Math.PI / 2, 9);
    // Any direction: on the edge, inside the box.
    for (let k = 0; k < 16; k++) {
      const p = edgePoint(Math.cos(k), Math.sin(k), 400, 300, 50);
      expect(p.x).toBeGreaterThanOrEqual(50 - 1e-9);
      expect(p.x).toBeLessThanOrEqual(350 + 1e-9);
      expect(p.y).toBeGreaterThanOrEqual(50 - 1e-9);
      expect(p.y).toBeLessThanOrEqual(250 + 1e-9);
      expect(Math.min(Math.abs(p.x - 50), Math.abs(p.x - 350), Math.abs(p.y - 50), Math.abs(p.y - 250))).toBeLessThan(1e-6);
    }
    expect(Number.isFinite(edgePoint(0, 0, 400, 300, 50).x)).toBe(true);
  });
});

describe('the common camera with both boats deep', () => {
  it('stands level with them, a little above, and does not climb towards the surface', () => {
    for (const depth of [40, 150, 240]) {
      for (const [sep, headings] of [[30, [0, 0]], [60, [Math.PI / 2, Math.PI / 2]], [90, [0, 1]]] as [number, [number, number]][]) {
        const at = () => ({ a: [0, 0, depth] as Ned, b: [sep, 0, depth + 10] as Ned, headings });
        const s = run(at, 4, () => 400).at(-1)!;
        expect(s.mode).toBe('merged');
        const mean = depth + 5;
        expect(s.eyeDepth).toBeLessThan(mean - LEVEL.min + 1e-6);
        expect(s.eyeDepth).toBeGreaterThanOrEqual(mean - LEVEL.max - 1e-6);
        for (const p of [at().a, at().b]) {
          const q = projectShared(s, p, FOV, ASPECT);
          expect(q.front).toBe(true);
          expect(Math.abs(q.x)).toBeLessThan(1);
          expect(Math.abs(q.y)).toBeLessThan(1);
        }
      }
    }
    // The fog still decides, by the sight where the camera now stands.
    const murkyBelow = (d: number) => (d > 100 ? 60 : 400);
    expect(run(() => ({ a: [0, 0, 150], b: [30, 0, 150] }), 10, murkyBelow).every((x) => x.mode === 'split')).toBe(true);
    expect(run(() => ({ a: [0, 0, 60], b: [30, 0, 60] }), 4, murkyBelow).at(-1)!.mode).toBe('merged');
  });

  it('stays above the boats, under the surface, with one at the surface and one below, and in the air with both up', () => {
    const mixed = run(() => ({ a: [0, 0, 4], b: [40, 0, 40] }), 4, () => 400).at(-1)!;
    expect(mixed.eyeDepth).toBeGreaterThanOrEqual(6);
    expect(mixed.eyeDepth).toBeLessThan(22 - LEVEL.min);
    expect(run(surfaced(300), 4).at(-1)!.eyeDepth).toBeLessThan(0);
    expect(AIR_VISIBLE_DEPTH).toBe(12);
  });
});
