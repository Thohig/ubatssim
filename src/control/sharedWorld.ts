/**
 * The shared world: up to four players, each with a submarine and a crew, in
 * one sea with the same ships, animals, light and clock. No DOM; the server
 * runs it, and the tests. Deterministic: the players are stepped in the
 * order they came, every boat's `beforeStep`, then the world, then every
 * boat's `afterStep`, then the clock. Anything random (the names) is drawn
 * outside and handed in.
 *
 * A new boat starts on the surface near one already there, abeam of it on
 * the same heading, in deep enough water and clear of the ships; the first
 * one at the area's first start.
 *
 * The players vote on the environment (area, light, sea state): a proposal
 * stands for `VOTE.time` s, and when more than half say yes the world is
 * built again for everyone `VOTE.delay` s later, the boats in new starts near
 * each other, each with its crew and its settings.
 *
 * Bots (`SharedOptions.bots`, at most three) are other submarines with no
 * one at the helm (`bot.ts`). They are in the world only while someone
 * plays, give their place to a player who comes into a full world, come back
 * when there is room, and do not vote.
 */
import { COURSE, CourseWatch, areaCourses, courseTime, type BoatAt, type CourseEvent } from './courses';
import { T } from '../i18n/mark';
import type { AreaId } from '../sim/config/areas';
import type { SeaStateId } from '../sim/config/seaStates';
import { Simulation, areaAcousticGround, areaGround, type InitialConditions } from '../sim/simulation';
import { World } from '../sim/world';
import { AREA_INFO, CONDITIONS, SEA_CHOICES, type ConditionsId } from './areas';
import { Bot } from './bot';
import { Controller } from './controller';
import { BOAT_LOST, HULL_COLLAPSED } from './plantWatch';
import { Patrol, patrolShips } from './patrol';

export const SHARED = {
  /** At most this many players in the world. */
  maxPlayers: 4,
  /** A new boat's distance from the one it starts near [m], tried in this order. */
  startRanges: [400, 300, 500, 600],
  /** Least water at a start, under the boat and 40 m fore and aft of it [m]. */
  startDepth: 25,
  /** Least distance from a ship at a start [m]. */
  shipClear: 400,
  /** Least distance from another boat at a start [m]. */
  subClear: 200,
  /** At most this many bots. */
  maxBots: 3,
  /** A lost bot goes down this long before it is taken away [s]. */
  botLostStays: 30,
};

export interface SharedOptions {
  /** Players at most (`SHARED.maxPlayers`; more only for the end-to-end tests). */
  maxPlayers?: number;
  /** Bots while someone plays and there is room, 0 to `SHARED.maxBots`. */
  bots?: number;
  /** A bot's name that no one has: the server draws it; without one the bots are named from a fixed list. */
  botName?: (taken: ReadonlySet<string>) => string;
}

/** The bots' names when nobody draws them. */
const BOT_NAMES = ['U Gäddan', 'U Gösen', 'U Abborren', 'U Laxen', 'U Torsken'];

export const VOTE = {
  /** A proposal stands this long [s]. */
  time: 60,
  /** The change comes this long after the vote decided it [s], so that nobody is cut off mid-manoeuvre. */
  delay: 10,
  /** A player may propose again only this long after the last proposal [s]. */
  cooldown: 300,
};

/** The sea everyone shares: the area, the sea state and the light the clock starts from. */
export interface Environment {
  area: AreaId;
  sea: SeaStateId;
  conditions: ConditionsId;
}

export interface Player {
  /** Who the player is to the server (not shown). */
  readonly id: string;
  /** The boat's name, drawn by the server ("U Sälen"). */
  readonly name: string;
  /** The boat and its crew: new ones when the environment changes (`SharedWorld.generation`). */
  sim: Simulation;
  ctrl: Controller;
  /** When the player last proposed a change [s, world time], or −∞. */
  proposedAt: number;
  /** A bot's driver; null for a player. */
  bot: Bot | null;
  /** The player's way through the area's courses; null for a bot. */
  course: CourseWatch | null;
}

/** A proposal to change the environment, and the votes so far. */
export interface Vote {
  /** The player who proposed it. */
  by: string;
  env: Environment;
  /** The players who said yes (the proposer among them) and no. */
  yes: string[];
  no: string[];
  /** When it goes out without a majority [s, world time]. */
  endsAt: number;
  /** When the change comes, once decided [s, world time]; null while undecided. */
  changeAt: number | null;
}

/** "Fjorden, natt, grov sjö". */
export function environmentText(e: Environment): string {
  const light = CONDITIONS.find((c) => c.id === e.conditions)?.title ?? e.conditions;
  const sea = SEA_CHOICES.find((c) => c.id === e.sea)?.title ?? e.sea;
  return T`${AREA_INFO[e.area].title}, ${light.toLowerCase()}, ${sea.toLowerCase()}`;
}

/** Where a new boat starts, and the line that says so. */
export interface StartPoint {
  initial: InitialConditions;
  text: string;
}

export class SharedWorld {
  private _world!: World;
  private _patrol!: Patrol;
  private _env: Environment;
  readonly players: Player[] = [];
  /** The proposal standing, if any. */
  vote: Vote | null = null;
  /** Counts the changes of environment: the boats, the crews and the world are new after each. */
  generation = 0;

  /** Players at most. */
  readonly maxPlayers: number;
  /** Bots while someone plays and there is room. */
  readonly bots: number;
  private readonly botName: (taken: ReadonlySet<string>) => string;
  private botCount = 0;
  /** When each lost bot was lost [s, world time]. */
  private readonly botLost = new Map<Player, number>();

  constructor(env: Environment, options: SharedOptions = {}) {
    this.maxPlayers = options.maxPlayers ?? SHARED.maxPlayers;
    this.bots = Math.max(0, Math.min(SHARED.maxBots, Math.floor(options.bots ?? 0)));
    this.botName = options.botName ?? ((taken) => BOT_NAMES.find((n) => !taken.has(n)) ?? `U Bot ${this.botCount + 1}`);
    this._env = env;
    this.build(env, 0);
  }

  /** The ships, the animals and the boats. */
  get world(): World {
    return this._world;
  }

  /** The clock, the light, the new traffic and the depot ship. */
  get patrol(): Patrol {
    return this._patrol;
  }

  /** The environment everyone is in. */
  get env(): Environment {
    return this._env;
  }

  /** A new world for an environment, at a time [s]: the area's traffic and life and the depot ship. */
  private build(env: Environment, t: number): void {
    const { area } = env;
    const world = new World({ acousticGround: areaAcousticGround(area), t });
    world.night = env.conditions === 'night' || env.conditions === 'dusk';
    const info = AREA_INFO[area];
    world.add(info.traffic);
    world.add(patrolShips(area));
    world.addLife(info.life ?? []);
    this._world = world;
    this._patrol = new Patrol(world, (text) => this.logAll(text), area, env.conditions);
  }

  /** The players, without the bots. */
  get humans(): Player[] {
    return this.players.filter((p) => !p.bot);
  }

  /** No room for another player: the bots give theirs. */
  get full(): boolean {
    return this.humans.length >= this.maxPlayers;
  }

  /** The world's time [s]. */
  get t(): number {
    return this.world.t;
  }

  /** The light now: it changes with the clock. */
  get conditions(): ConditionsId {
    return this.patrol.conditions;
  }

  player(id: string): Player | undefined {
    return this.players.find((p) => p.id === id);
  }

  /**
   * A player comes into the world with a new boat near another, the crew handling everything. Null when the world is
   * full or the id is already in it.
   */
  join(id: string, name: string): Player | null {
    if (this.full || this.player(id)) return null;
    // A bot gives its place, the newest first.
    if (this.players.length >= this.maxPlayers) {
      const bot = [...this.players].reverse().find((p) => p.bot);
      if (bot) this.remove(bot);
    }
    const { sim, ctrl } = this.boat(name, false);
    const p: Player = { id, name, sim, ctrl, proposedAt: this.proposed.get(id) ?? -Infinity, bot: null, course: new CourseWatch(areaCourses(this.env.area)) };
    for (const other of this.players) other.ctrl.addLog(T`${name} (spelare) har kommit in i området.`, 'info');
    this.players.push(p);
    this.fillBots();
    return p;
  }

  /** As many bots as are wanted and have room while someone plays; none when nobody does. */
  private fillBots(): void {
    const humans = this.humans.length;
    const want = humans === 0 ? 0 : Math.min(this.bots, this.maxPlayers - humans);
    let have = this.players.length - humans;
    while (have > want) {
      const bot = [...this.players].reverse().find((p) => p.bot)!;
      this.remove(bot);
      have--;
    }
    while (have < want) {
      const taken = new Set(this.players.map((p) => p.name));
      const name = this.botName(taken);
      const index = this.botCount++;
      const { sim, ctrl } = this.boat(name, false);
      const p: Player = { id: `bot:${index}`, name, sim, ctrl, proposedAt: -Infinity, bot: new Bot(sim, ctrl, this.env.area, index, have), course: null };
      for (const other of this.players) other.ctrl.addLog(T`${name} (bot) har kommit in i området.`, 'info');
      this.players.push(p);
      this.watchBot(p);
      have++;
    }
  }

  /** A bot whose boat is lost goes down for a while and is then taken away (`watchBots`). */
  private watchBot(p: Player): void {
    p.ctrl.onLog((e) => {
      if ((e.text === HULL_COLLAPSED || e.text === BOAT_LOST) && !this.botLost.has(p)) this.botLost.set(p, this.t);
    });
  }

  /** Lost bots taken away after `SHARED.botLostStays`, and the bots filled up again. */
  private watchBots(): void {
    if (this.botLost.size === 0) return;
    for (const [p, at] of this.botLost) {
      if (this.t - at < SHARED.botLostStays) continue;
      this.botLost.delete(p);
      if (this.players.includes(p)) this.remove(p);
      this.fillBots();
    }
  }

  /** A boat out of the world, the others told. */
  private remove(p: Player): void {
    const i = this.players.indexOf(p);
    if (i < 0) return;
    this.players.splice(i, 1);
    this.botLost.delete(p);
    this.world.removeSub(p.sim);
    for (const other of this.players) other.ctrl.addLog(T`${p.name} (${p.bot ? T`bot` : T`spelare`}) har lämnat området.`, 'info');
  }

  /** A new boat at the next start point, in the world, the crew handling everything (and expert mode as given). */
  private boat(name: string, expert: boolean): { sim: Simulation; ctrl: Controller } {
    const start = this.startPoint();
    const sim = new Simulation({ ...start.initial, area: this.env.area, sea: this.env.sea });
    // At the world's time before the crew is made, so that its timers count from now.
    sim.t = this.world.t;
    this.world.addSub(sim, name);
    const ctrl = new Controller(sim, this.world);
    ctrl.options.expert = expert;
    ctrl.crewTakesAll();
    ctrl.addLog(start.text, 'info');
    return { sim, ctrl };
  }

  /** A player leaves, and the boat with it; the vote counts without them. */
  leave(id: string): void {
    const p = this.players.find((q) => q.id === id && !q.bot);
    if (!p) return;
    this.remove(p);
    this.fillBots();
    const v = this.vote;
    if (!v) return;
    if (this.players.length === 0) {
      this.vote = null;
      return;
    }
    v.yes = v.yes.filter((x) => x !== id);
    v.no = v.no.filter((x) => x !== id);
    this.count();
  }

  /**
   * A player proposes a change of environment. Returns why not, or null: a proposal already stands, the
   * environment is the same, or the player proposed less than `VOTE.cooldown` s ago.
   */
  propose(id: string, env: Environment): string | null {
    const p = this.player(id);
    if (!p || p.bot) return T`Du är inte med i världen.`;
    if (this.vote) return T`Det finns redan ett förslag att rösta om.`;
    const e = this.env;
    if (env.area === e.area && env.sea === e.sea && env.conditions === this.conditions) return T`Det är redan så.`;
    if (this.t - p.proposedAt < VOTE.cooldown) return T`Du kan föreslå igen om ${Math.ceil((VOTE.cooldown - (this.t - p.proposedAt)) / 60)} min.`;
    p.proposedAt = this.t;
    // Kept by id too: leaving and joining again gave a new player, and with it a new proposal at once.
    for (const [who, at] of this.proposed) if (this.t - at >= VOTE.cooldown) this.proposed.delete(who);
    this.proposed.set(id, this.t);
    this.vote = { by: id, env, yes: [id], no: [], endsAt: this.t + VOTE.time, changeAt: null };
    this.logAll(T`${p.name} föreslår ${environmentText(env)}. Rösta i menyn inom ${VOTE.time} s.`);
    this.count();
    return null;
  }

  /** A player's yes or no to the proposal standing (a new answer replaces the old). */
  answer(id: string, yes: boolean): void {
    const v = this.vote;
    if (!v || v.changeAt !== null || !this.player(id) || this.player(id)!.bot) return;
    v.yes = v.yes.filter((x) => x !== id);
    v.no = v.no.filter((x) => x !== id);
    (yes ? v.yes : v.no).push(id);
    this.count();
  }

  /** Decides the vote when more than half say yes, or when a majority can no longer be had. */
  private count(): void {
    const v = this.vote;
    if (!v || v.changeAt !== null) return;
    const n = this.humans.length;
    if (v.yes.length * 2 > n) {
      v.changeAt = this.t + VOTE.delay;
      this.logAll(T`Förslaget gick igenom. Om ${VOTE.delay} s: ${environmentText(v.env)}.`);
    } else if ((n - v.no.length) * 2 <= n) {
      this.vote = null;
      this.logAll(T`Förslaget röstades ned.`);
    }
  }

  /** The vote's time: a proposal goes out, or a decided change comes. */
  private watchVote(): void {
    const v = this.vote;
    if (!v) return;
    if (v.changeAt === null && this.t >= v.endsAt) {
      this.vote = null;
      this.logAll(T`Förslaget fick ingen majoritet.`);
    } else if (v.changeAt !== null && this.t >= v.changeAt) {
      this.vote = null;
      this.change(v.env);
    }
  }

  /**
   * Builds the world again for everyone: the new area, sea and light, the boats in new starts near each other in
   * the order the players came, each with a fresh crew and the player's expert mode.
   */
  private change(env: Environment): void {
    const t = this.t;
    this._env = env;
    this.build(env, t);
    this.generation++;
    const players = this.players.splice(0);
    this.botLost.clear();
    let slot = 0;
    for (const p of players) {
      const { sim, ctrl } = this.boat(p.name, p.ctrl.options.expert);
      ctrl.addLog(T`Ny miljö: ${environmentText(env)}.`, 'info');
      p.sim = sim;
      p.ctrl = ctrl;
      if (p.course) p.course = new CourseWatch(areaCourses(env.area));
      if (p.bot) {
        p.bot = new Bot(sim, ctrl, env.area, this.botCount++, slot++);
        this.watchBot(p);
      }
      this.players.push(p);
    }
  }

  /** One time step of the whole world. Nothing moves while nobody plays. */
  step(): void {
    if (this.players.length === 0) return;
    for (const p of this.players) p.ctrl.beforeStep();
    this.world.step();
    for (const p of this.players) p.ctrl.afterStep();
    for (const p of this.players) if (p.bot) p.bot.update(this.nearestHuman(p));
    this.patrol.update();
    this.watchCourses();
    this.watchVote();
    this.watchBots();
  }

  /** The best time on each course since the server started, and who made it. */
  readonly best = new Map<string, { name: string; time: number }>();
  /** When each visitor last proposed [s], while the cooldown lasts. */
  private readonly proposed = new Map<string, number>();

  /** Who finished which course last, and when: two boats close in time went in column. */
  private readonly finished = new Map<string, { name: string; t: number }>();
  private courseTick = 0;
  /** Counts the changes of `best`, for those who send it on. */
  bestVersion = 0;

  /** Ten times a second: each player's boat against the area's courses (control/courses.ts), and the log lines. */
  private watchCourses(): void {
    if (++this.courseTick % 10 !== 0) return;
    const at = (p: Player): BoatAt => {
      const k = p.sim.kinematics();
      return { north: p.sim.y[0]!, east: p.sim.y[1]!, depth: k.depth, u: k.u };
    };
    const humans = this.humans;
    const boats = humans.map(at);
    humans.forEach((p, i) => {
      if (!p.course) return;
      const others = boats.filter((_, k) => k !== i);
      for (const e of p.course.update(boats[i]!, this.t, 0.1, others)) this.courseEvent(p, e);
    });
  }

  private courseEvent(p: Player, e: CourseEvent): void {
    const c = e.course;
    const title = c.title;
    if (e.kind === 'started') {
      // A course of one plain gate is over as it starts: only its result is said.
      if (c.gates.length > 1 || c.gates[0]!.hold !== undefined || c.gates[0]!.meet) p.ctrl.addLog(T`Banan ${title}: start. ${c.description}`, 'info');
    } else if (e.kind === 'gate') p.ctrl.addLog(T`Banan ${title}: grind ${e.gate} av ${c.gates.length} klar.`, 'info');
    else if (e.kind === 'ended') p.ctrl.addLog(T`Banan ${title} avbruten: ${e.reason}.`, 'error');
    else {
      const timed = c.gates.length > 1;
      const time = courseTime(e.time);
      const best = this.best.get(c.id);
      const record = timed && (!best || e.time < best.time);
      if (record) {
        this.best.set(c.id, { name: p.name, time: e.time });
        this.bestVersion++;
      }
      p.ctrl.addLog(timed ? (record ? T`Banan ${title} klar på ${time}: bästa tiden hittills.` : T`Banan ${title} klar på ${time}.`) : T`Banan ${title} klar.`, 'info');
      const last = this.finished.get(c.id);
      const column = last !== undefined && last.name !== p.name && this.t - last.t <= COURSE.column && this.t - last.t >= COURSE.columnGap && timed;
      for (const other of this.players) {
        if (other === p || other.bot) continue;
        if (c.gates[0]!.meet) continue; // both boats get their own line
        other.ctrl.addLog(column ? T`${p.name} klarade banan ${title} på ${time}, i kolonn efter ${last.name}.` : timed ? T`${p.name} klarade banan ${title} på ${time}.` : T`${p.name} klarade banan ${title}.`, 'info');
      }
      if (column) p.ctrl.addLog(T`Ni gick i kolonn: ${last.name} först.`, 'info');
      this.finished.set(c.id, { name: p.name, t: this.t });
    }
  }

  /** Where the player nearest a boat is [north, east], or null. */
  private nearestHuman(from: Player): [number, number] | null {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (const p of this.players) {
      if (p.bot) continue;
      const d = Math.hypot(p.sim.y[0]! - from.sim.y[0]!, p.sim.y[1]! - from.sim.y[1]!);
      if (d < bestD) {
        bestD = d;
        best = [p.sim.y[0]!, p.sim.y[1]!];
      }
    }
    return best;
  }

  /** Where the next boat starts: near the newest boat that has room around it, else at the area's first start. */
  startPoint(): StartPoint {
    for (let i = this.players.length - 1; i >= 0; i--) {
      const near = this.startNear(this.players[i]!);
      if (near) return near;
    }
    const first = AREA_INFO[this.env.area].starts[0]!;
    return { initial: first.initial, text: first.text };
  }

  /** A start abeam of a player's boat on the same heading, to starboard or port, or ahead or astern; null if none is free. */
  private startNear(p: Player): StartPoint | null {
    const ground = areaGround(this.env.area);
    const k = p.sim.kinematics();
    const [n0, e0] = [p.sim.y[0]!, p.sim.y[1]!];
    const sides: [number, string][] = [
      [Math.PI / 2, T`styrbord om`],
      [-Math.PI / 2, T`babord om`],
      [Math.PI, T`akter om`],
      [0, T`för om`],
    ];
    for (const r of SHARED.startRanges) {
      for (const [side, where] of sides) {
        const b = k.heading + side;
        const n = n0 + r * Math.cos(b);
        const e = e0 + r * Math.sin(b);
        if (!this.startFree(n, e, k.heading, ground)) continue;
        return {
          initial: { north: n, east: e, heading: k.heading },
          text: T`Ubåten ligger i ytläge, ${r} m ${where} ${p.name}.`,
        };
      }
    }
    return null;
  }

  /** Deep enough water under and fore and aft of a boat there, and clear of the ships and the other boats. */
  private startFree(n: number, e: number, heading: number, ground: (n: number, e: number) => number): boolean {
    for (const x of [-40, 0, 40]) {
      if (ground(n + x * Math.cos(heading), e + x * Math.sin(heading)) < SHARED.startDepth) return false;
    }
    for (const v of this.world.vessels) {
      if (v.state.sunk < 1 && Math.hypot(v.state.north - n, v.state.east - e) < SHARED.shipClear) return false;
    }
    for (const q of this.players) {
      if (Math.hypot(q.sim.y[0]! - n, q.sim.y[1]! - e) < SHARED.subClear) return false;
    }
    return true;
  }

  private logAll(text: string): void {
    for (const p of this.players) if (!p.bot) p.ctrl.addLog(text, 'info');
  }
}
