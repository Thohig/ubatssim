/**
 * The manoeuvring courses (src/control/courses.ts): the gates lie in water a boat can take them in, the way between
 * them is open, the buoys float, and the rules that follow a boat through a course.
 */
import { describe, expect, it } from 'vitest';
import { AREA_INFO } from '../src/control/areas';
import { COURSE, COURSE_ENDED, CourseWatch, areaCourses, courseBuoys, courseById, courseTime, type BoatAt, type Course } from '../src/control/courses';
import { SharedWorld, type Player } from '../src/control/sharedWorld';
import { snapshotFor, worldInfo } from '../src/net/snapshot';
import { AREAS, type AreaId } from '../src/sim/config/areas';
import { heightFunction } from '../src/sim/terrain';

const AREA_IDS = Object.keys(AREAS) as AreaId[];
const depthAt = (area: AreaId) => {
  const h = heightFunction(AREAS[area].terrain);
  return (n: number, e: number) => -h(n, e);
};
/** Water under the keel of a boat at this depth, with room: the hull's radius and the fins, and a margin. */
const NEEDS = 12;
/** On the surface the boat draws 6 m. */
const needs = (least: number) => (least === 0 ? 9 : least + NEEDS);

describe('the courses in the terrain', () => {
  it('has courses in every area, with unique ids', () => {
    const ids = AREA_IDS.flatMap((a) => areaCourses(a).map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of AREA_IDS) {
      expect(areaCourses(a).length, a).toBeGreaterThanOrEqual(4);
      for (const c of areaCourses(a)) expect(courseById(c.id)).toBe(c);
    }
    // The eight kinds.
    for (const id of ['westCoast-sound', 'fjord-entry', 'shelf-canyon', 'westCoast-astern', 'baltic-hover', 'shelf-wreck', 'westCoast-keel', 'westCoast-gates', 'westCoast-meet']) expect(courseById(id), id).not.toBeNull();
  });

  it('has every gate in water deep enough for the depth it asks', () => {
    for (const a of AREA_IDS) {
      const d = depthAt(a);
      for (const c of areaCourses(a)) {
        c.gates.forEach((g, i) => {
          const least = Math.max(g.depth?.[0] ?? 0, c.minDepth ?? 0);
          expect(d(g.at[0], g.at[1]), `${c.id} gate ${i + 1}`).toBeGreaterThan(needs(least));
          if (g.depth) expect(g.depth[1]).toBeGreaterThan(g.depth[0]);
          if (c.maxDepth !== undefined) expect(least, c.id).toBeLessThan(c.maxDepth);
        });
      }
    }
  });

  it('has open water between the gates, at the shallowest depth the course allows', () => {
    for (const a of AREA_IDS) {
      const d = depthAt(a);
      for (const c of areaCourses(a)) {
        for (let i = 1; i < c.gates.length; i++) {
          const [p, q] = [c.gates[i - 1]!, c.gates[i]!];
          const least = Math.max(c.minDepth ?? 0, Math.min(p.depth?.[0] ?? 0, q.depth?.[0] ?? 0));
          const far = Math.hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]);
          let shallowest = Infinity;
          for (let s = 0; s <= far; s += 10) shallowest = Math.min(shallowest, d(p.at[0] + ((q.at[0] - p.at[0]) * s) / far, p.at[1] + ((q.at[1] - p.at[1]) * s) / far));
          expect(shallowest, `${c.id} gates ${i}–${i + 1}`).toBeGreaterThan(needs(least));
        }
      }
    }
  });

  it('has its buoys afloat, and none on the area’s own', () => {
    for (const a of AREA_IDS) {
      const d = depthAt(a);
      const own = AREA_INFO[a].buoys ?? [];
      for (const b of courseBuoys(a)) {
        expect(d(b.position[0], b.position[1]), `${a} ${b.position}`).toBeGreaterThan(3);
        for (const o of own) expect(Math.hypot(o.position[0] - b.position[0], o.position[1] - b.position[1]), `${a} ${b.position}`).toBeGreaterThan(15);
      }
    }
  });

  it('has the depot ship’s gate under its keel and the first start clear of every first gate', () => {
    for (const a of AREA_IDS) {
      const keel = courseById(`${a}-keel`)!;
      expect(keel.gates[0]!.at).toEqual(AREA_INFO[a].patrol.depot.position);
      // A freighter of 90 m draws 5.4 m: the sail's top (8 m over the boat's centre) well under it.
      expect(keel.gates[0]!.depth![0]).toBeGreaterThanOrEqual(5.4 + 8 + 6);
      const start = AREA_INFO[a].starts[0]!.initial;
      for (const c of areaCourses(a)) {
        const g = c.gates[0]!;
        expect(Math.hypot((start.north ?? 0) - g.at[0], (start.east ?? 0) - g.at[1]), `${c.id}`).toBeGreaterThan(g.radius + 150);
      }
    }
  });
});

const at = (north: number, east: number, depth = 0, u = 2): BoatAt => ({ north, east, depth, u });
const three: Course = {
  id: 'three',
  title: 'Tre',
  description: '',
  gates: [
    { at: [0, 0], radius: 50 },
    { at: [500, 0], radius: 50, depth: [10, 20] },
    { at: [1000, 0], radius: 50 },
  ],
  minDepth: 5,
};

describe('following a boat through a course', () => {
  it('starts in the first gate, takes the gates in order and times the run', () => {
    const w = new CourseWatch([three]);
    expect(w.update(at(-200, 0, 12), 0, 0.1)).toEqual([]);
    expect(w.update(at(-20, 0, 12), 10, 0.1)).toEqual([{ kind: 'started', course: three }]);
    // The last gate before the second counts for nothing.
    expect(w.update(at(1000, 0, 12), 20, 0.1)).toEqual([]);
    // The second gate at the wrong depth does not either.
    expect(w.update(at(500, 0, 30), 30, 0.1)).toEqual([]);
    expect(w.update(at(500, 0, 15), 40, 0.1)).toEqual([{ kind: 'gate', course: three, gate: 2 }]);
    expect(w.run?.gate).toBe(2);
    expect(w.update(at(1000, 0, 15), 100, 0.1)).toEqual([{ kind: 'finished', course: three, time: 90 }]);
    expect(w.run).toBeNull();
  });

  it('ends a run that breaks the rule or takes too long, and starts again on coming back to the start', () => {
    const w = new CourseWatch([three]);
    w.update(at(0, 0, 12), 0, 0.1);
    expect(w.update(at(200, 0, 3), 5, 0.1)).toEqual([{ kind: 'ended', course: three, reason: COURSE_ENDED.surfaced }]);
    // Lying in the first gate does not start a run: coming into it does.
    w.update(at(0, 0, 12), 6, 0.1);
    expect(w.run?.course).toBe(three);
    w.update(at(200, 0, 12), 7, 0.1);
    expect(w.update(at(200, 0, 12), 8 + COURSE.timeout, 0.1)).toEqual([{ kind: 'ended', course: three, reason: COURSE_ENDED.time }]);
    expect(w.update(at(200, 0, 12), 9 + COURSE.timeout, 0.1)).toEqual([]);
    const deep = new CourseWatch([{ ...three, minDepth: undefined, maxDepth: 25 }]);
    deep.update(at(0, 0, 12), 0, 0.1);
    expect(deep.update(at(100, 0, 26), 1, 0.1)[0]).toMatchObject({ kind: 'ended', reason: COURSE_ENDED.deep });
  });

  it('wants the boat still on a station for the whole time', () => {
    const station: Course = { id: 's', title: 'S', description: '', gates: [{ at: [0, 0], radius: 100, depth: [78, 82], hold: 60 }] };
    const w = new CourseWatch([station]);
    expect(w.update(at(0, 0, 80, 0.2), 0, 1)).toEqual([{ kind: 'started', course: station }]);
    for (let t = 1; t < 40; t++) expect(w.update(at(0, 0, 80, 0.2), t, 1)).toEqual([]);
    // Too fast, or out of the depth: the time starts again.
    w.update(at(0, 0, 80, 1.0), 40, 1);
    expect(w.run?.held).toBe(0);
    w.update(at(0, 0, 80, 0.1), 41, 1);
    w.update(at(0, 0, 85, 0.1), 42, 1);
    expect(w.run?.held).toBe(0);
    let done: unknown[] = [];
    for (let t = 43; t < 43 + 60 && done.length === 0; t++) done = w.update(at(0, 0, 80, 0.1), t, 1);
    expect(done).toEqual([{ kind: 'finished', course: station, time: 102 }]);
    // Leaving the station gives it up.
    const again = new CourseWatch([station]);
    again.update(at(0, 0, 80, 0.1), 0, 1);
    again.update(at(300, 0, 80, 0.1), 1, 1);
    expect(again.run).toBeNull();
  });

  it('takes a gate astern only going astern, and a meeting only with another boat there', () => {
    const back: Course = { id: 'b', title: 'B', description: '', gates: [{ at: [0, 0], radius: 50, astern: true }, { at: [-200, 0], radius: 50, astern: true }] };
    const w = new CourseWatch([back]);
    expect(w.update(at(0, 0, 30, 1), 0, 1)).toEqual([]);
    expect(w.update(at(0, 0, 30, -1), 1, 1)).toEqual([{ kind: 'started', course: back }]);
    expect(w.update(at(-200, 0, 30, 1), 2, 1)).toEqual([]);
    expect(w.update(at(-200, 0, 30, -1), 3, 1)).toEqual([{ kind: 'finished', course: back, time: 2 }]);

    const meet: Course = { id: 'm', title: 'M', description: '', gates: [{ at: [0, 0], radius: 250, meet: true }] };
    const m = new CourseWatch([meet]);
    expect(m.update(at(100, 0, 0, 1), 0, 1)).toEqual([{ kind: 'started', course: meet }]);
    expect(m.update(at(100, 0, 0, 1), 1, 1, [at(900, 0, 0, 1)])).toEqual([]);
    expect(m.update(at(100, 0, 0, 1), 2, 1, [at(-100, 0, 0, 4)])).toEqual([]);
    expect(m.update(at(100, 0, 0, 1), 3, 1, [at(-100, 0, 0, 1)])).toEqual([{ kind: 'finished', course: meet, time: 3 }]);
  });

  it('writes a time as minutes and seconds', () => {
    expect(courseTime(402)).toBe('6:42');
    expect(courseTime(59.6)).toBe('1:00');
    expect(courseTime(5)).toBe('0:05');
  });
});

describe('the courses in the shared world', () => {
  const ENV = { area: 'westCoast', sea: 'calm', conditions: 'day' } as const;
  /** Puts a boat somewhere, level and still (the whole state vector is replaced, never changed in place). */
  const place = (p: Player, north: number, east: number, depth: number, u = 0) => {
    const y = new Float64Array(p.sim.y);
    y[0] = north;
    y[1] = east;
    y[2] = depth;
    y[7] = u;
    p.sim.y = y;
  };
  const tick = (w: SharedWorld) => {
    for (let i = 0; i < 10; i++) w.step();
  };
  const lines = (p: Player) => p.ctrl.log.map((e) => e.text);

  it('says nothing to a boat at its start, and has no course for a bot', () => {
    const w = new SharedWorld(ENV, { bots: 1 });
    const p = w.join('a', 'U Ett')!;
    for (let i = 0; i < 50; i++) w.step();
    expect(p.course?.run).toBeNull();
    expect(lines(p).some((t) => t.startsWith('Banan'))).toBe(false);
    expect(w.players.find((x) => x.bot)!.course).toBeNull();
    expect(snapshotFor(w, p).own!.course).toBeNull();
  });

  it('follows a boat through the slalom, tells the others and keeps the best time', () => {
    const w = new SharedWorld(ENV);
    const a = w.join('a', 'U Ett')!;
    const b = w.join('b', 'U Två')!;
    const c = courseById('westCoast-gates')!;
    c.gates.forEach((g, i) => {
      place(a, g.at[0], g.at[1], 2);
      tick(w);
      if (i === 0) {
        expect(snapshotFor(w, a).own!.course).toMatchObject({ id: c.id, gate: 1 });
        expect(snapshotFor(w, b).own!.course).toBeNull();
      }
      // Between the gates.
      place(a, g.at[0] + 60, g.at[1] + 60, 2);
      tick(w);
    });
    expect(lines(a)).toContain(`Banan Grindarna: start. ${c.description}`);
    expect(lines(a)).toContain('Banan Grindarna: grind 2 av 5 klar.');
    expect(lines(a).some((t) => /^Banan Grindarna klar på 0:\d\d: bästa tiden hittills\.$/.test(t))).toBe(true);
    expect(lines(b).some((t) => /^U Ett klarade banan Grindarna på 0:\d\d\.$/.test(t))).toBe(true);
    expect(w.best.get(c.id)?.name).toBe('U Ett');
    expect(worldInfo(w, a).best).toEqual([{ id: c.id, name: 'U Ett', time: w.best.get(c.id)!.time }]);
    expect(w.bestVersion).toBe(1);
  });

  it('ends a run that goes too deep, and passes a boat under the depot ship’s keel', () => {
    const w = new SharedWorld(ENV);
    const a = w.join('a', 'U Ett')!;
    const gates = courseById('westCoast-gates')!.gates;
    place(a, gates[0]!.at[0], gates[0]!.at[1], 2);
    tick(w);
    place(a, gates[0]!.at[0] + 100, gates[0]!.at[1], 40);
    tick(w);
    expect(lines(a)).toContain('Banan Grindarna avbruten: ubåten gick för djupt.');
    const keel = courseById('westCoast-keel')!.gates[0]!;
    place(a, keel.at[0], keel.at[1], 30);
    tick(w);
    expect(lines(a)).toContain('Banan Under kölen klar.');
    expect(lines(a).some((t) => t.startsWith('Banan Under kölen: start'))).toBe(false);
  });

  it('lets two boats meet, and not one alone', () => {
    const w = new SharedWorld(ENV);
    const a = w.join('a', 'U Ett')!;
    const b = w.join('b', 'U Två')!;
    const m = courseById('westCoast-meet')!.gates[0]!;
    place(a, m.at[0] + 50, m.at[1], 2);
    tick(w);
    expect(lines(a).some((t) => t.startsWith('Banan Mötet: start'))).toBe(true);
    expect(lines(a)).not.toContain('Banan Mötet klar.');
    place(b, m.at[0] - 150, m.at[1], 2);
    tick(w);
    tick(w);
    expect(lines(a)).toContain('Banan Mötet klar.');
    expect(lines(b)).toContain('Banan Mötet klar.');
  });
});
