/**
 * The page's copy of the shared world, built from the server's snapshots (docs/multiplayer.md, "Mellan bilderna").
 * Nothing here is stepped: a `MirrorSim` is a `Simulation` given the state vector, commands and telemetry the server
 * sends, and the `World` has the ships and animals with their states from the snapshots. So the interface, the sound
 * and the graphics read them as they read the demo's own (`BoatView`, `SessionView`), geometry and all.
 *
 * Drawing runs `DELAY` behind the newest snapshot and interpolates between the two around it: positions linearly,
 * orientations by slerp. The instruments show the newest. No DOM: the tests drive it with snapshots.
 */
import { AREA_INFO, type ConditionsId } from '../control/areas';
import type { BoatView, SessionView } from '../control/boatView';
import type { Plan } from '../control/conn';
import type { LogEntry, LogKind } from '../control/controller';
import type { CrewDuties, CrewSystem } from '../control/crew';
import type { Order, OrderSource } from '../control/orders';
import type { PingEcho, SonarContact, SonarSample } from '../control/sonar';
import { HISTORY } from '../control/sonar';
import type { RadarEcho } from '../control/radar';
import type { Environment } from '../control/sharedWorld';
import { IDX_SHAFT, Simulation, type Telemetry } from '../sim/simulation';
import { World } from '../sim/world';
import { quatToMat3 } from '../sim/math/quat';
import type { Mat3 } from '../sim/math/mat';
import { courseById } from '../control/courses';
import type { OtherBoat, OwnBoat, Snapshot, WorldInfo } from './protocol';

/** How far behind the newest snapshot the page draws [s]: one snapshot and a margin for the network's unevenness. */
export const DELAY = 0.15;
/** How many snapshots are kept for the interpolation. */
const KEEP = 8;

/** A `Simulation` that is not stepped: the server's state, and its telemetry as the server computed it. */
export class MirrorSim extends Simulation {
  tel: Telemetry | null = null;

  override telemetry(): Telemetry {
    return this.tel ?? super.telemetry();
  }
}

/** The player's boat as the server says it is: a `BoatView` whose orders go to the server. */
export class RemoteBoat implements BoatView {
  setpoints = { depth: 0, heading: 0, speed: 0 };
  ap = { depth: true, heading: true, speed: true };
  options: BoatView['options'] = { crew: { ballast: true, trim: true, charging: true, safetyNet: true }, locks: {}, expert: false };
  bridgeManned = false;
  surfaceHold = false;
  depthGoal = 0;
  hovering = false;
  readonly log: LogEntry[] = [];
  private own: OwnBoat | null = null;
  private dutyState: CrewDuties = { depth: true, heading: true, speed: true, ballast: true, trim: true, charging: true, safetyNet: true };
  private planState: Plan = { mode: 'surfaced', text: '', details: [] };
  private readonly listeners: ((e: LogEntry) => void)[] = [];
  /** Orders sent and not yet acknowledged, by `seq`. */
  private readonly unacked = new Set<number>();
  private seq = 0;

  readonly assist = { depthLimit: () => this.own?.depthLimit ?? 250 };

  get course(): { id: string; gate: number; t0: number } | null {
    return this.own?.course ?? null;
  }
  readonly ascent = { headingGoal: () => this.own?.headingGoal ?? null };
  readonly conn = { plan: () => this.planState };
  readonly queue = { length: 0 };
  readonly sonar = {
    contacts: [] as SonarContact[],
    echoes: [] as PingEcho[],
    lastPing: -Infinity,
    pings: 0,
    history: [] as SonarSample[],
    ownLevel: 0,
    pingWaitAt: 0,
    pingWait(): number {
      return this.pingWaitAt;
    },
  };
  readonly radar = { transmitting: false, active: false, echoes: [] as RadarEcho[] };

  constructor(
    readonly sim: MirrorSim,
    readonly world: World,
    /** Sends an order to the server. */
    private readonly send: (seq: number, order: Order) => void,
  ) {}

  duty(s: CrewSystem): boolean {
    return this.dutyState[s];
  }

  duties(): CrewDuties {
    return { ...this.dutyState };
  }

  pendingDuties(): CrewDuties {
    return this.duties();
  }

  crewSpeed(): { knots: number; reason: string } | null {
    return this.own?.crewSpeed ?? null;
  }

  submit(order: Order): void {
    const seq = ++this.seq;
    this.unacked.add(seq);
    this.queue.length = this.unacked.size;
    this.send(seq, order);
  }

  addLog(text: string, kind: LogKind, source?: OrderSource, energy?: number): void {
    const e: LogEntry = { t: this.sim.t, text, kind, source };
    if (energy !== undefined) e.energy = energy;
    this.push(e);
  }

  onLog(fn: (e: LogEntry) => void): void {
    this.listeners.push(fn);
  }

  /** Log lines from the server; an acknowledgement settles its order. */
  receiveLog(entries: readonly (LogEntry & { seq?: number })[]): void {
    for (const { seq, ...e } of entries) {
      if (seq !== undefined) this.unacked.delete(seq);
      this.push(e);
    }
    this.queue.length = this.unacked.size;
  }

  /** The newest snapshot of the boat: everything but the drawn position, which `RemoteSession.frame` sets. */
  apply(own: OwnBoat): void {
    this.own = own;
    const sim = this.sim;
    sim.tel = own.telemetry;
    Object.assign(sim.commands, own.commands);
    const t = own.telemetry;
    Object.assign(sim.actuators, { rudder: t.rudder, sternPlanes: t.sternPlanes, periscope: t.periscope, snorkel: t.snorkel, radar: t.radar });
    t.tanks.forEach((k, i) => {
      const st = sim.tanks[i];
      if (st) Object.assign(st, { water: k.water, ventOpen: k.ventOpen, blowOpen: k.blowOpen });
    });
    sim.systems.electrics.dieselRunning = t.dieselRunning;
    sim.systems.flooding.drainTarget = t.drainTarget;
    this.setpoints = own.setpoints;
    this.ap = own.ap;
    this.options = own.options;
    this.dutyState = own.duties;
    this.planState = own.plan;
    this.bridgeManned = own.bridgeManned;
    this.surfaceHold = own.surfaceHold;
    this.depthGoal = own.depthGoal;
    this.hovering = own.hovering;
    const s = this.sonar;
    s.contacts = own.sonar.contacts;
    s.echoes = own.sonar.echoes;
    s.lastPing = own.sonar.lastPing;
    s.pings = own.sonar.pings;
    s.ownLevel = own.sonar.ownLevel;
    s.pingWaitAt = own.sonar.pingWait;
    const sample = own.sonar.sample;
    if (sample && sample.t !== s.history.at(-1)?.t) {
      s.history.push(sample);
      if (s.history.length > HISTORY) s.history.shift();
    }
    this.radar.transmitting = own.radar.transmitting;
    this.radar.active = own.radar.active;
    this.radar.echoes = own.radar.echoes;
  }

  private push(e: LogEntry): void {
    this.log.push(e);
    if (this.log.length > 500) this.log.shift();
    for (const fn of this.listeners) fn(e);
  }
}

/** A snapshot and the page's clock when it came [s]. */
interface Received {
  snap: Snapshot;
  at: number;
}

const lerp = (a: number, b: number, f: number) => a + (b - a) * f;
/** Angles [rad]: the short way round. */
const lerpAngle = (a: number, b: number, f: number) => {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * f;
};

/** Normalised linear interpolation of quaternions [w, x, y, z], the short way (close to slerp between snapshots). */
export function nlerp(a: ArrayLike<number>, b: ArrayLike<number>, f: number): [number, number, number, number] {
  const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]! + a[3]! * b[3]!;
  const s = dot < 0 ? -1 : 1;
  const q = [0, 1, 2, 3].map((i) => lerp(a[i]!, s * b[i]!, f));
  const n = Math.hypot(q[0]!, q[1]!, q[2]!, q[3]!) || 1;
  return [q[0]! / n, q[1]! / n, q[2]! / n, q[3]! / n];
}

/**
 * The game as the page sees it from the server: the player's boat, the ships and animals, and the other boats in
 * sight, drawn `DELAY` behind the newest snapshot.
 */
export class RemoteSession implements SessionView {
  readonly sim: MirrorSim;
  readonly ctrl: RemoteBoat;
  readonly world: World;
  propellerAngle = 0;
  conditions: ConditionsId;
  /** The other boats to draw, interpolated. */
  others: DrawnBoat[] = [];
  /** The player's expert mode, as the server keeps it. */
  readonly demo = false;
  private readonly received: Received[] = [];
  /** The server's time minus the page's clock [s], from the snapshots. */
  private offset: number | null = null;
  private lastFrame: number | null = null;

  constructor(
    readonly info: WorldInfo,
    send: (seq: number, order: Order) => void,
    private readonly sendExpert: (on: boolean) => void,
  ) {
    const env: Environment = info.env;
    this.sim = new MirrorSim({ area: env.area, sea: env.sea });
    this.world = new World({ acousticGround: this.sim.acousticGround });
    this.world.add(info.vessels);
    this.world.addLife(info.creatures);
    this.conditions = env.conditions;
    this.world.night = env.conditions === 'night' || env.conditions === 'dusk';
    this.ctrl = new RemoteBoat(this.sim, this.world, send);
  }

  /** The course the boat is on, from the last snapshot. */
  get course(): { id: string; gate: number; t0: number } | null {
    return this.ctrl.course;
  }

  get waypoint(): [number, number] | null {
    const run = this.course;
    const gate = run ? courseById(run.id)?.gates[run.gate] : undefined;
    return gate ? gate.at : AREA_INFO[this.sim.areaId].patrol.depot.position;
  }

  get env(): Environment {
    return this.info.env;
  }

  /** New ships came or went (`world` with the same generation): the world's ships again, states from the next snapshot. */
  setVessels(info: WorldInfo): void {
    this.world.vessels.length = 0;
    this.world.add(info.vessels);
  }

  /** A snapshot came at the page's time `now` [s]. */
  receive(snap: Snapshot, now: number): void {
    this.received.push({ snap, at: now });
    if (this.received.length > KEEP) this.received.shift();
    // The newest snapshot sets the offset when it says the server is ahead of the estimate (a late one does not).
    const offset = snap.t - now;
    if (this.offset === null || offset > this.offset || offset < this.offset - 1) this.offset = offset;
    else this.offset += (offset - this.offset) * 0.02;
    this.conditions = snap.conditions;
    this.world.night = snap.conditions === 'night' || snap.conditions === 'dusk';
    if (snap.own) this.ctrl.apply(snap.own);
  }

  /** Has the boat's first snapshot come? */
  get ready(): boolean {
    return this.received.some((r) => r.snap.own !== null);
  }

  /** Every frame at the page's time `now` [s]: the drawn state between the two snapshots around `now − DELAY`. */
  frame(now: number): void {
    const r = this.received;
    if (!r.length || this.offset === null) return;
    const t = Math.min(now + this.offset - DELAY, r.at(-1)!.snap.t);
    let i = r.length - 1;
    while (i > 0 && r[i - 1]!.snap.t > t) i--;
    const b = r[i]!.snap;
    const a = i > 0 ? r[i - 1]!.snap : b;
    const f = b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 1;
    const sim = this.sim;
    sim.t = lerp(a.t, b.t, f);
    if (b.own) {
      const ya = (a.own ?? b.own).y;
      const yb = b.own.y;
      const y = Float64Array.from(yb);
      for (let k = 0; k < 3; k++) y[k] = lerp(ya[k]!, yb[k]!, f);
      const q = nlerp(ya.slice(3, 7), yb.slice(3, 7), f);
      for (let k = 0; k < 4; k++) y[3 + k] = q[k]!;
      sim.y = y;
    }
    b.vessels.forEach((vb, k) => {
      const v = this.world.vessels[k];
      if (!v) return;
      const va = a.vessels[k] ?? vb;
      Object.assign(v.state, vb, { north: lerp(va.north, vb.north, f), east: lerp(va.east, vb.east, f), heading: lerpAngle(va.heading, vb.heading, f) });
      // The trawl's mouth as the world has it (the net is drawn there), drawn between the snapshots like the ship.
      if (vb.mouth) v.state.mouth = [lerp((va.mouth ?? vb.mouth)[0], vb.mouth[0], f), lerp((va.mouth ?? vb.mouth)[1], vb.mouth[1], f)];
      // A snapshot without it: not the place this page gave the trawl when the ship was made (`trawlPose` has it astern).
      else delete v.state.mouth;
    });
    b.creatures.forEach((cb, k) => {
      const c = this.world.creatures[k];
      if (!c) return;
      const ca = a.creatures[k] ?? cb;
      Object.assign(c.state, cb, { north: lerp(ca.north, cb.north, f), east: lerp(ca.east, cb.east, f), depth: lerp(ca.depth, cb.depth, f), heading: lerpAngle(ca.heading, cb.heading, f) });
    });
    this.others = b.others.map((ob) => drawn(a.others.find((o) => o.id === ob.id) ?? ob, ob, f));
    // The propeller turns with the shaft between the frames.
    if (this.lastFrame !== null) this.propellerAngle += 2 * Math.PI * sim.y[IDX_SHAFT]! * Math.min(0.25, now - this.lastFrame);
    this.lastFrame = now;
  }

  /** Expert mode on or off: the server changes it (and the crew takes the manoeuvre back when it goes off). */
  setExpert(on: boolean): void {
    if (this.ctrl.options.expert !== on) this.sendExpert(on);
  }
}

/** Another boat as the graphics draw it (`OtherSubState` in render/otherSubs.ts). */
export interface DrawnBoat {
  id: string;
  name: string;
  /** A bot steers it (otherwise a player). */
  bot: boolean;
  position: [number, number, number];
  rotation: Mat3;
  rudder: number;
  sternPlanes: number;
  propellerAngle: number;
  periscope: number;
  snorkel: number;
  radar: number;
}

/** Another boat between two snapshots. */
function drawn(a: OtherBoat, b: OtherBoat, f: number): DrawnBoat {
  return {
    id: b.id,
    name: b.name,
    bot: b.bot,
    position: [lerp(a.position[0], b.position[0], f), lerp(a.position[1], b.position[1], f), lerp(a.position[2], b.position[2], f)],
    rotation: quatToMat3(nlerp(a.quaternion, b.quaternion, f)),
    rudder: b.rudder,
    sternPlanes: b.sternPlanes,
    propellerAngle: 0,
    periscope: b.periscope,
    snorkel: b.snorkel,
    radar: b.radar,
  };
}
