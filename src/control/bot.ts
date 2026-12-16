/**
 * A bot: another submarine in the shared world with no one at the helm. Its
 * crew handles everything, as for a player who never takes over; the bot
 * only gives the crew a new leg now and then (a course into deep water, a
 * depth and a speed), and stays near the players so that they meet it.
 * Deterministic: the choices come from a small generator seeded by the bot's
 * number, and the ground from the area's height function.
 */
import { areaGround, type Simulation } from '../sim/simulation';
import type { AreaId } from '../sim/config/areas';
import type { Controller } from './controller';

export const BOT = {
  /** A leg lasts this long [s], drawn between the two. */
  legMin: 180,
  legMax: 480,
  /** Farther than this from the nearest player, the bot heads back towards them [m]. */
  stayWithin: 2500,
  /** The water ahead is looked at these distances along a course [m]. */
  look: [200, 400, 700, 1000, 1400],
  /** Least water along a course for it to be free [m]. */
  clearDepth: 40,
  /** Least water under the keel on the depth chosen [m]. */
  keelClear: 25,
  /** The depths a leg may have [m]: the surface, periscope depth and deeper. */
  depths: [0, 13, 13, 30, 50, 80, 120],
  /** The speeds a leg may have [knots]. */
  speeds: [4, 6, 6, 8, 10],
  /** How often the water ahead is looked at between legs [s]. */
  check: 30,
};

export class Bot {
  private state: number;
  private nextLeg: number;
  private nextCheck: number;
  private heading = 0;
  private readonly ground: (n: number, e: number) => number;

  constructor(
    readonly sim: Simulation,
    readonly ctrl: Controller,
    area: AreaId,
    index: number,
  ) {
    this.state = (0x9e3779b9 ^ Math.imul(index + 1, 0x85ebca6b)) >>> 0;
    this.ground = areaGround(area);
    // The first leg a little after the start, the bots not all at once.
    this.nextLeg = sim.t + 20 + 15 * index;
    this.nextCheck = this.nextLeg;
  }

  /** A number in [0, 1) (mulberry32). */
  private rand(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let x = this.state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  }

  private pick<T>(xs: readonly T[]): T {
    return xs[Math.min(xs.length - 1, Math.floor(this.rand() * xs.length))]!;
  }

  /** The least water along a course from here [m]. */
  private waterAlong(heading: number): number {
    const [n, e] = [this.sim.y[0]!, this.sim.y[1]!];
    let least = Infinity;
    for (const d of BOT.look) least = Math.min(least, this.ground(n + d * Math.cos(heading), e + d * Math.sin(heading)));
    return least;
  }

  /**
   * Once per step after the world: a new leg when the last has run out, the water ahead turns shallow, or the
   * players are far off. `near` is the nearest player's boat [north, east], or null.
   */
  update(near: [number, number] | null): void {
    const t = this.sim.t;
    if (t < this.nextCheck) return;
    this.nextCheck = t + BOT.check;
    const [n, e] = [this.sim.y[0]!, this.sim.y[1]!];
    const far = near !== null && Math.hypot(near[0] - n, near[1] - e) > BOT.stayWithin;
    if (t < this.nextLeg && !far && this.waterAlong(this.heading) >= BOT.clearDepth) return;
    this.leg(near);
  }

  /** A new leg: a free course (towards the players when they are far off), a depth the water allows, a speed. */
  private leg(near: [number, number] | null): void {
    const t = this.sim.t;
    this.nextLeg = t + BOT.legMin + this.rand() * (BOT.legMax - BOT.legMin);
    const [n, e] = [this.sim.y[0]!, this.sim.y[1]!];
    const start = this.rand() * 2 * Math.PI;
    const free: { heading: number; water: number }[] = [];
    for (let i = 0; i < 12; i++) {
      const heading = (start + (i * Math.PI) / 6) % (2 * Math.PI);
      const water = this.waterAlong(heading);
      if (water >= BOT.clearDepth) free.push({ heading, water });
    }
    let choice: { heading: number; water: number };
    if (free.length === 0) {
      choice = { heading: (this.heading + Math.PI) % (2 * Math.PI), water: 0 };
    } else if (near && Math.hypot(near[0] - n, near[1] - e) > BOT.stayWithin) {
      const toward = Math.atan2(near[1] - e, near[0] - n);
      const off = (h: number) => Math.abs(Math.atan2(Math.sin(h - toward), Math.cos(h - toward)));
      choice = free.reduce((a, b) => (off(b.heading) < off(a.heading) ? b : a));
    } else {
      choice = this.pick(free);
    }
    this.heading = choice.heading;
    const here = this.ground(n, e);
    const room = Math.min(here, choice.water) - BOT.keelClear;
    const wanted = this.pick(BOT.depths);
    const depth = wanted <= room ? wanted : room >= 13 ? 13 : 0;
    const degrees = Math.round((choice.heading * 180) / Math.PI + 360) % 360;
    this.ctrl.submit({ kind: 'setHeading', heading: degrees }, 'assist');
    this.ctrl.submit({ kind: 'setDepth', depth }, 'assist');
    this.ctrl.submit({ kind: 'setSpeed', knots: this.pick(BOT.speeds) }, 'assist');
  }
}
