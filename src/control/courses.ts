/**
 * The manoeuvring courses: narrow passages and exercises that lie in the world for everyone, to be run at any time.
 * A course is a row of gates. A boat that comes into the first gate has started, takes the gates in order and
 * is timed to the last; breaking the course's rule (the surface, the depth) ends the run. Some gates are stations:
 * the boat must lie still in them for a time, or meet another boat there.
 *
 * Data and pure rules, deterministic (world time only): `SharedWorld` follows each player's boat with a
 * `CourseWatch` and writes the log lines. The gates are tested against the terrain (tests/courses.test.ts).
 */
import { T } from '../i18n/mark';
import { AREAS, type AreaId } from '../sim/config/areas';
import { SHELF_TERRAIN } from '../sim/config/terrain';
import { canyonAt, heightFunction } from '../sim/terrain';
import { AREA_INFO } from './areas';

export interface Gate {
  /** The gate's centre [north, east] [m] and how near the boat's centre must come [m]. */
  at: [number, number];
  radius: number;
  /** The depth the boat must have in the gate [m], least and most. */
  depth?: [number, number];
  /** The boat must be going astern through the water. */
  astern?: boolean;
  /** A station: the boat lies in the gate, slower than `COURSE.stillSpeed`, for this long [s]. */
  hold?: number;
  /** A meeting: another player's boat must be in the gate at the same time, both slower than `COURSE.meetSpeed`. */
  meet?: boolean;
}

export interface Course {
  /** Unique over all areas. */
  id: string;
  title: string;
  /** One line: what to do. */
  description: string;
  gates: Gate[];
  /** Between the first gate and the last the boat stays deeper than this [m] … */
  minDepth?: number;
  /** … and shallower than this. */
  maxDepth?: number;
  /** Buoys in pairs across the track at the gates (a course on or near the surface), else one at the start and one at the end. */
  marked?: boolean;
}

export const COURSE = {
  /** A boat on a station lies stiller than this through the water [m/s] (1 knot). */
  stillSpeed: 0.52,
  /** Boats that meet go slower than this [m/s] (3 knots). */
  meetSpeed: 1.55,
  /** A gate "astern" wants at least this speed astern [m/s]. */
  asternSpeed: 0.1,
  /** A run that has not reached its next gate in this time is over [s]. */
  timeout: 2400,
  /** Two boats that finish the same course within this time of each other went in column [s] … */
  column: 240,
  /** … if not closer in time than this (side by side is not a column) [s]. */
  columnGap: 15,
  /** Half the distance between the two buoys of a marked gate, over the gate's radius. */
  buoyAt: 1,
} as const;

const gate = (north: number, east: number, radius: number, more: Partial<Gate> = {}): Gate => ({ at: [north, east], radius, ...more });

/** A slalom of gates at periscope depth or on the surface from a point along a course: every other gate to each side. */
function slalom(from: [number, number], headingDeg: number, count = 5, step = 200, side = 80): Gate[] {
  const h = (headingDeg * Math.PI) / 180;
  const out: Gate[] = [];
  for (let i = 0; i < count; i++) {
    const s = i === 0 || i === count - 1 ? 0 : i % 2 === 1 ? side : -side;
    out.push(gate(Math.round(from[0] + Math.cos(h) * step * i - Math.sin(h) * s), Math.round(from[1] + Math.sin(h) * step * i + Math.cos(h) * s), 45, { depth: [0, 20] }));
  }
  return out;
}

/** The courses every area has: under the depot ship's keel, the slalom, and the meeting for two. */
function common(area: AreaId, slalomFrom: [number, number], slalomHeading: number, meetAt: [number, number]): Course[] {
  const depot = AREA_INFO[area].patrol.depot.position;
  return [
    {
      id: `${area}-keel`,
      title: T`Under kölen`,
      description: T`Gå under depåfartygets köl, på 22–50 m djup.`,
      // Towards the ship, under it, and clear on the other side: from either end.
      gates: [gate(depot[0], depot[1], 20, { depth: [22, 50] })],
    },
    {
      id: `${area}-gates`,
      title: T`Grindarna`,
      description: T`Fem bojpar i sicksack, i ytläge eller på periskopdjup.`,
      gates: slalom(slalomFrom, slalomHeading),
      maxDepth: 25,
      marked: true,
    },
    {
      id: `${area}-meet`,
      title: T`Mötet`,
      description: T`Två ubåtar möts vid bojen: båda inom 250 m och under 3 knop samtidigt.`,
      gates: [gate(meetAt[0], meetAt[1], 250, { meet: true })],
    },
  ];
}

const canyon = (east: number, more: Partial<Gate> = {}): Gate => gate(Math.round(canyonAt(east, SHELF_TERRAIN)!.centre), east, 160, more);

const COURSES: Record<AreaId, Course[]> = {
  westCoast: [
    {
      id: 'westCoast-sound',
      title: T`Genom sundet`,
      description: T`Norrut genom det smala sundet i skärgården, 20–60 m djupt, utan att gå på grund.`,
      gates: [gate(-300, 2500, 70), gate(0, 2560, 60), gate(300, 2640, 60), gate(500, 2740, 60), gate(700, 2800, 60), gate(900, 2830, 60), gate(1200, 2848, 60)],
      maxDepth: 25,
      marked: true,
    },
    {
      id: 'westCoast-astern',
      title: T`Back`,
      description: T`Backa 450 m söderut genom fyra grindar, på 20–60 m djup.`,
      gates: [0, -150, -300, -450].map((n) => gate(-900 + n, 400, 60, { astern: true, depth: [20, 60] })),
      minDepth: 12,
    },
    ...common('westCoast', [-300, 1250], 90, [800, 600]),
  ],
  baltic: [
    {
      id: 'baltic-hover',
      title: T`Sväva`,
      description: T`Ligg stilla på 80 m ±2 m, under språngskiktet, i två minuter.`,
      gates: [gate(-600, -2600, 150, { depth: [78, 82], hold: 120 })],
    },
    ...common('baltic', [0, -1700], 90, [900, -2400]),
  ],
  fjord: [
    {
      id: 'fjord-entry',
      title: T`Fjordinloppet`,
      description: T`Neddykt över tröskeln på 55 m och in i fjorden till bojen. Gå inte grundare än 15 m.`,
      gates: [
        gate(-1000, 20, 120, { depth: [15, 60] }),
        gate(0, 40, 80, { depth: [15, 42] }),
        gate(600, 150, 90, { depth: [15, 120] }),
        gate(1200, 400, 90, { depth: [15, 200] }),
        gate(1800, 420, 90, { depth: [15, 200] }),
        gate(2400, 140, 100, { depth: [15, 200] }),
      ],
      minDepth: 15,
    },
    ...common('fjord', [-3000, -350], 0, [-2200, 300]),
  ],
  atlantic: [
    {
      id: 'atlantic-hover',
      title: T`Sväva`,
      description: T`Ligg stilla på 150 m ±2 m i två minuter, med 1 800 m under kölen.`,
      gates: [gate(1200, 800, 150, { depth: [148, 152], hold: 120 })],
    },
    ...common('atlantic', [0, 400], 90, [-800, 800]),
  ],
  shelf: [
    {
      id: 'shelf-canyon',
      title: T`Kanjonen`,
      description: T`Neddykt upp genom undervattenskanjonen, nere mellan väggarna: djupare än 170 m hela vägen.`,
      gates: [800, 1500, 2200, 2900, 3600, 4200].map((e, i, all) => canyon(e, { depth: [170, i === all.length - 1 ? 232 : 250] })),
      minDepth: 165,
    },
    {
      id: 'shelf-wreck',
      title: T`Vraket`,
      description: T`Ligg stilla över vraket D/S Kvitholmen, inom 40 m, på 100–118 m djup, i en minut.`,
      gates: [gate(SHELF_TERRAIN.wrecks[0]!.at[0], SHELF_TERRAIN.wrecks[0]!.at[1], 40, { depth: [100, 118], hold: 60 })],
    },
    ...common('shelf', [-1200, 300], 60, [-1700, 600]),
  ],
};

export const areaCourses = (area: AreaId): readonly Course[] => COURSES[area];

/** Every course by its id. */
export function courseById(id: string): Course | null {
  for (const list of Object.values(COURSES)) for (const c of list) if (c.id === id) return c;
  return null;
}

/** The buoys that mark an area's courses [north, east]: a pair across the track at the gates of a marked course, else one at the first gate and one at the last. */
export function courseBuoys(area: AreaId): { position: [number, number]; color: 'red' | 'green' | 'yellow' }[] {
  const all: { position: [number, number]; color: 'red' | 'green' | 'yellow' }[] = [];
  const out = all;
  for (const c of COURSES[area]) {
    c.gates.forEach((g, i) => {
      if (!c.marked) {
        // The depot ship lies on its own gate.
        if ((i === 0 || i === c.gates.length - 1) && !c.id.endsWith('-keel')) out.push({ position: [g.at[0], g.at[1]], color: 'yellow' });
        return;
      }
      const a = c.gates[Math.max(0, i - 1)]!.at;
      const b = c.gates[Math.min(c.gates.length - 1, i + 1)]!.at;
      const along = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const r = g.radius * COURSE.buoyAt;
      // Red to port and green to starboard, going the course's way.
      out.push({ position: [g.at[0] + Math.sin(along) * r, g.at[1] - Math.cos(along) * r], color: 'red' });
      out.push({ position: [g.at[0] - Math.sin(along) * r, g.at[1] + Math.cos(along) * r], color: 'green' });
    });
  }
  // In a narrow sound a buoy's place may be a rock, or the area's own buoy: those are left out.
  const height = heightFunction(AREAS[area].terrain);
  const own = AREA_INFO[area].buoys ?? [];
  return all.filter((b) => -height(b.position[0], b.position[1]) > 4 && own.every((o) => Math.hypot(o.position[0] - b.position[0], o.position[1] - b.position[1]) > 20));
}

/** A boat as the courses see it. */
export interface BoatAt {
  north: number;
  east: number;
  depth: number;
  /** Speed through the water [m/s], astern negative. */
  u: number;
}

export interface CourseRun {
  course: Course;
  /** The gate the boat is making for (0 while it lies on a one-gate station). */
  gate: number;
  /** When the run began [s, world time], and when the gate before this one was taken. */
  t0: number;
  gateAt: number;
  /** How long the boat has lain in a station [s]. */
  held: number;
}

export type CourseEvent =
  | { kind: 'started'; course: Course }
  | { kind: 'gate'; course: Course; gate: number }
  | { kind: 'finished'; course: Course; time: number }
  | { kind: 'ended'; course: Course; reason: string };

export const COURSE_ENDED = {
  surfaced: T`ubåten kom för grunt`,
  deep: T`ubåten gick för djupt`,
  time: T`tiden gick ut`,
} as const;

const inGate = (b: BoatAt, g: Gate): boolean =>
  Math.hypot(b.north - g.at[0], b.east - g.at[1]) <= g.radius && (!g.depth || (b.depth >= g.depth[0] && b.depth <= g.depth[1])) && (!g.astern || b.u < -COURSE.asternSpeed);

/** Follows one boat through an area's courses. Call `update` at even intervals (`dt` seconds apart). */
export class CourseWatch {
  run: CourseRun | null = null;
  /** The courses whose first gate the boat was in at the last update: a run starts on coming in, not on lying there. */
  private inside = new Set<string>();

  constructor(private readonly courses: readonly Course[]) {}

  /** `others`: the other players' boats, for the meetings. */
  update(b: BoatAt, t: number, dt: number, others: readonly BoatAt[] = []): CourseEvent[] {
    const events: CourseEvent[] = [];
    // Coming into a first gate starts that course, also in the middle of another.
    for (const c of this.courses) {
      const now = inGate(b, c.gates[0]!);
      const was = this.inside.has(c.id);
      if (now) this.inside.add(c.id);
      else this.inside.delete(c.id);
      if (!now || was || this.run?.course === c) continue;
      const first = c.gates[0]!;
      const station = first.hold !== undefined || first.meet === true;
      this.run = { course: c, gate: station ? 0 : 1, t0: t, gateAt: t, held: 0 };
      events.push({ kind: 'started', course: c });
      // A course of one plain gate is passed by coming through it.
      if (!station && c.gates.length === 1) {
        this.run = null;
        events.push({ kind: 'finished', course: c, time: 0 });
      }
    }
    const run = this.run;
    if (!run) return events;
    const c = run.course;
    const end = (reason: string) => {
      this.run = null;
      events.push({ kind: 'ended', course: c, reason });
    };
    if (c.minDepth !== undefined && b.depth < c.minDepth) return end(COURSE_ENDED.surfaced), events;
    if (c.maxDepth !== undefined && b.depth > c.maxDepth) return end(COURSE_ENDED.deep), events;
    if (t - run.gateAt > COURSE.timeout) return end(COURSE_ENDED.time), events;
    const g = c.gates[run.gate]!;
    let taken = false;
    if (inGate(b, g)) {
      if (g.meet) taken = Math.abs(b.u) < COURSE.meetSpeed && others.some((o) => Math.hypot(o.north - g.at[0], o.east - g.at[1]) <= g.radius && Math.abs(o.u) < COURSE.meetSpeed);
      else if (g.hold !== undefined) {
        run.held = Math.abs(b.u) < COURSE.stillSpeed ? run.held + dt : 0;
        taken = run.held >= g.hold;
      } else taken = true;
    } else {
      run.held = 0;
      // A boat that leaves a one-gate station without doing it has left the course.
      if (c.gates.length === 1 && Math.hypot(b.north - g.at[0], b.east - g.at[1]) > g.radius) this.run = null;
    }
    if (!taken) return events;
    if (run.gate === c.gates.length - 1) {
      this.run = null;
      events.push({ kind: 'finished', course: c, time: t - run.t0 });
    } else {
      run.gate++;
      run.gateAt = t;
      run.held = 0;
      events.push({ kind: 'gate', course: c, gate: run.gate });
    }
    return events;
  }
}

/** "6:42". */
export function courseTime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
