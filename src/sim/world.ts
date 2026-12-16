/**
 * The world: the player's submarine, the other vessels and the animals,
 * stepped together in a fixed order (deterministic). The submarine is a full
 * `Simulation`; the rest are kinematic. Collisions between the submarine and
 * a ship's hull and the trawls are worked out here; what happened is
 * collected in `events` for the control layer (the log, the sound, the
 * scenarios).
 */
import { SNAG } from './config/hazards';
import { Creature, type CreatureDef } from './life';
import type { Simulation } from './simulation';
import { DT } from './simulation';
import { Vessel, type VesselDef } from './vessel';

export type WorldEvent =
  | { kind: 'sunk'; vesselId: string; vessel: string }
  | { kind: 'snagged'; vesselId: string; vessel: string }
  | { kind: 'freed'; vesselId: string; vessel: string };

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
    this.sub.step(dt);
    for (const v of this.vessels) v.step(dt);
    for (const c of this.creatures) c.step(dt, this.sub.t, this.night, this.sub.acousticGround);
    this.checkTrawls();
    for (const v of this.vessels) {
      if (v.state.sunk >= 1 && !this.sunkReported.has(v.def.id)) {
        this.sunkReported.add(v.def.id);
        this.events.push({ kind: 'sunk', vesselId: v.def.id, vessel: v.def.name });
      }
    }
    const hit = this.vessels.find((v) => this.touches(v)) ?? null;
    // A new collision holes the hull under the sail (the control room).
    if (hit && hit !== this.collision) this.sub.systems.flooding.damage('control', this.sub.cfg.damage.collisionHole, 'collision');
    this.collision = hit;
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

  /**
   * True if the submarine's hull or sail overlaps a ship's hull: inside the
   * ship's footprint (plus the submarine's half length and radius) and with
   * the top of the sail above the ship's keel.
   */
  private touches(v: Vessel): boolean {
    const sub = this.sub;
    const dn = sub.y[0]! - v.state.north;
    const de = sub.y[1]! - v.state.east;
    const along = dn * Math.cos(v.state.heading) + de * Math.sin(v.state.heading);
    const across = -dn * Math.sin(v.state.heading) + de * Math.cos(v.state.heading);
    // Conservative footprint of the submarine around its CO: half its length along any heading.
    const half = sub.cfg.hull.length / 2;
    if (Math.abs(along) > v.def.length / 2 + half || Math.abs(across) > v.def.beam / 2 + half) return false;
    // A finer test with the submarine's axis: sample points along the hull.
    const R = sub.kinematics();
    const ch = Math.cos(R.heading);
    const sh = Math.sin(R.heading);
    const sailTop = sub.y[2]! + sub.cfg.hull.sail.position[2] - sub.cfg.hull.sail.height / 2;
    if (sailTop > v.def.draft) return false;
    for (let x = -half; x <= half; x += 5) {
      const pn = sub.y[0]! + x * ch - v.state.north;
      const pe = sub.y[1]! + x * sh - v.state.east;
      const a = pn * Math.cos(v.state.heading) + pe * Math.sin(v.state.heading);
      const c = -pn * Math.sin(v.state.heading) + pe * Math.cos(v.state.heading);
      if (Math.abs(a) < v.def.length / 2 && Math.abs(c) < v.def.beam / 2 + sub.cfg.hull.radius) return true;
    }
    return false;
  }
}
