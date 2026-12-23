/**
 * The world: the submarines, the other vessels and the animals, stepped
 * together in a fixed order (deterministic). Each submarine is a full
 * `Simulation`; the rest are kinematic. Collisions between a submarine and
 * a ship's hull (systems/shipContact.ts) and the trawls are worked out here; what happened is
 * collected per submarine for the control layer (the log, the sound, the
 * scenarios).
 *
 * A world with one submarine (the demo, the tests) steps exactly as it did
 * before there could be more: the boat, its contact with the ships, the
 * ships, the animals, the trawls.
 */
import { T } from '../i18n/mark';
import { COLLISION } from './config/collision';
import { SNAG } from './config/hazards';
import { mat3MulVec } from './math/mat';
import { quatToMat3 } from './math/quat';
import { getNu, getPos, getQuat } from './rigidBody';
import type { ShipObstacle } from './systems/shipContact';
import type { SubContactResult, SubObstacle } from './systems/subContact';
import { Creature, type CreatureDef } from './life';
import type { GroundDepth } from './contact';
import type { Simulation } from './simulation';
import { DT } from './simulation';
import { TRACK_STEP, Vessel, type TrackPoint, type VesselDef } from './vessel';

/** A place and a heading [m, rad]: a ship as it lies, or a point of its track. */
type Pose = { north: number; east: number; heading: number };

export type WorldEvent =
  | { kind: 'sunk'; vesselId: string; vessel: string }
  | { kind: 'snagged'; vesselId: string; vessel: string }
  | { kind: 'freed'; vesselId: string; vessel: string }
  /**
   * A blow between the boat and a ship, when its energy is counted (at most `COLLISION.blowTime` s after the first
   * touch): the work the normal forces took out of the closing motion [J], the hole [m²] (0: the hull held) and the
   * compartment, and whether the ship sinks.
   */
  | { kind: 'collision'; vesselId: string; vessel: string; energy: number; hole: number; compartment: string | null; sinks: boolean }
  /**
   * The first touch of a new blow against a ship or another boat, in the step the hulls meet: `energy` is about the
   * kinetic energy in the closing motion [J], ½·m·v² with the reduced mass (no added mass) and the speed the hulls
   * close at along the normal; against another boat this hull's half. The blow's own event ('collision',
   * 'subCollision') follows when its energy is counted.
   */
  | { kind: 'struck'; energy: number }
  /** A blow between this boat and another: the other's id and name, this hull's half of the energy [J], and this boat's hole [m²] and compartment. */
  | { kind: 'subCollision'; subId: string; name: string; energy: number; hole: number; compartment: string | null };

/** Range and bearing to a creature (as `Contact` for a vessel). */
export interface BioContact {
  creature: Creature;
  range: number;
  bearing: number;
}

/** Range and bearing from one submarine to another. */
export interface SubContactInfo {
  id: string;
  name: string;
  sim: Simulation;
  range: number;
  bearing: number;
}

export interface Contact {
  vessel: Vessel;
  /** Horizontal range [m] and true bearing [rad, 0..2π] from the submarine. */
  range: number;
  bearing: number;
}

/** What the world keeps for each submarine in it. */
interface SubSlot {
  readonly sim: Simulation;
  /** Its id in the world ("sub-1" …) and its name ("U Sälen"). */
  readonly id: string;
  readonly name: string;
  /** What happened to it, and in the world, since its last `drainEvents`. */
  events: WorldEvent[];
  /** The vessel it is touching, if any (from the last step). */
  collision: Vessel | null;
  /** Whose trawl held it after the last step. */
  heldBy: string | null;
  /** Where it lay relative to the trawl's mouth when it was caught [m, north and east], while held. */
  caughtAt: [number, number] | null;
  /** Until when a vessel's trawl cannot catch it again [s], by vessel id. */
  trawlClear: Record<string, number>;
  /** When it last touched each ship or other boat [s], by vessel or boat id. */
  lastTouch: Map<string, number>;
  /** The other boat it is touching, if any (from the last step). */
  touchingSub: string | null;
  /** The blows whose energy is still being counted, by vessel or boat id. */
  blows: Map<string, Blow>;
}

/**
 * A blow that has begun: the work the normal forces have taken out of the closing motion so far. The damage is
 * made when it is over (`blowOver`).
 */
interface Blow {
  /** When it began and when the work last grew noticeably [s]. */
  start: number;
  active: number;
  /** The work so far [J], and the work times the place along the boat [J m]. */
  work: number;
  moment: number;
  /** The latest place along the boat [m, body x], for a blow without work. */
  x: number;
  /** The ship, for a blow against one. */
  vessel?: Vessel;
}

/** Counts a step's work into a blow. */
function countBlow(b: Blow, work: number, x: number, t: number): void {
  b.work += work;
  b.moment += work * x;
  b.x = x;
  if (work > COLLISION.blowActive * b.work) b.active = t;
}

/**
 * True when a blow's energy is all counted: the work has stood still for `blowQuiet` s and is enough for a hole, or
 * `blowTime` s have gone since the first touch (a touch that was no blow).
 */
function blowOver(b: Blow, t: number): boolean {
  return t - b.start >= COLLISION.blowTime - 1e-9 || (b.work >= COLLISION.holeEnergy && t - b.active >= COLLISION.blowQuiet - 1e-9);
}

/** Where along the boat a blow struck [m, body x]: weighted by the work. */
const blowPlace = (b: Blow): number => (b.work > 0 ? b.moment / b.work : b.x);

export class World {
  readonly vessels: Vessel[] = [];
  /** Whales and fish schools (life.ts). */
  readonly creatures: Creature[] = [];
  /**
   * Night: the deep scattering layer and the schools in it are near the
   * surface, and herring tick. Set before the life is added.
   */
  night = false;
  /** The world's time [s]: the same as every submarine's `t`. */
  t: number;
  /** The area's coarse sea bed for the animals' sound (the same for every submarine in it). */
  readonly acousticGround: GroundDepth;
  private readonly slots: SubSlot[] = [];
  private sunkReported = new Set<string>();
  private nextSub = 1;
  /** The steps taken, for the ships' lookouts (`COLLISION.lookEvery`). */
  private looks = 0;

  /**
   * A world with its first submarine, at that boat's time and in its area. Without one (a shared world before
   * anyone has joined), the area's coarse sea bed and the time are given.
   */
  constructor(first: Simulation | { acousticGround: GroundDepth; t?: number }) {
    this.acousticGround = first.acousticGround;
    this.t = first.t ?? 0;
    if ('systems' in first) this.addSub(first);
  }

  /** The submarines, in the order they are stepped (the order they came). */
  get subs(): Simulation[] {
    return this.slots.map((x) => x.sim);
  }

  /** The first submarine: the only one in a world of its own (the demo, the scenarios and the tests). */
  get sub(): Simulation {
    const first = this.slots[0];
    if (!first) throw new Error('World.sub: the world has no submarine');
    return first.sim;
  }

  /** The vessel the first submarine is touching, if any (from the last step). */
  get collision(): Vessel | null {
    return this.slots[0]?.collision ?? null;
  }

  /** The vessel a submarine is touching, if any (from the last step). */
  collisionOf(sim: Simulation): Vessel | null {
    return this.slot(sim).collision;
  }

  /** A submarine comes into the world, at the world's time; stepped after those already in it. Its name is for the others' log. */
  addSub(sim: Simulation, name = T`ubåten`): void {
    if (this.slots.some((x) => x.sim === sim)) return;
    if (sim.acousticGround !== this.acousticGround) throw new Error('World.addSub: a submarine from another area');
    sim.t = this.t;
    this.slots.push({ sim, id: `sub-${this.nextSub++}`, name, events: [], collision: null, heldBy: null, caughtAt: null, trawlClear: {}, lastTouch: new Map(), touchingSub: null, blows: new Map() });
  }

  /** A submarine's id in the world ("sub-1" …). */
  subId(sim: Simulation): string {
    return this.slot(sim).id;
  }

  /** The other boat a submarine is touching, by id, if any (from the last step). */
  touchingSub(sim: Simulation): string | null {
    return this.slot(sim).touchingSub;
  }

  /** A submarine leaves the world; a trawl that held it lets go. */
  removeSub(sim: Simulation): void {
    const i = this.slots.findIndex((x) => x.sim === sim);
    if (i < 0) return;
    const held = this.slots[i]!.heldBy;
    this.slots.splice(i, 1);
    if (held !== null && !this.slots.some((x) => x.heldBy === held)) {
      const v = this.vessels.find((x) => x.def.id === held);
      if (v) v.goalSpeed = null;
    }
  }

  private slot(sim: Simulation): SubSlot {
    const s = this.slots.find((x) => x.sim === sim);
    if (!s) throw new Error('World: the submarine is not in this world');
    return s;
  }

  add(defs: readonly VesselDef[]): void {
    for (const d of defs) this.vessels.push(new Vessel(d));
  }

  addLife(defs: readonly CreatureDef[]): void {
    for (const d of defs) this.creatures.push(new Creature(d, this.night, this.acousticGround));
  }

  /** What happened to a submarine, and in the world, since its last call (the first submarine by default). */
  drainEvents(sim: Simulation = this.sub): WorldEvent[] {
    const s = this.slot(sim);
    const e = s.events;
    s.events = [];
    return e;
  }

  /** An event for every submarine in the world. */
  private broadcast(e: WorldEvent): void {
    for (const s of this.slots) s.events.push(e);
  }

  step(dt = DT): void {
    const slots = this.slots;
    for (const s of slots) s.sim.systems.shipContact.obstacles = this.obstacles(s.sim);
    // The other boats as they are now, frozen for the step; none in a world with one boat.
    if (slots.length > 1) {
      const frozen = slots.map((s) => this.frozenSub(s));
      slots.forEach((s, i) => (s.sim.systems.subContact.obstacles = frozen.filter((_, j) => j !== i)));
    } else if (slots.length === 1 && slots[0]!.sim.systems.subContact.obstacles.length) slots[0]!.sim.systems.subContact.obstacles = [];
    // A held boat feels the net against its speed relative to the trawler, frozen for the step.
    for (const s of slots) {
      if (s.heldBy === null) continue;
      const v = this.vessels.find((x) => x.def.id === s.heldBy);
      const st = v?.state;
      s.sim.systems.snag.towVelocity = st ? [st.speed * Math.cos(st.heading) - st.sway * Math.sin(st.heading), st.speed * Math.sin(st.heading) + st.sway * Math.cos(st.heading)] : [0, 0];
    }
    for (const s of slots) s.sim.step(dt);
    // As `Simulation.step` counts it, so that the world's time stays the boats' time to the last bit.
    this.t += dt;
    const touched = slots.map((s) => this.applyContact(s));
    for (const s of slots) this.applySubContact(s);
    // The lookouts look every `lookEvery` steps: a ship's track is some tens of points to work out.
    const look = this.looks++ % COLLISION.lookEvery === 0;
    for (const v of this.vessels) {
      // A ship waiting after a collision does not go on into a boat that still lies in its way; when it has waited
      // long enough it backs away and goes round the boat.
      if (v.stop !== null || v.blocked) {
        // Backing away it looks as much further ahead as it backs: the boat it backs from is still the one to go round.
        const ahead = COLLISION.clearAhead + (v.stop?.kind === 'backing' ? COLLISION.backAway : 0);
        const halted = v.stop !== null && v.stop.kind !== 'stopping';
        let boat = halted ? slots.find((s) => this.inTheWay(v, s.sim, ahead)) : undefined;
        // Stopped for a boat the lookout saw: it waits for as long as the lookout has a boat in the way.
        if (!boat && halted && v.gaveWay) {
          if (look) v.inSight = this.sighted(v)?.slot.id ?? null;
          boat = v.inSight === null ? undefined : slots.find((s) => s.id === v.inSight);
        }
        v.blocked = v.stop?.kind === 'waiting' && boat !== undefined;
        // When the longer wait is over it backs away only if there is water to go round the boat from there.
        if (v.blocked && boat && v.blockedFor + dt >= COLLISION.blockedWait) {
          const st = v.state;
          const from = { north: st.north - COLLISION.backAway * Math.cos(st.heading), east: st.east - COLLISION.backAway * Math.sin(st.heading), heading: st.heading };
          v.hemmed = this.wayRound(v, boat, st, from) === null;
        }
        // (With the lookouts: the way round is a track to work out, and the last one before it goes on is what counts.)
        if (v.stop?.kind === 'backing' && look) {
          v.detour = boat ? this.wayRound(v, boat, v.state) : null;
          v.detourFor = boat && v.detour ? [boat.sim.y[0]!, boat.sim.y[1]!] : null;
        }
      } else if (slots.length > 0 && v.def.lookout !== false && !v.state.sinking && (v.goalSpeed ?? v.def.speed) > 0 && v.waypoint !== null) {
        if (look) this.lookout(v);
      }
      v.step(dt);
    }
    for (const c of this.creatures) c.step(dt, this.t, this.night, this.acousticGround);
    for (const s of slots) this.checkTrawls(s);
    for (const v of this.vessels) {
      if (v.state.sunk >= 1 && !this.sunkReported.has(v.def.id)) {
        this.sunkReported.add(v.def.id);
        this.broadcast({ kind: 'sunk', vesselId: v.def.id, vessel: v.def.name });
      }
    }
    slots.forEach((s, i) => (s.collision = touched[i]!));
  }

  /**
   * Trawls: a boat inside the mouth of a towed net is caught (systems/snag.ts),
   * and the trawler stops; going astern slips it off again. A trawl holds one boat at a time.
   */
  private checkTrawls(s: SubSlot): void {
    const sub = s.sim;
    const snag = sub.systems.snag;
    // The boat may have backed out of it during the step (systems/snag.ts).
    const before = s.heldBy;
    const held = snag.holder;
    if (before !== null && held === null) {
      const v = this.vessels.find((x) => x.def.id === before);
      if (v) v.goalSpeed = null;
      // The net is torn or slipped off: that trawl cannot catch the boat again for a while.
      s.trawlClear[before] = this.t + SNAG.clearTime;
      s.events.push({ kind: 'freed', vesselId: before, vessel: v?.def.name ?? '' });
    }
    if (held !== null) {
      const v = this.vessels.find((x) => x.def.id === held);
      // Where the boat lies relative to the mouth, and how far that is from where it was caught.
      const at: [number, number] | null = v?.mouth ? [sub.y[0]! - v.mouth[0], sub.y[1]! - v.mouth[1]] : null;
      if (before === null || s.caughtAt === null) s.caughtAt = at;
      const slipped = at !== null && s.caughtAt !== null && Math.hypot(at[0] - s.caughtAt[0], at[1] - s.caughtAt[1]) > SNAG.slip;
      if (!v || v.state.sinking || slipped) {
        // The trawler is gone or sinking, or the boat has drifted out of the net: it lets go, and the boat is told
        // so as when it backs out.
        snag.release();
        if (v) v.goalSpeed = null;
        s.trawlClear[held] = this.t + SNAG.clearTime;
        s.events.push({ kind: 'freed', vesselId: held, vessel: v?.def.name ?? '' });
      }
    } else {
      for (const v of this.vessels) {
        if (!v.def.trawl || v.state.sinking || this.t < (s.trawlClear[v.def.id] ?? -Infinity)) continue;
        if (this.slots.some((x) => x !== s && x.heldBy === v.def.id)) continue;
        if (this.inTrawl(v, sub)) {
          snag.catch(v.def.id);
          v.goalSpeed = 0;
          s.events.push({ kind: 'snagged', vesselId: v.def.id, vessel: v.def.name });
          break;
        }
      }
    }
    s.heldBy = snag.holder;
    if (s.heldBy === null) s.caughtAt = null;
  }

  /** True if a point of the boat's hull is inside the mouth of a vessel's trawl. */
  private inTrawl(v: Vessel, sub: Simulation): boolean {
    const tr = v.def.trawl!;
    // The mouth follows the trawler's track on the tow line (`Vessel.mouth`), and opens along the line.
    const [mn, me] = v.mouth!;
    const tow = v.towBearing;
    const ch = Math.cos(tow);
    const sh = Math.sin(tow);
    const half = sub.cfg.hull.length / 2;
    const r = sub.cfg.hull.radius;
    if (Math.hypot(sub.y[0]! - mn, sub.y[1]! - me) > half + SNAG.mouthLength + tr.width) return false;
    const depth = sub.y[2]!;
    if (depth + r < tr.top || depth - r > tr.bottom) return false;
    const k = sub.kinematics();
    const bh = Math.cos(k.heading);
    const bs = Math.sin(k.heading);
    for (let x = -half; x <= half; x += 4) {
      const pn = sub.y[0]! + x * bh - mn;
      const pe = sub.y[1]! + x * bs - me;
      const along = pn * ch + pe * sh;
      const across = -pn * sh + pe * ch;
      if (Math.abs(along) < SNAG.mouthLength / 2 && Math.abs(across) < tr.width / 2 + r) return true;
    }
    return false;
  }

  /** Range and bearing from a submarine to every creature, nearest first. */
  bioContacts(from: Simulation): BioContact[] {
    const [n, e] = [from.y[0]!, from.y[1]!];
    return this.creatures
      .map((creature) => {
        const dn = creature.state.north - n;
        const de = creature.state.east - e;
        return { creature, range: Math.hypot(dn, de), bearing: (Math.atan2(de, dn) + 2 * Math.PI) % (2 * Math.PI) };
      })
      .sort((a, b) => a.range - b.range);
  }

  /** Range and bearing from a submarine to every other submarine in the world, nearest first. */
  subContacts(from: Simulation): SubContactInfo[] {
    const [n, e] = [from.y[0]!, from.y[1]!];
    return this.slots
      .filter((s) => s.sim !== from)
      .map((s) => {
        const dn = s.sim.y[0]! - n;
        const de = s.sim.y[1]! - e;
        return { id: s.id, name: s.name, sim: s.sim, range: Math.hypot(dn, de), bearing: (Math.atan2(de, dn) + 2 * Math.PI) % (2 * Math.PI) };
      })
      .sort((a, b) => a.range - b.range);
  }

  /** Range and bearing from a submarine to every vessel still afloat, nearest first. */
  contacts(from: Simulation): Contact[] {
    const [n, e] = [from.y[0]!, from.y[1]!];
    return this.vessels
      .filter((v) => v.state.sunk < 1)
      .map((vessel) => {
        const dn = vessel.state.north - n;
        const de = vessel.state.east - e;
        return { vessel, range: Math.hypot(dn, de), bearing: (Math.atan2(de, dn) + 2 * Math.PI) % (2 * Math.PI) };
      })
      .sort((a, b) => a.range - b.range);
  }

  /** The ships near enough for a boat to touch, frozen for the next step. */
  private obstacles(sub: Simulation): ShipObstacle[] {
    const out: ShipObstacle[] = [];
    const ms = sub.massProperties.mass;
    const half = sub.cfg.hull.length / 2;
    this.vessels.forEach((v, i) => {
      if (v.state.sunk >= 0.5) return;
      const reach = v.def.length / 2 + half + COLLISION.reach;
      if (Math.abs(v.state.north - sub.y[0]!) > reach || Math.abs(v.state.east - sub.y[1]!) > reach) return;
      const mv = v.physics.surge;
      out.push({ index: i, hull: v.hull, points: v.contactPoints, north: v.state.north, east: v.state.east, heading: v.state.heading, surge: v.state.speed, sway: v.state.sway, yawRate: v.state.yawRate, scale: mv / (ms + mv) });
    });
    return out;
  }

  /**
   * After a boat's step: the impulse on every ship it touched, and a blow's damage when its energy is counted.
   * Returns the ship it touched.
   */
  private applyContact(s: SubSlot): Vessel | null {
    const sc = s.sim.systems.shipContact;
    let touched: Vessel | null = null;
    sc.obstacles.forEach((o, k) => {
      const r = sc.impulses[k];
      if (!r || r.points === 0) return;
      const v = this.vessels[o.index]!;
      touched ??= v;
      v.push(r.force, r.moment);
      const last = s.lastTouch.get(v.def.id);
      const fresh = last === undefined || s.sim.t - last > COLLISION.episodeGap;
      s.lastTouch.set(v.def.id, s.sim.t);
      const key = `v:${v.def.id}`;
      if (fresh && !s.blows.has(key)) {
        // A new blow: the ship's crew stops at once; the energy is counted while the hulls close.
        s.blows.set(key, { start: s.sim.t, active: s.sim.t, work: 0, moment: 0, x: r.x, vessel: v });
        // Told at once (the sound, the first shake): the reduced mass is the boat's times m_v/(m_s + m_v).
        s.events.push({ kind: 'struck', energy: 0.5 * s.sim.massProperties.mass * o.scale * r.closing * r.closing });
        v.collided();
        // It knows the boat is there now, also when it has gone under again.
        v.wary.set(s.id, this.t + COLLISION.remember);
      }
      // Under way again while still touching the boat (the wait ran out during the contact): the crew stops again.
      else if (v.stop === null && v.state.speed > COLLISION.underWay) v.collided();
      const b = s.blows.get(key);
      if (b) countBlow(b, r.work, r.x, s.sim.t);
    });
    for (const [key, b] of s.blows) {
      if (!b.vessel || !blowOver(b, s.sim.t)) continue;
      s.blows.delete(key);
      this.impact(s, b.vessel, b.work, blowPlace(b));
    }
    return touched;
  }

  /** A boat's middle in a ship's axes (ahead, to starboard) and its half extents along and across the ship's heading [m]. */
  private footprint(v: Vessel | Pose, sub: Simulation): { along: number; across: number; halfAlong: number; halfAcross: number } {
    const at = v instanceof Vessel ? v.state : v;
    const half = sub.cfg.hull.length / 2;
    const r = sub.cfg.hull.radius;
    const dn = sub.y[0]! - at.north;
    const de = sub.y[1]! - at.east;
    const ch = Math.cos(at.heading);
    const sh = Math.sin(at.heading);
    const d = sub.kinematics().heading - at.heading;
    const c = Math.abs(Math.cos(d));
    const sn = Math.abs(Math.sin(d));
    return { along: dn * ch + de * sh, across: -dn * sh + de * ch, halfAlong: c * half + sn * r, halfAcross: sn * half + c * r };
  }

  /** True if a boat is too deep for a ship's hull to strike it: its sail's top more than `clearBelow` under the keel. */
  private under(v: Vessel, sub: Simulation): boolean {
    const sail = sub.cfg.hull.sail;
    return sub.y[2]! + sail.position[2] - sail.height / 2 > v.def.draft + COLLISION.clearBelow;
  }

  /**
   * True if a boat lies where a ship's hull would strike it going on ahead: its sail's top no deeper than the keel
   * (`clearBelow`), and its hull, as it lies, inside the lane the ship's beam sweeps from the stern to `clearAhead`
   * beyond the bow. From the bow's shoulders and ahead the lane is `clearAbeam` wider on each side; a boat lying
   * alongside the ship is not in the way.
   */
  private inTheWay(v: Vessel, sub: Simulation, clearAhead: number = COLLISION.clearAhead): boolean {
    if (this.under(v, sub)) return false;
    const f = this.footprint(v, sub);
    const half = v.def.length / 2;
    if (f.along + f.halfAlong < -half || f.along - f.halfAlong > half + clearAhead) return false;
    const ahead = f.along + f.halfAlong > half - v.hull.bowLength;
    return Math.abs(f.across) < v.def.beam / 2 + f.halfAcross + (ahead ? COLLISION.clearAbeam : 0);
  }

  /**
   * True if a ship knows a boat is there: its sail's top is above the still water, or the ship has struck it within
   * `remember` s (`Vessel.wary`).
   */
  private sees(v: Vessel, s: SubSlot): boolean {
    const sail = s.sim.cfg.hull.sail;
    return s.sim.y[2]! + sail.position[2] - sail.height / 2 < 0 || this.t < (v.wary.get(s.id) ?? -Infinity);
  }

  /**
   * How far along a track [m] a ship's bow comes to a boat lying where the hull would strike it or pass within
   * `abeam` m of it, and the track's point there; null if the track is clear of the boat. At each point the bow
   * (from its shoulders to the next point) is tried against the boat as it lies.
   */
  private meets(v: Vessel, track: readonly TrackPoint[], sub: Simulation, abeam: number): { room: number; at: TrackPoint } | null {
    if (this.under(v, sub)) return null;
    const half = v.def.length / 2;
    for (const p of track) {
      const f = this.footprint(p, sub);
      if (f.along + f.halfAlong <= half - v.hull.bowLength || f.along - f.halfAlong >= half + TRACK_STEP) continue;
      if (Math.abs(f.across) < v.def.beam / 2 + f.halfAcross + abeam) return { room: p.run + f.along - f.halfAlong - half, at: p };
    }
    return null;
  }

  /**
   * What a ship's lookout has in the way: the nearest boat it sees or knows of (`sees`) along the track it will
   * follow (`Vessel.track`: round a boat it is going round, through the turns of its route) for `lookAhead` m plus
   * the distance it stops in, the lane `lookAbeam` m wider on each side. Null with none.
   */
  private sighted(v: Vessel): { slot: SubSlot; room: number; at: TrackPoint } | null {
    const st = v.state;
    const ahead = COLLISION.lookAhead + (st.speed * st.speed) / (2 * COLLISION.crashStop);
    let track: TrackPoint[] | null = null;
    let nearest: { slot: SubSlot; room: number; at: TrackPoint } | null = null;
    for (const s of this.slots) {
      const sub = s.sim;
      const reach = v.def.length / 2 + ahead + TRACK_STEP + sub.cfg.hull.length / 2;
      if (Math.abs(sub.y[0]! - st.north) > reach || Math.abs(sub.y[1]! - st.east) > reach) continue;
      if (!this.sees(v, s)) continue;
      track ??= v.track(ahead).points;
      const m = this.meets(v, track, sub, COLLISION.lookAbeam);
      if (m && (nearest === null || m.room < nearest.room)) nearest = { slot: s, ...m };
    }
    return nearest;
  }

  /**
   * The lookout of a ship under way: for the nearest boat in its way (`sighted`) it goes round with room and water
   * (`wayRound`, `Vessel.detour`), and otherwise stops and waits (`Vessel.giveWay`). A boat under the surface that
   * it has not struck is not seen, and with no boat in its way the ship is not touched.
   */
  private lookout(v: Vessel): void {
    const seen = this.sighted(v);
    if (!seen) return;
    const sub = seen.slot.sim;
    const at: [number, number] = [sub.y[0]!, sub.y[1]!];
    // Already on its way round this boat where it lies.
    if (v.detour && v.detourFor && Math.hypot(at[0] - v.detourFor[0], at[1] - v.detourFor[1]) < COLLISION.detourMoved) return;
    const way = v.detour || seen.room >= COLLISION.detourRoom ? this.wayRound(v, seen.slot, seen.at) : null;
    if (way) {
      v.detour = way;
      v.detourFor = at;
    } else v.giveWay();
  }

  /**
   * True if a ship has water at a point of its track: the sea bed deeper than its draft + `detourKeel` under its
   * middle and `detourBank` outside each side of its beam.
   */
  private waterAt(v: Vessel, ground: GroundDepth, p: TrackPoint): boolean {
    const least = v.def.draft + COLLISION.detourKeel;
    const w = v.def.beam / 2 + COLLISION.detourBank;
    const wn = -Math.sin(p.heading) * w;
    const we = Math.cos(p.heading) * w;
    return ground(p.north, p.east) >= least && ground(p.north + wn, p.east + we) >= least && ground(p.north - wn, p.east - we) >= least;
  }

  /**
   * The point a ship steers for to go round a boat in its way [north, east]: abeam of the boat as the ship comes to
   * it (`frame`: the ship itself, or the point of its track where it meets the boat), `detourClear` clear of it. The
   * side away from the boat's middle first, then the other; null with neither. A side will do when the track the
   * ship would follow (`Vessel.track`, from where it is or from `from`: to the point, turning as it can, and
   * `detourOnward` m on along its route) reaches the point, has water all the way (`waterAt`, with the boat's own
   * 4 m grid of the area's sea bed), and stays clear of the boat and of every other boat the ship sees.
   */
  private wayRound(v: Vessel, boat: SubSlot, frame: Pose, from?: Pose): [number, number] | null {
    const sub = boat.sim;
    const f = this.footprint(frame, sub);
    const first = f.across >= 0 ? -1 : 1;
    const ch = Math.cos(frame.heading);
    const sh = Math.sin(frame.heading);
    const start = from ?? v.state;
    const others = this.slots.filter((s) => s !== boat && this.sees(v, s));
    for (const side of [first, -first]) {
      const across = f.across + side * (f.halfAcross + v.def.beam / 2 + COLLISION.detourClear);
      const p: [number, number] = [frame.north + f.along * ch - across * sh, frame.east + f.along * sh + across * ch];
      const reach = 2 * Math.hypot(p[0] - start.north, p[1] - start.east) + COLLISION.detourOnward;
      const track = v.track(reach, p, COLLISION.detourOnward, from);
      if (!track.reached) continue;
      if (!track.points.every((q) => this.waterAt(v, sub.ground, q))) continue;
      if (this.meets(v, track.points, sub, COLLISION.clearAbeam)) continue;
      if (others.some((s) => this.meets(v, track.points, s.sim, COLLISION.lookAbeam))) continue;
      return p;
    }
    return null;
  }

  /** A boat's hull as the others see it during the next step: where it is and how it moves, in the world. */
  private frozenSub(s: SubSlot): SubObstacle {
    const y = s.sim.y;
    const R = quatToMat3(getQuat(y));
    const nu = getNu(y);
    const mass = s.sim.massProperties.mass;
    return { id: s.id, pos: getPos(y), R, points: s.sim.contactPoints, velocity: mat3MulVec(R, [nu[0]!, nu[1]!, nu[2]!]), omega: mat3MulVec(R, [nu[3]!, nu[4]!, nu[5]!]), mass, scale: 0.5 };
  }

  /**
   * After a boat's step: a blow against another boat makes a hole in this one (the other makes its own) when its
   * energy is counted. Both boats count the same work, and each hull takes half of it.
   */
  private applySubContact(s: SubSlot): void {
    const sc = s.sim.systems.subContact;
    s.touchingSub = null;
    sc.obstacles.forEach((o, k) => {
      const r: SubContactResult | undefined = sc.touches[k];
      if (!r || r.points === 0) return;
      s.touchingSub ??= o.id;
      const last = s.lastTouch.get(o.id);
      const fresh = last === undefined || s.sim.t - last > COLLISION.episodeGap;
      s.lastTouch.set(o.id, s.sim.t);
      if (fresh && !s.blows.has(o.id)) {
        s.blows.set(o.id, { start: s.sim.t, active: s.sim.t, work: 0, moment: 0, x: r.x });
        // Told at once, as against a ship; each hull takes half of the energy.
        const m = s.sim.massProperties.mass;
        s.events.push({ kind: 'struck', energy: (0.5 * ((m * o.mass) / (m + o.mass)) * r.closing * r.closing) / 2 });
      }
      const b = s.blows.get(o.id);
      if (b) countBlow(b, r.work, r.x, s.sim.t);
    });
    for (const [id, b] of s.blows) {
      if (b.vessel || !blowOver(b, s.sim.t)) continue;
      s.blows.delete(id);
      const energy = b.work / 2;
      const hole = collisionHole(energy);
      const comp = this.compartmentAt(s.sim, blowPlace(b));
      if (hole > 0) s.sim.systems.flooding.damage(comp.id, hole, 'collision');
      const other = this.slots.find((x) => x.id === id);
      s.events.push({ kind: 'subCollision', subId: id, name: other?.name ?? T`ubåten`, energy, hole, compartment: hole > 0 ? comp.id : null });
    }
  }

  /** The compartment at a place along a boat [m, body x]: the end one beyond the ends. */
  private compartmentAt(sub: Simulation, x: number) {
    const comps = sub.cfg.compartments;
    return comps.find((c) => x >= c.xRange[0] && x <= c.xRange[1]) ?? (x > 0 ? comps[0]! : comps[comps.length - 1]!);
  }

  /**
   * A blow whose energy [J] is counted: a hole in the compartment where it struck (`x` along the boat), with the area
   * from the energy, and the ship sinks if it is small enough.
   */
  private impact(s: SubSlot, v: Vessel, energy: number, x: number): void {
    const sub = s.sim;
    const hole = collisionHole(energy);
    const comp = this.compartmentAt(sub, x);
    if (hole > 0) sub.systems.flooding.damage(comp.id, hole, 'collision');
    const sinks = !v.state.sinking && v.physics.mass < COLLISION.sinkableMass && energy / v.physics.mass > COLLISION.sinkEnergy;
    if (sinks) v.sink();
    s.events.push({ kind: 'collision', vesselId: v.def.id, vessel: v.def.name, energy, hole, compartment: hole > 0 ? comp.id : null, sinks });
  }
}

/** How high the highest part of a boat stands above the water [m]: the sail, or a mast that is up (negative: all under). */
export function aboveWater(o: Simulation): number {
  const s = o.cfg.hull.sail;
  let top = -o.bodyPointDepth([s.position[0], 0, s.position[2] - s.height / 2]);
  if (o.actuators.periscope > 0.5) top = Math.max(top, -o.bodyPointDepth(o.periscopeHead()));
  if (o.actuators.snorkel > 0.5) top = Math.max(top, -o.bodyPointDepth(o.snorkelHead()));
  if (o.actuators.radar > 0.5) top = Math.max(top, -o.bodyPointDepth(o.radarHead()));
  return top;
}

/**
 * `collisionHole(energy)`: the hole [m²] a blow with the energy [J] makes in the boat's hull: none below
 * `holeEnergy`, then linear in the energy up to `maxHole`.
 */
export function collisionHole(energy: number): number {
  if (energy < COLLISION.holeEnergy) return 0;
  return Math.min(COLLISION.maxHole, (COLLISION.referenceHole * energy) / COLLISION.referenceEnergy);
}
