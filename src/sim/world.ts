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
import { COLLISION } from './config/collision';
import { SNAG } from './config/hazards';
import type { ShipContactResult, ShipObstacle } from './systems/shipContact';
import { Creature, type CreatureDef } from './life';
import type { GroundDepth } from './contact';
import type { Simulation } from './simulation';
import { DT } from './simulation';
import { Vessel, type VesselDef } from './vessel';

export type WorldEvent =
  | { kind: 'sunk'; vesselId: string; vessel: string }
  | { kind: 'snagged'; vesselId: string; vessel: string }
  | { kind: 'freed'; vesselId: string; vessel: string }
  /**
   * A new blow between the boat and a ship: its energy along the normal [J], the hole [m²] (0: the hull held) and the
   * compartment, and whether the ship sinks.
   */
  | { kind: 'collision'; vesselId: string; vessel: string; energy: number; hole: number; compartment: string | null; sinks: boolean };

/** Range and bearing to a creature (as `Contact` for a vessel). */
export interface BioContact {
  creature: Creature;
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
  /** What happened to it, and in the world, since its last `drainEvents`. */
  events: WorldEvent[];
  /** The vessel it is touching, if any (from the last step). */
  collision: Vessel | null;
  /** Whose trawl held it after the last step. */
  heldBy: string | null;
  /** Until when a vessel's trawl cannot catch it again [s], by vessel id. */
  trawlClear: Record<string, number>;
  /** When it last touched each ship [s], by vessel id. */
  lastTouch: Map<string, number>;
}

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

  /** A submarine comes into the world, at the world's time; stepped after those already in it. */
  addSub(sim: Simulation): void {
    if (this.slots.some((x) => x.sim === sim)) return;
    if (sim.acousticGround !== this.acousticGround) throw new Error('World.addSub: a submarine from another area');
    sim.t = this.t;
    this.slots.push({ sim, events: [], collision: null, heldBy: null, trawlClear: {}, lastTouch: new Map() });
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
    for (const s of slots) s.sim.step(dt);
    // As `Simulation.step` counts it, so that the world's time stays the boats' time to the last bit.
    this.t += dt;
    const touched = slots.map((s) => this.applyContact(s));
    for (const v of this.vessels) v.step(dt);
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
      if (!v || v.state.sinking) snag.release();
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
  }

  /** True if a point of the boat's hull is inside the mouth of a vessel's trawl. */
  private inTrawl(v: Vessel, sub: Simulation): boolean {
    const tr = v.def.trawl!;
    const ch = Math.cos(v.state.heading);
    const sh = Math.sin(v.state.heading);
    // Mouth centre, `distance` astern of the vessel.
    const mn = v.state.north - tr.distance * ch;
    const me = v.state.east - tr.distance * sh;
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
      out.push({ index: i, hull: v.hull, north: v.state.north, east: v.state.east, heading: v.state.heading, surge: v.state.speed, sway: v.state.sway, yawRate: v.state.yawRate, scale: mv / (ms + mv) });
    });
    return out;
  }

  /** After a boat's step: the impulse on every ship it touched, and a new blow's damage. Returns the ship it touched. */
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
      if (fresh) this.impact(s, v, r);
    });
    return touched;
  }

  /** A new blow: a hole in the compartment where it struck, with the area from the energy, and the ship's crew. */
  private impact(s: SubSlot, v: Vessel, r: ShipContactResult): void {
    const sub = s.sim;
    const ms = sub.massProperties.mass;
    const mv = v.physics.surge;
    const energy = 0.5 * ((ms * mv) / (ms + mv)) * r.closing * r.closing;
    const hole = collisionHole(energy);
    const comps = sub.cfg.compartments;
    const comp = comps.find((c) => r.x >= c.xRange[0] && r.x <= c.xRange[1]) ?? (r.x > 0 ? comps[0]! : comps[comps.length - 1]!);
    if (hole > 0) sub.systems.flooding.damage(comp.id, hole, 'collision');
    const sinks = !v.state.sinking && v.physics.mass < COLLISION.sinkableMass && energy / v.physics.mass > COLLISION.sinkEnergy;
    if (sinks) v.sink();
    else v.collided();
    s.events.push({ kind: 'collision', vesselId: v.def.id, vessel: v.def.name, energy, hole, compartment: hole > 0 ? comp.id : null, sinks });
  }
}

/**
 * `collisionHole(energy)`: the hole [m²] a blow with the energy [J] makes in the boat's hull: none below
 * `holeEnergy`, then linear in the energy up to `maxHole`.
 */
export function collisionHole(energy: number): number {
  if (energy < COLLISION.holeEnergy) return 0;
  return Math.min(COLLISION.maxHole, (COLLISION.referenceHole * energy) / COLLISION.referenceEnergy);
}
