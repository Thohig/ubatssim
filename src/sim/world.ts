/**
 * The world: the player's submarine, the other vessels and the animals,
 * stepped together in a fixed order (deterministic). The submarine is a full
 * `Simulation`; the rest are kinematic. Collisions between the submarine and
 * a ship's hull (systems/shipContact.ts) and the trawls are worked out here; what happened is
 * collected in `events` for the control layer (the log, the sound, the
 * scenarios).
 */
import { COLLISION } from './config/collision';
import { SNAG } from './config/hazards';
import type { ShipContactResult, ShipObstacle } from './systems/shipContact';
import { Creature, type CreatureDef } from './life';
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

export class World {
  readonly vessels: Vessel[] = [];
  /** Whales and fish schools (life.ts). */
  readonly creatures: Creature[] = [];
  /**
   * Night: the deep scattering layer and the schools in it are near the
   * surface, and herring tick. Set before the life is added.
   */
  night = false;
  /** The vessel the submarine is touching, if any (from the last step). */
  collision: Vessel | null = null;
  /** What happened since the last `drainEvents()`. */
  private events: WorldEvent[] = [];
  private sunkReported = new Set<string>();

  constructor(readonly sub: Simulation) {}

  add(defs: readonly VesselDef[]): void {
    for (const d of defs) this.vessels.push(new Vessel(d));
  }

  addLife(defs: readonly CreatureDef[]): void {
    for (const d of defs) this.creatures.push(new Creature(d, this.night, this.sub.acousticGround));
  }

  /** Events since the last call. */
  drainEvents(): WorldEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  step(dt = DT): void {
    this.sub.systems.shipContact.obstacles = this.obstacles();
    this.sub.step(dt);
    const touched = this.applyContact();
    for (const v of this.vessels) v.step(dt);
    for (const c of this.creatures) c.step(dt, this.sub.t, this.night, this.sub.acousticGround);
    this.checkTrawls();
    for (const v of this.vessels) {
      if (v.state.sunk >= 1 && !this.sunkReported.has(v.def.id)) {
        this.sunkReported.add(v.def.id);
        this.events.push({ kind: 'sunk', vesselId: v.def.id, vessel: v.def.name });
      }
    }
    this.collision = touched;
  }

  /**
   * Trawls: a boat inside the mouth of a towed net is caught (systems/snag.ts),
   * and the trawler stops; going astern slips it off again.
   */
  private checkTrawls(): void {
    const snag = this.sub.systems.snag;
    // The boat may have backed out of it during the step (systems/snag.ts).
    const before = this.heldBy;
    const held = snag.holder;
    if (before !== null && held === null) {
      const v = this.vessels.find((x) => x.def.id === before);
      if (v) v.goalSpeed = null;
      // The net is torn or slipped off: that trawl cannot catch the boat again for a while.
      this.trawlClear[before] = this.sub.t + SNAG.clearTime;
      this.events.push({ kind: 'freed', vesselId: before, vessel: v?.def.name ?? '' });
    }
    if (held !== null) {
      const v = this.vessels.find((x) => x.def.id === held);
      if (!v || v.state.sinking) snag.release();
    } else {
      for (const v of this.vessels) {
        if (!v.def.trawl || v.state.sinking || this.sub.t < (this.trawlClear[v.def.id] ?? -Infinity)) continue;
        if (this.inTrawl(v)) {
          snag.catch(v.def.id);
          v.goalSpeed = 0;
          this.events.push({ kind: 'snagged', vesselId: v.def.id, vessel: v.def.name });
          break;
        }
      }
    }
    this.heldBy = snag.holder;
  }

  /** Whose trawl held the boat after the last step. */
  private heldBy: string | null = null;
  /** Until when a vessel's trawl cannot catch the boat again [s], by vessel id. */
  private trawlClear: Record<string, number> = {};

  /** True if a point of the boat's hull is inside the mouth of a vessel's trawl. */
  private inTrawl(v: Vessel): boolean {
    const tr = v.def.trawl!;
    const sub = this.sub;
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

  /** Range and bearing to every creature, nearest first. */
  bioContacts(): BioContact[] {
    const [n, e] = [this.sub.y[0]!, this.sub.y[1]!];
    return this.creatures
      .map((creature) => {
        const dn = creature.state.north - n;
        const de = creature.state.east - e;
        return { creature, range: Math.hypot(dn, de), bearing: (Math.atan2(de, dn) + 2 * Math.PI) % (2 * Math.PI) };
      })
      .sort((a, b) => a.range - b.range);
  }

  /** Range and bearing to every vessel still afloat, nearest first. */
  contacts(): Contact[] {
    const [n, e] = [this.sub.y[0]!, this.sub.y[1]!];
    return this.vessels
      .filter((v) => v.state.sunk < 1)
      .map((vessel) => {
        const dn = vessel.state.north - n;
        const de = vessel.state.east - e;
        return { vessel, range: Math.hypot(dn, de), bearing: (Math.atan2(de, dn) + 2 * Math.PI) % (2 * Math.PI) };
      })
      .sort((a, b) => a.range - b.range);
  }

  /** The ships near enough for the boat to touch, frozen for the next step. */
  private obstacles(): ShipObstacle[] {
    const out: ShipObstacle[] = [];
    const sub = this.sub;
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

  /** After the boat's step: the impulse on every ship it touched, and a new blow's damage. Returns the ship it touched. */
  private applyContact(): Vessel | null {
    const sc = this.sub.systems.shipContact;
    let touched: Vessel | null = null;
    sc.obstacles.forEach((o, k) => {
      const r = sc.impulses[k];
      if (!r || r.points === 0) return;
      const v = this.vessels[o.index]!;
      touched ??= v;
      v.push(r.force, r.moment);
      const last = this.lastTouch.get(v.def.id);
      const fresh = last === undefined || this.sub.t - last > COLLISION.episodeGap;
      this.lastTouch.set(v.def.id, this.sub.t);
      if (fresh) this.impact(v, r);
    });
    return touched;
  }

  /** When the boat last touched each ship [s], by vessel id. */
  private lastTouch = new Map<string, number>();

  /** A new blow: a hole in the compartment where it struck, with the area from the energy, and the ship's crew. */
  private impact(v: Vessel, r: ShipContactResult): void {
    const sub = this.sub;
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
    this.events.push({ kind: 'collision', vesselId: v.def.id, vessel: v.def.name, energy, hole, compartment: hole > 0 ? comp.id : null, sinks });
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
