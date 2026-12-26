/**
 * Who handles each of the boat's systems: the crew or the player. There is
 * one game; every game starts with the crew handling everything, and the
 * player takes over (and hands back) whatever they want, at any time.
 *
 *   depth, heading, speed – the crew = the autopilot for that axis holds the
 *       player's target (depth, course, telegraph); the player = planes,
 *       rudder or shaft speed by hand. These are the controller's `ap` flags.
 *   ballast   – the crew clears the bridge, dives on a depth target and blows
 *               for the surface; the player floods, blows and shuts the tanks.
 *   trim      – the trim assistant compensates and trims; or the player does.
 *   charging  – the crew runs the diesels whenever they can get air (surfaced
 *               or snorkelling) and the battery needs it; or the player
 *               starts and stops them. Raising the snorkel is always the player's call.
 *   safetyNet – emergency blow near crush depth, depth limit over the sea bed
 *               and the keel warning; or none.
 *
 * Changes are `crew` orders (queued, acknowledged, refused by a scenario's
 * locks). Manual orders take a system over implicitly (a rudder order takes
 * the heading, a trim order the trim), see `ORDERS` in orderRegistry.ts.
 */
import { T } from '../i18n/mark';

export type CrewSystem = 'depth' | 'heading' | 'speed' | 'ballast' | 'trim' | 'charging' | 'safetyNet';

export const CREW_SYSTEMS: readonly CrewSystem[] = ['depth', 'heading', 'speed', 'ballast', 'trim', 'charging', 'safetyNet'];

/**
 * The manoeuvre: what the crew always handles unless the player is in expert mode (`Controller.options.expert`).
 * The player gives speed, course and depth; the crew chooses how (conn.ts).
 */
export const MANOEUVRE_SYSTEMS: readonly CrewSystem[] = ['depth', 'heading', 'speed', 'ballast', 'trim', 'safetyNet'];

/** Refusal of a hand order outside expert mode. */
export const EXPERT_TEXT = T`Besättningen sköter manövern. Slå på Expertläge under ☰ → Besättning för att styra själv.`;

/** Systems that are an autopilot axis (crew = autopilot on). */
export const AXES = ['depth', 'heading', 'speed'] as const;
export type Axis = (typeof AXES)[number];
export const isAxis = (s: CrewSystem): s is Axis => (AXES as readonly string[]).includes(s);

/** Who handles each system: true = the crew. */
export type CrewDuties = Record<CrewSystem, boolean>;

/** A scenario's fixed choices: true = the crew must handle it, false = the player must. */
export type CrewLocks = Partial<Record<CrewSystem, boolean>>;

/** Names in the interface. */
export const CREW_NAME: Record<CrewSystem, string> = {
  depth: T`Djup`,
  heading: T`Kurs`,
  speed: T`Fart`,
  ballast: T`Ballast och brygga`,
  trim: T`Trim`,
  charging: T`Laddning`,
  safetyNet: T`Skyddsnät`,
};

/** Who does the work, in a sentence: [crew handles it, the player handles it]. */
export const CREW_ROLE: Record<CrewSystem, [string, string]> = {
  depth: [T`Djupstyraren håller djupmålet (Auto).`, T`Du styr djuprodret (Hand).`],
  heading: [T`Rorsmannen håller kursmålet (Auto).`, T`Du styr rodret (Hand).`],
  speed: [T`Maskinen följer telegrafen.`, T`Du styr propellervarvet. Telegrafen lämnar farten till besättningen.`],
  ballast: [T`Fyller och blåser huvudballasten efter djupmålet och klarar bryggan vid dykning.`, T`Du fyller, blåser och stänger huvudballasten och klarar bryggan.`],
  trim: [T`Trimassistenten kompenserar och trimmar.`, T`Du kompenserar och trimmar.`],
  charging: [T`Maskinisten startar dieslarna och laddar batteriet när snorkeln är uppe eller ubåten ligger i ytläge.`, T`Du startar och stoppar dieslarna.`],
  safetyNet: [T`Nödblåsning nära krossdjupet och vid läckage, djupgräns över botten och varning för grunt vatten.`, T`Inget skyddsnät.`],
};

/** Why a locked system cannot change: [the crew must handle it, the player must]. */
export const LOCK_TEXT: Record<CrewSystem, [string, string]> = {
  depth: [T`Här håller djupstyraren djupet.`, T`Här styr du djupet själv med djuprodret (Hand).`],
  heading: [T`Här håller rorsmannen kursen.`, T`Här styr du kursen själv med rodret (Hand).`],
  speed: [T`Här följer maskinen telegrafen.`, T`Här styr du varvtalet själv.`],
  ballast: [T`Här sköter besättningen ballasten.`, T`Här sköter du ballasten själv.`],
  trim: [T`Här sköter trimassistenten trimmet.`, T`Här trimmar du själv.`],
  charging: [T`Här sköter maskinisten laddningen.`, T`Här startar och stoppar du dieslarna själv.`],
  safetyNet: [T`Här är skyddsnätet alltid på.`, T`Här finns inget skyddsnät.`],
};

/** In a list: "trimmet", "ballasten och bryggan" … (what the player handled). */
export const CREW_NOUN: Record<CrewSystem, string> = {
  depth: T`djupet`,
  heading: T`kursen`,
  speed: T`farten`,
  ballast: T`ballasten`,
  trim: T`trimmet`,
  charging: T`laddningen`,
  safetyNet: T`utan skyddsnät`,
};

/** Swedish list: "a, b och c". */
export function swedishList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} och ${items[items.length - 1]!}`;
}

/** Periscope depth (CO depth, keel ~16 m): "Dyk" goes here when no deeper target is set [m]. */
export const PERISCOPE_DEPTH = 13;

/** The screen controls' depth scale goes this deep [m] (crush depth). */
export const HELM_MAX_DEPTH = 300;

/**
 * Deepest target the crew takes with the safety net on [m]: just above where the safety net blows
 * (85 % of the 300 m crush depth, 255 m in trimAssist.ts). A deeper target used to be taken, and the
 * safety net then blew to the surface, heard far off.
 */
export const MAX_DIVE_DEPTH = 250;
/** Said when the safety net holds a depth target to `MAX_DIVE_DEPTH`. */
export const MAX_DIVE_TEXT = T`Största dykdjup är ${MAX_DIVE_DEPTH} m med skyddsnätet på: besättningen går dit.`;

/** One position of the engine-order telegraph. */
export interface TelegraphBell {
  /** Speed through the water [knots]; negative = astern. */
  knots: number;
  label: string;
  /** Spoken/accessible name, e.g. "Halv back". */
  name: string;
}

/**
 * The engine-order telegraph, astern to ahead. Full ahead is the top speed
 * (an order a little beyond it, so the shaft runs at full power). Astern
 * matches "back sakta|halv|full"; full astern is likewise the top speed astern
 * and the speed autopilot's limit.
 */
export const TELEGRAPH: readonly TelegraphBell[] = [
  /** The top speed astern (~6.5 knots at 108 rpm): full power astern. */
  { knots: -7, label: T`Full`, name: T`Full back` },
  { knots: -4, label: T`Halv`, name: T`Halv back` },
  { knots: -2, label: T`Sakta`, name: T`Sakta back` },
  { knots: 0, label: T`Stopp`, name: T`Stopp` },
  { knots: 4, label: T`Sakta`, name: T`Sakta fram` },
  { knots: 8, label: T`Halv`, name: T`Halv fram` },
  /** Cruising speed under water: the step from 8 to 19 knots was too large. */
  { knots: 12, label: T`Marsch`, name: T`Marschfart` },
  /** The top speed (~18.9 knots at 240 rpm submerged in salt water, ~11.4 on the surface): full power. */
  { knots: 19, label: T`Full`, name: T`Full fram` },
];

/**
 * The next telegraph position from a speed [knots] in direction `dir`
 * (+1 ahead, −1 astern): the nearest bell strictly beyond the speed, or the
 * end bell. A speed between two bells moves to the neighbour in that direction.
 */
export function telegraphStep(current: number, dir: 1 | -1): number {
  const eps = 1e-6;
  if (dir > 0) return TELEGRAPH.find((b) => b.knots > current + eps)?.knots ?? TELEGRAPH[TELEGRAPH.length - 1]!.knots;
  return [...TELEGRAPH].reverse().find((b) => b.knots < current - eps)?.knots ?? TELEGRAPH[0]!.knots;
}
