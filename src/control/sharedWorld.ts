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
 */
import type { AreaId } from '../sim/config/areas';
import type { SeaStateId } from '../sim/config/seaStates';
import { Simulation, areaAcousticGround, areaGround, type InitialConditions } from '../sim/simulation';
import { World } from '../sim/world';
import { AREA_INFO, type ConditionsId } from './areas';
import { Controller } from './controller';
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
  readonly sim: Simulation;
  readonly ctrl: Controller;
}

/** Where a new boat starts, and the line that says so. */
export interface StartPoint {
  initial: InitialConditions;
  text: string;
}

export class SharedWorld {
  readonly world: World;
  /** The clock, the light, the new traffic and the depot ship. */
  readonly patrol: Patrol;
  readonly players: Player[] = [];

  constructor(readonly env: Environment) {
    const { area } = env;
    this.world = new World({ acousticGround: areaAcousticGround(area), t: 0 });
    this.world.night = env.conditions === 'night' || env.conditions === 'dusk';
    const info = AREA_INFO[area];
    this.world.add(info.traffic);
    this.world.add(patrolShips(area));
    this.world.addLife(info.life ?? []);
    this.patrol = new Patrol(this.world, (text) => this.logAll(text), area, env.conditions);
  }

  get full(): boolean {
    return this.players.length >= SHARED.maxPlayers;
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
    const start = this.startPoint();
    const sim = new Simulation({ ...start.initial, area: this.env.area, sea: this.env.sea });
    // At the world's time before the crew is made, so that its timers count from now.
    sim.t = this.world.t;
    const ctrl = new Controller(sim, this.world);
    ctrl.crewTakesAll();
    ctrl.addLog(start.text, 'info');
    const p: Player = { id, name, sim, ctrl };
    for (const other of this.players) other.ctrl.addLog(`${name} har kommit in i området.`, 'info');
    this.players.push(p);
    return p;
  }

  /** A player leaves, and the boat with it. */
  leave(id: string): void {
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    const [p] = this.players.splice(i, 1);
    this.world.removeSub(p!.sim);
    for (const other of this.players) other.ctrl.addLog(`${p!.name} har lämnat området.`, 'info');
  }

  /** One time step of the whole world. Nothing moves while nobody plays. */
  step(): void {
    if (this.players.length === 0) return;
    for (const p of this.players) p.ctrl.beforeStep();
    this.world.step();
    for (const p of this.players) p.ctrl.afterStep();
    this.patrol.update();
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
      [Math.PI / 2, 'styrbord om'],
      [-Math.PI / 2, 'babord om'],
      [Math.PI, 'akter om'],
      [0, 'för om'],
    ];
    for (const r of SHARED.startRanges) {
      for (const [side, where] of sides) {
        const b = k.heading + side;
        const n = n0 + r * Math.cos(b);
        const e = e0 + r * Math.sin(b);
        if (!this.startFree(n, e, k.heading, ground)) continue;
        return {
          initial: { north: n, east: e, heading: k.heading },
          text: `Ubåten ligger i ytläge, ${r} m ${where} ${p.name}.`,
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
    for (const p of this.players) p.ctrl.addLog(text, 'info');
  }
}
