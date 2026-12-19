/**
 * What the interface, the sound and the graphics read of the player's boat (`BoatView`) and of the game
 * (`SessionView`). A `Controller` and a `GameSession` are both of them as they are (the demo behind the start page);
 * in the shared world the page builds them from the server's snapshots (`src/net/mirror.ts`), with a `Simulation`
 * and a `World` that are never stepped, only given the state the server sends.
 */
import type { Simulation } from '../sim/simulation';
import type { World } from '../sim/world';
import type { ConditionsId } from './areas';
import type { Plan } from './conn';
import type { Controller, LogEntry, LogKind } from './controller';
import type { CrewDuties, CrewSystem } from './crew';
import type { Order, OrderSource } from './orders';
import type { Radar } from './radar';
import type { Sonar } from './sonar';

export interface BoatView {
  readonly sim: Simulation;
  readonly world: World;
  readonly setpoints: Controller['setpoints'];
  readonly ap: Controller['ap'];
  readonly options: Controller['options'];
  readonly bridgeManned: boolean;
  readonly surfaceHold: boolean;
  readonly depthGoal: number;
  readonly hovering: boolean;
  /** The safety net's depth limit, and the heading the ascent from the deep steers for. */
  readonly assist: { depthLimit(): number };
  readonly ascent: { headingGoal(): number | null };
  readonly log: readonly LogEntry[];
  /** Orders not yet carried out (a view they make available is not left meanwhile). */
  readonly queue: { readonly length: number };
  readonly conn: { plan(): Plan };
  readonly sonar: Pick<Sonar, 'contacts' | 'echoes' | 'lastPing' | 'pings' | 'history' | 'ownLevel' | 'pingWait'>;
  readonly radar: Pick<Radar, 'echoes' | 'transmitting' | 'active'>;
  duty(s: CrewSystem): boolean;
  duties(): CrewDuties;
  pendingDuties(): CrewDuties;
  crewSpeed(): { knots: number; reason: string } | null;
  submit(order: Order, source: OrderSource): void;
  addLog(text: string, kind: LogKind, source?: OrderSource, energy?: number): void;
  onLog(fn: (e: LogEntry) => void): void;
}

export interface SessionView {
  readonly sim: Simulation;
  readonly ctrl: BoatView;
  /** The light now. */
  readonly conditions: ConditionsId;
  /** The buoy: the next gate of the course the boat is on, else the depot ship; or null. */
  readonly waypoint: [number, number] | null;
  /** The course the boat is on (control/courses.ts): its id, the gate it makes for (from 0) and when the run began [s]. */
  readonly course?: { id: string; gate: number; t0: number } | null;
  /** The propeller's angle for the 3D model [rad]. */
  readonly propellerAngle: number;
}
