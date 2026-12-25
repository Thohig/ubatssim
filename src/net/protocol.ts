/**
 * The messages between the page and the server of the shared world (docs/multiplayer.md, section 3): JSON over
 * WebSocket, every message with a `type`. No DOM and no Three.js: the server and the page both use this file.
 *
 * Everything from a client is checked here before it reaches the world (`parseClientMessage`): an order with a
 * missing or wrong field would put NaN into a boat, and in a shared world that is everyone's problem.
 */
import type { ConditionsId } from '../control/areas';
import type { Controller, LogEntry } from '../control/controller';
import { CREW_SYSTEMS, type CrewDuties } from '../control/crew';
import type { RadarEcho } from '../control/radar';
import type { PingEcho, SonarContact, SonarSample } from '../control/sonar';
import type { Plan } from '../control/conn';
import type { Order, OrderKind } from '../control/orders';
import type { Environment, Vote } from '../control/sharedWorld';
import { AREAS, type AreaId } from '../sim/config/areas';
import { SEA_STATES, type SeaStateId } from '../sim/config/seaStates';
import { SUBMARINE } from '../sim/config/submarine';
import type { CreatureDef, CreatureState } from '../sim/life';
import type { Commands, Telemetry } from '../sim/simulation';
import type { VesselDef, VesselState } from '../sim/vessel';

/** Raised when a message changes so that an old page and a new server no longer understand each other. */
export const PROTOCOL_VERSION = 3;

// ------------------------------------------------------------ the client to the server

export type ClientMessage =
  /** First: the protocol version, and the key to take a dropped boat back (within a minute). */
  | { type: 'hello'; version: number; key?: string }
  /** Into the world with a new boat. */
  | { type: 'join' }
  /** An order for the player's boat; `seq` comes back with its acknowledgement in the log. */
  | { type: 'order'; seq: number; order: Order }
  /** A proposal to change the environment, and a yes or no to the one standing. */
  | { type: 'propose'; env: Environment }
  | { type: 'answer'; yes: boolean }
  /** Expert mode on or off (the player's setting; off, the crew takes the manoeuvre back). */
  | { type: 'expert'; on: boolean }
  /** Out of the world (the boat goes with the player). */
  | { type: 'leave' }
  /** A shared screen's first message, instead of `hello`: it gets a code and shows up to two boats. */
  | { type: 'screen'; version: number }
  /** The player's boat to the shared screen with this code (same address as the screen). */
  | { type: 'pair'; code: string }
  /** The player's boat off the shared screen. */
  | { type: 'unpair' }
  /** The player's view, shown in the player's half of the shared screen. */
  | { type: 'view'; view: ViewInfo };

/** The views (`ViewMode` in src/ui/views.ts). */
export const VIEW_MODES = ['external', 'bridge', 'periscope', 'control', 'cutaway'] as const;
export type ViewModeId = (typeof VIEW_MODES)[number];

/** What a phone tells its shared screen about the view: player state, not the simulation's (`ViewState`). */
export interface ViewInfo {
  mode: ViewModeId;
  bridgeYaw: number;
  bridgePitch: number;
  periscopeBearing: number;
  /** The periscope's magnification (0 or 1). */
  zoom: number;
  station: number;
  controlYaw: number;
  controlPitch: number;
  /** Where the eye is in the control room (body frame [m]): the station's place, or where the player has walked. */
  controlX: number;
  controlY: number;
  controlZ: number;
  /** The cutaway's cut; inside the boat (`control`) 'clear' is the hull in glass. */
  cutPlan: 'side' | 'top' | 'clear';
  cutYaw: number;
  cutPitch: number;
  cutZoom: number;
  cutPan: number;
  /** The external view's camera from the control desk: direction from the boat [rad] and distance [m] (`ORBIT`). */
  orbitYaw: number;
  orbitPitch: number;
  orbitDist: number;
}

/** The two places of a shared screen. */
export type Slot = 0 | 1;

// ------------------------------------------------------------ the server to the client

/** The player and the others in the world, by name. */
export interface PlayerInfo {
  name: string;
  /** This is the player the message goes to. */
  you: boolean;
  /** A bot: another submarine with no one at the helm. */
  bot?: boolean;
}

/** What is the same for the whole world until it changes: sent on joining, after a change and when ships come. */
export interface WorldInfo {
  type: 'world';
  /** Counts the changes of environment (`SharedWorld.generation`). */
  generation: number;
  env: Environment;
  players: PlayerInfo[];
  /** The ships and animals, in the order of the snapshots' `vessels` and `creatures`. */
  vessels: VesselDef[];
  creatures: CreatureDef[];
  /** The best time on each of the area's courses that has one (control/courses.ts), and whose it is. */
  best?: { id: string; name: string; time: number }[];
}

/** Another boat as the player may know of it: where it is and what it shows. */
export interface OtherBoat {
  id: string;
  name: string;
  /** A bot steers it (otherwise a player). */
  bot: boolean;
  position: [number, number, number];
  /** Orientation quaternion [w, x, y, z]. */
  quaternion: [number, number, number, number];
  rudder: number;
  sternPlanes: number;
  /** Shaft speed [rev/s], for the propeller's turning. */
  shaft: number;
  periscope: number;
  snorkel: number;
  radar: number;
}

/**
 * The player's own boat: the state vector, the commands and the telemetry, and what the crew is doing, as the
 * instruments and the panels show it (`BoatView`, built from it by `src/net/mirror.ts`).
 */
export interface OwnBoat {
  /** `Simulation.y`: position, orientation, velocities and the shaft. */
  y: number[];
  commands: Commands;
  telemetry: Telemetry;
  setpoints: Controller['setpoints'];
  ap: Controller['ap'];
  options: Controller['options'];
  duties: CrewDuties;
  plan: Plan;
  crewSpeed: { knots: number; reason: string } | null;
  bridgeManned: boolean;
  surfaceHold: boolean;
  depthGoal: number;
  hovering: boolean;
  depthLimit: number;
  /** The course the boat is on (control/courses.ts): the gate it makes for (from 0) and when the run began [s, world time]; null on none. */
  course?: { id: string; gate: number; t0: number } | null;
  headingGoal: number | null;
  sonar: {
    contacts: SonarContact[];
    echoes: PingEcho[];
    lastPing: number;
    pings: number;
    ownLevel: number;
    pingWait: number;
    /** The newest line of the waterfall (the page keeps the lines). */
    sample: SonarSample | null;
  };
  radar: { transmitting: boolean; active: boolean; echoes: RadarEcho[] };
}

/** Ten times a second. */
export interface Snapshot {
  type: 'snap';
  /** To a shared screen: whose boat (its place on the screen). */
  slot?: Slot;
  /** World time [s]. */
  t: number;
  conditions: ConditionsId;
  own: OwnBoat | null;
  /** The ships as they are; a trawler's state has the mouth of its trawl (`VesselState.mouth`), where the net is drawn. */
  vessels: VesselState[];
  creatures: CreatureState[];
  /** The other boats this player can know of (seen, or near enough to see under the water). */
  others: OtherBoat[];
}

export type ServerMessage =
  | { type: 'welcome'; version: number; name: string; key: string }
  | WorldInfo
  /** The player's boat is in the world. */
  | { type: 'joined'; name: string }
  | Snapshot
  /** New log lines for this player; an order's acknowledgement carries its `seq`. */
  | { type: 'log'; entries: (LogEntry & { seq?: number })[]; slot?: Slot }
  /** The vote standing, or null when there is none. */
  | { type: 'vote'; vote: (Omit<Vote, 'by' | 'yes' | 'no'> & { by: string; yes: number; no: number; youAnswered: boolean }) | null }
  /** The boat was lost; the player may join again with a new one. */
  | { type: 'lost'; text: string }
  /** The world has its four players. */
  | { type: 'full' }
  | { type: 'error'; text: string }
  /** To a shared screen: each place's code for the phones ('' for a place with a player). */
  | { type: 'screenCode'; codes: [string, string] }
  /** To a shared screen: a place got a player (`name`), lost it (null), or the player's boat came or went (`boat`). */
  | { type: 'screenBoat'; slot: Slot; name: string | null; boat: boolean }
  /** To a shared screen: a player's view. */
  | { type: 'view'; slot: Slot; view: ViewInfo }
  /** To a phone: its boat is on the shared screen. */
  | { type: 'paired'; slot: Slot }
  /** To a phone: its boat is no longer on a shared screen (the screen went, or the phone asked). */
  | { type: 'unpaired' };

// ------------------------------------------------------------ checking what comes in

/** A field of an order: a finite number, a boolean, one of some strings, or one of them or null. */
type Field = 'number' | 'boolean' | readonly string[] | { nullable: readonly string[] };

/** Every order's fields, required unless the name ends in `?`. TypeScript wants one entry per kind. */
const ORDER_FIELDS: Record<OrderKind, Record<string, Field>> = {
  setDepth: { depth: 'number' },
  setHeading: { heading: 'number' },
  setSpeed: { knots: 'number' },
  adjustSpeed: { deltaKnots: 'number' },
  setRpm: { rpm: 'number' },
  rudder: { angle: 'number', 'relative?': 'boolean' },
  planes: { angle: 'number', 'relative?': 'boolean' },
  mainBallast: { action: ['flood', 'blow', 'shut'], group: ['all', 'fwd', 'aft'] },
  trim: { litres: 'number' },
  compensate: { litres: 'number' },
  autopilot: { axis: ['all', 'depth', 'heading', 'speed'], on: 'boolean' },
  adjustDepth: { deltaMetres: 'number' },
  adjustHeading: { deltaDegrees: 'number' },
  holdCourse: {},
  dive: {},
  surface: {},
  periscope: { up: 'boolean' },
  snorkel: { up: 'boolean' },
  diesel: { on: 'boolean' },
  bridge: { manned: 'boolean' },
  reportBearing: { bearing: 'number' },
  ping: {},
  doors: { shut: 'boolean' },
  drain: { compartment: { nullable: SUBMARINE.compartments.map((c) => c.id) } },
  radarMast: { up: 'boolean' },
  radar: { on: 'boolean' },
  crew: { system: [...CREW_SYSTEMS, 'all'], crew: 'boolean' },
};

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function fieldOk(f: Field, v: unknown): boolean {
  if (f === 'number') return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e6;
  if (f === 'boolean') return typeof v === 'boolean';
  if (Array.isArray(f)) return typeof v === 'string' && f.includes(v);
  const { nullable } = f as { nullable: readonly string[] };
  return v === null || (typeof v === 'string' && nullable.includes(v));
}

/** An order from outside, checked field by field (no other fields), or null. */
export function parseOrder(x: unknown): Order | null {
  if (!isObject(x) || typeof x.kind !== 'string' || !Object.hasOwn(ORDER_FIELDS, x.kind)) return null;
  const fields = ORDER_FIELDS[x.kind as OrderKind];
  const names = new Set<string>(['kind']);
  for (const [key, f] of Object.entries(fields)) {
    const optional = key.endsWith('?');
    const name = optional ? key.slice(0, -1) : key;
    names.add(name);
    if (!(name in x)) {
      if (optional) continue;
      return null;
    }
    if (!fieldOk(f, x[name])) return null;
  }
  for (const k of Object.keys(x)) if (!names.has(k)) return null;
  return x as unknown as Order;
}

const CONDITIONS_IDS: readonly ConditionsId[] = ['day', 'dusk', 'night', 'fog'];

/** An environment from outside, or null. */
export function parseEnvironment(x: unknown): Environment | null {
  if (!isObject(x) || Object.keys(x).length !== 3) return null;
  const { area, sea, conditions } = x;
  if (typeof area !== 'string' || !Object.hasOwn(AREAS, area)) return null;
  if (typeof sea !== 'string' || !Object.hasOwn(SEA_STATES, sea)) return null;
  if (typeof conditions !== 'string' || !(CONDITIONS_IDS as readonly string[]).includes(conditions)) return null;
  return { area: area as AreaId, sea: sea as SeaStateId, conditions: conditions as ConditionsId };
}

const VIEW_NUMBERS = ['bridgeYaw', 'bridgePitch', 'periscopeBearing', 'zoom', 'station', 'controlYaw', 'controlPitch', 'controlX', 'controlY', 'controlZ', 'cutYaw', 'cutPitch', 'cutZoom', 'cutPan', 'orbitYaw', 'orbitPitch', 'orbitDist'] as const;

/** A view from outside, or null: exactly the fields of `ViewInfo`, the numbers finite. */
export function parseView(x: unknown): ViewInfo | null {
  if (!isObject(x) || Object.keys(x).length !== VIEW_NUMBERS.length + 2) return null;
  if (typeof x.mode !== 'string' || !(VIEW_MODES as readonly string[]).includes(x.mode)) return null;
  if (x.cutPlan !== 'side' && x.cutPlan !== 'top' && x.cutPlan !== 'clear') return null;
  for (const k of VIEW_NUMBERS) if (!fieldOk('number', x[k])) return null;
  return x as unknown as ViewInfo;
}

/**
 * A shared screen's code: six letters and digits that are not easily mistaken for one another. It is all that
 * keeps others off the screen (a phone may be on any network), so it is long enough that guessing at the
 * server's pace (`pairsPerMin`) gets nowhere.
 */
export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 6;
const CODE_RE = new RegExp(`^[${CODE_CHARS}]{${CODE_LENGTH}}$`);

/** A code as a person typed or scanned it (any case, spaces round it), or null. */
export function parseCode(x: unknown): string | null {
  if (typeof x !== 'string') return null;
  const c = x.trim().toUpperCase();
  return CODE_RE.test(c) ? c : null;
}

/** A message from a client, checked, or null (the server answers with an error). */
export function parseClientMessage(text: string): ClientMessage | null {
  let x: unknown;
  try {
    x = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObject(x) || typeof x.type !== 'string') return null;
  const keys = Object.keys(x).length;
  switch (x.type) {
    case 'hello':
      if (typeof x.version !== 'number' || !Number.isInteger(x.version)) return null;
      if (x.key !== undefined && (typeof x.key !== 'string' || x.key.length > 64)) return null;
      return keys <= 3 ? { type: 'hello', version: x.version, ...(typeof x.key === 'string' ? { key: x.key } : {}) } : null;
    case 'join':
    case 'leave':
    case 'unpair':
      return keys === 1 ? { type: x.type } : null;
    case 'screen':
      return keys === 2 && typeof x.version === 'number' && Number.isInteger(x.version) ? { type: 'screen', version: x.version } : null;
    case 'pair': {
      const code = keys === 2 ? parseCode(x.code) : null;
      return code ? { type: 'pair', code } : null;
    }
    case 'view': {
      const view = keys === 2 ? parseView(x.view) : null;
      return view ? { type: 'view', view } : null;
    }
    case 'order': {
      if (keys !== 3 || typeof x.seq !== 'number' || !Number.isSafeInteger(x.seq) || x.seq < 0) return null;
      const order = parseOrder(x.order);
      return order ? { type: 'order', seq: x.seq, order } : null;
    }
    case 'propose': {
      const env = keys === 2 ? parseEnvironment(x.env) : null;
      return env ? { type: 'propose', env } : null;
    }
    case 'answer':
      return keys === 2 && typeof x.yes === 'boolean' ? { type: 'answer', yes: x.yes } : null;
    case 'expert':
      return keys === 2 && typeof x.on === 'boolean' ? { type: 'expert', on: x.on } : null;
    default:
      return null;
  }
}
