// The shared screen's common camera without graphics: the boats' size in the picture, the fog under the water,
// the hysteresis and the least time, both boats in the picture, player 1 always on the left, and a player in the
// periscope splitting the screen.
import { describe, expect, it } from 'vitest';
import { underwaterSight } from '../src/render/environment';
import { endOn, eyeOf, GLIDE, HOLD, LOOK_DOWN, MERGE_SHARE, projectShared, seenShare, shareCamera, SPLIT_SHARE, type Ned, type ShareInput, type ShareState } from '../src/game/shareCamera';

const FOV = 55;
const ASPECT = 16 / 9;
/** Clear water: half the contrast at ~100 m. */
const CLEAR: (depth: number) => number = () => 100;

/** Runs the camera for `seconds` with the boats where `at(t)` puts them; returns every state. */
function run(at: (t: number) => { a: Ned; b: Ned; headings?: [number, number]; external?: boolean }, seconds: number, waterSight: (depth: number) => number = CLEAR, start: ShareState | null = null, t0 = 0, aspect = ASPECT) {
  const dt = 0.1;
  const out: ShareState[] = [];
  let s = start;
  for (let t = t0; t < t0 + seconds - 1e-9; t += dt) {
    const p = at(t);
    const i: ShareInput = { a: p.a, b: p.b, headings: p.headings ?? [0, 0], external: p.external ?? true, t, dt, fov: FOV, aspect, waterSight };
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
});
