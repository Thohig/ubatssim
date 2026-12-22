/**
 * What the instruments say about the next minutes: the depth ahead and the time left of a depth change (the
 * depth scale), the boat's place in one, two and three minutes and the distance a stop takes (the chart).
 * Pure and simple on purpose: a help for the eye, computed from what the page already has, never used by the crew.
 */
const DEG = 180 / Math.PI;
const KNOT = 1852 / 3600;

export const FORECAST = {
  /** The depth scale's arrow shows the depth this long ahead [s]. */
  depthAhead: 45,
  /** Slower than this the depth is steady: no arrow and no time [m/s]. */
  minRate: 0.03,
  /** The rate is judged over this long [s]… */
  window: 12,
  /** …and is steady when it stays within this share of its mean. */
  steady: 0.3,
  /** The marks on the chart [s]. */
  marks: [60, 120, 180],
  /** The turning rate the crew's helmsman manages [°/s]: per knot, and at most (the manoeuvring trials). */
  turnPerKnot: 0.21,
  maxTurn: 1.55,
  /** How fast the speed goes towards the ordered one: time constant [s]. */
  speedTime: 45,
  /** The most it makes on the surface, at full power [knots], and where that ends [m]: its own waves hold it back. */
  surfacedTop: 11.4,
  surfacedDepth: 5,
} as const;

/**
 * The distance a full stop takes (Stopp, the engine full astern) by the speed through the water [knots, m]: the
 * stopping trials (`tests/long/manoeuvres.long.test.ts`, docs/fysikmodell.md). The safety net's own formula is a
 * margin, far longer.
 */
export const STOPPING: readonly (readonly [number, number])[] = [
  [0, 0],
  [4, 55],
  [8, 147],
  [12, 256],
  [19, 461],
];

/** The distance to a stop [m] from a speed ahead [knots]; 0 astern. */
export function stoppingDistance(knots: number): number {
  if (knots <= 0) return 0;
  for (let i = 1; i < STOPPING.length; i++) {
    const [v0, d0] = STOPPING[i - 1]!;
    const [v1, d1] = STOPPING[i]!;
    if (knots <= v1 || i === STOPPING.length - 1) return d0 + ((knots - v0) / (v1 - v0)) * (d1 - d0);
  }
  return 0;
}

/** Follows the depth rate and says when a change is steady enough to give a time for. */
export class DepthForecast {
  private samples: { t: number; rate: number }[] = [];

  /** The boat's rate of depth change at time `t` [s, m/s]; call with every reading. */
  add(t: number, rate: number): void {
    const last = this.samples[this.samples.length - 1];
    if (last && t < last.t) this.samples = []; // another boat
    if (last && t === last.t) return;
    this.samples.push({ t, rate });
    while (this.samples.length > 1 && t - this.samples[0]!.t > FORECAST.window) this.samples.shift();
  }

  /** The mean rate over the window [m/s]. */
  get rate(): number {
    return this.samples.length === 0 ? 0 : this.samples.reduce((s, x) => s + x.rate, 0) / this.samples.length;
  }

  /** True when the rate has been about the same for the whole window. */
  get steady(): boolean {
    const n = this.samples.length;
    if (n < 3 || this.samples[n - 1]!.t - this.samples[0]!.t < 0.8 * FORECAST.window) return false;
    const mean = this.rate;
    return Math.abs(mean) >= FORECAST.minRate && this.samples.every((x) => Math.abs(x.rate - mean) <= FORECAST.steady * Math.abs(mean));
  }

  /** The depth `FORECAST.depthAhead` s from now [m], not past the target on the way there; null when it hardly changes. */
  ahead(depth: number, target: number | null): number | null {
    const rate = this.rate;
    if (Math.abs(rate) < FORECAST.minRate) return null;
    const d = depth + rate * FORECAST.depthAhead;
    if (target !== null && (target - depth) * rate > 0 && Math.abs(d - depth) > Math.abs(target - depth)) return target;
    return Math.max(0, d);
  }

  /** The time left to the target [s], or null: unsteady, going the wrong way or there. */
  timeLeft(depth: number, target: number | null): number | null {
    if (target === null || !this.steady || Math.abs(target - depth) < 2) return null;
    const left = (target - depth) / this.rate;
    return left > 0 ? left : null;
  }
}

export interface TrackPoint {
  /** Seconds from now. */
  t: number;
  /** [north, east] [m]. */
  at: [number, number];
}

/**
 * Where the boat goes the next three minutes: it turns the short way to the ordered course at the rate the
 * helmsman manages at that speed, goes towards the ordered speed, and the current carries it along. Every 5 s.
 */
export function forecastTrack(o: {
  at: [number, number];
  /** [rad]. */
  heading: number;
  /** The ordered course [°], or null: it goes on as it turns now (`turnRate` [rad/s]). */
  course: number | null;
  turnRate: number;
  /** Through the water, now and ordered (null: the present) [m/s]. */
  speed: number;
  goalSpeed: number | null;
  /** [north, east] [m/s]. */
  current: readonly [number, number];
  /** Now [m]: on the surface the ordered speed may be out of reach. */
  depth?: number;
}): TrackPoint[] {
  const out: TrackPoint[] = [];
  let [n, e] = o.at;
  let hd = o.heading * DEG;
  let u = o.speed;
  const top = (o.depth ?? Infinity) < FORECAST.surfacedDepth ? FORECAST.surfacedTop * KNOT : Infinity;
  const goal = o.goalSpeed === null ? null : Math.min(o.goalSpeed, top);
  const end = FORECAST.marks[FORECAST.marks.length - 1]!;
  for (let t = 1; t <= end; t++) {
    if (goal !== null) u += (goal - u) / FORECAST.speedTime;
    if (o.course === null) hd += o.turnRate * DEG;
    else {
      const off = ((o.course - hd + 540) % 360) - 180;
      const most = Math.min(FORECAST.maxTurn, FORECAST.turnPerKnot * Math.abs(u / KNOT));
      hd += Math.max(-most, Math.min(most, off < -180 ? off + 360 : off));
    }
    n += u * Math.cos(hd / DEG) + o.current[0];
    e += u * Math.sin(hd / DEG) + o.current[1];
    if (t % 5 === 0) out.push({ t, at: [n, e] });
  }
  return out;
}
