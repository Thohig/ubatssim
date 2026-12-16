/**
 * The situations the long tests play: the game's former scenarios, kept as
 * test data. A starting condition, objectives that must be met in order
 * (each optionally held for some time) and failure conditions. The runner
 * checks them against telemetry, so it is deterministic and needs no UI.
 * The game itself has only free play.
 */
import { ENVIRONMENT } from '../src/sim/config/environment';
import { AREAS } from '../src/sim/config/areas';
import { canyonAt } from '../src/sim/terrain';
import { Simulation, type InitialConditions, type Telemetry } from '../src/sim/simulation';
import { Controller } from '../src/control/controller';
import { CREW_NAME, CREW_SYSTEMS, type CrewLocks } from '../src/control/crew';
import { AREA_INFO, freighter, type ConditionsId } from '../src/control/areas';
import type { VesselDef } from '../src/sim/vessel';
import type { CreatureDef } from '../src/sim/life';

const G = ENVIRONMENT.g;
const KN = 1852 / 3600;

export interface Objective {
  /** Short goal (logged when met). */
  text: string;
  check: (t: Telemetry, c: Controller) => boolean;
  /** Seconds the condition must hold continuously. */
  holdSeconds?: number;
}

export interface Scenario {
  id: string;
  title: string;
  description: string;
  initial: InitialConditions;
  /**
   * Systems fixed for this scenario (true = the crew, false = the player);
   * the player chooses the rest. Every game starts with the crew handling
   * all unlocked systems.
   */
  locks?: CrewLocks;
  objectives: Objective[];
  /** Returns a failure message, or null while the scenario is still alive. */
  failure?: (t: Telemetry, c: Controller) => string | null;
  /** Optional overall time limit [s]. */
  timeLimit?: number;
  /** Optional target position [north, east] in metres, shown as a buoy. */
  waypoint?: [number, number];
  /** Light and visibility (default: day). The sea area is `initial.area` and the sea state `initial.sea`. */
  conditions?: ConditionsId;
  /** Other vessels in the scenario (default: none; free play has the area's traffic). */
  traffic?: VesselDef[];
  /** Whales and fish schools (default: none). */
  life?: CreatureDef[];
  /** Called once after the traffic is added. */
  setup?: (c: Controller) => void;
}

/** Water inside the hull [m^3] at which the boat is lost (it can no longer be kept up). */
export const FLOODED = 120;

/** Distance [m] and true bearing [deg] from the boat to the scenario waypoint. */
export function waypointInfo(t: Telemetry, wp: [number, number]): { distance: number; bearing: number } {
  const dn = wp[0] - t.position[0];
  const de = wp[1] - t.position[1];
  const bearing = ((Math.atan2(de, dn) * 180) / Math.PI + 360) % 360;
  return { distance: Math.hypot(dn, de), bearing };
}

const mbt = (t: Telemetry) => t.tanks.filter((x) => x.kind === 'mainBallast');

const DEG = Math.PI / 180;

/** True bearing [deg] from a position to a point. */
const bearingTo = (from: [number, number], to: [number, number]) =>
  (((Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI) + 360) % 360;

/** Smallest difference between two bearings [deg]. */
const bearingDiff = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

const lighthouse = (area: keyof typeof AREA_INFO, name: string): [number, number] =>
  AREA_INFO[area].lighthouses.find((l) => l.name === name)!.position;

const WEST_LIGHT = lighthouse('westCoast', 'Västra fyren');
const SOUTH_LIGHT = lighthouse('westCoast', 'Södra fyren');
/** Most time the periscope may show above the water in one go [s]. */
export const PERISCOPE_EXPOSURE_LIMIT = 60;
const FJORD_BUOY: [number, number] = [2400, 120];
/** "Back": the boat starts heading north; the buoy is straight astern. */
const ASTERN_START: [number, number] = [0, -3000];
const ASTERN_BUOY: [number, number] = [-450, -3000];
/** Most the heading may differ from north in "Back" [deg]. */
const ASTERN_MAX_YAW = 45;
/** "Sväva": most speed through the water [m/s] (1 knot). */
const HOVER_FAIL_SPEED = 1 * KN;
/** The freighter in "Fartyget": northbound west of the boat. */
const RECCE_SHIP = freighter('skagerack', 'M/S Skagerack', [[-2500, -1500], [6000, -1500]]);
/** "Kanjonen": the canyon's centre where the boat starts and where the buoy is (sim/terrain.ts). */
const CANYON_START = 800;
const CANYON_END = 4200;
const SHELF_TERRAIN = AREAS.shelf.terrain;
const canyonCentre = (east: number): [number, number] => [canyonAt(east, SHELF_TERRAIN.params)!.centre, east];
export const SCENARIOS: Scenario[] = [
  {
    id: 'first-dive',
    title: 'Första dykningen',
    description: 'Guidad övning: klara bryggan, fyll huvudballasten, dyk till 30 m, trimma ubåten neutral och gå sedan till ytläge igen.',
    initial: {},
    objectives: [
      {
        text: 'Klara bryggan',
        check: (_t, c) => !c.bridgeManned,
      },
      {
        text: 'Öppna ventilerna till huvudballasten',
        check: (t) => mbt(t).every((x) => x.ventOpen || x.fill > 0.95),
      },
      {
        text: 'Gå framåt med minst 3 knop',
        check: (t) => t.u > 3 * KN,
      },
      {
        text: 'Dyk till 30 meter och håll djupet',
        check: (t) => Math.abs(t.depth - 30) < 2,
        holdSeconds: 10,
      },
      {
        text: 'Trimma ubåten neutral (±300 kg)',
        check: (t) => Math.abs(t.netBuoyancy / G) < 300 && t.compRemaining === 0,
        holdSeconds: 5,
      },
      {
        text: 'Gå till ytläge',
        // Air blown at depth expands and partly escapes on the way up, so some water remains when surfaced.
        check: (t) => t.depth < 3 && mbt(t).every((x) => x.fill < 0.4),
        holdSeconds: 5,
      },
    ],
    failure: (t) => (t.depth > 150 ? 'Ubåten gick för djupt (150 m).' : null),
  },
  {
    id: 'trim-drill',
    title: 'Trimövning',
    description: 'Håll 50 m (±2 m) i tre minuter utan djupautopilot. Ubåten är lite tung från start, så den behöver kompenseras.',
    initial: { depth: 50, speed: 4 * KN, tankFills: { comp: 0.54 } },
    locks: { depth: false, trim: false },
    objectives: [
      {
        text: 'Håll 50 m ±2 m i 3 minuter',
        check: (t) => Math.abs(t.depth - 50) < 2,
        holdSeconds: 180,
      },
    ],
    failure: (t) => (Math.abs(t.depth - 50) > 15 ? 'Djupet avvek mer än 15 m från 50 m.' : null),
  },
  {
    id: 'thermocline',
    title: 'Språngskiktet',
    description: 'Dyk genom språngskiktet till 90 m. Under det är vattnet tätare och ubåten blir lättare. Håll 90 m ±3 m i en minut.',
    initial: { depth: 25, speed: 6 * KN, designTrim: true },
    objectives: [
      {
        text: 'Dyk till 90 m',
        check: (t) => t.depth > 85,
      },
      {
        text: 'Håll 90 m ±3 m i en minut med neutral trim (±300 kg)',
        check: (t) => Math.abs(t.depth - 90) < 3 && Math.abs(t.netBuoyancy / G) < 300,
        holdSeconds: 60,
      },
    ],
    failure: (t) => (t.depth > 250 ? 'Ubåten gick för djupt (250 m).' : null),
  },
  {
    id: 'hover',
    title: 'Sväva',
    description: 'Gå från 30 m ned till 80 m, under språngskiktet, utan fart: propellern får inte gå över 1 knop. Bara kompenseringen ändrar djupet. Håll sedan 80 m i två minuter.',
    initial: { depth: 30, speed: 0, neutral: true },
    objectives: [
      {
        text: 'Gå ned till 80 m utan fart',
        check: (t) => t.depth > 78,
      },
      {
        text: 'Håll 80 m ±2 m i två minuter',
        check: (t) => Math.abs(t.depth - 80) < 2,
        holdSeconds: 120,
      },
    ],
    failure: (t) =>
      Math.abs(t.u) > HOVER_FAIL_SPEED ? 'Farten gick över 1 knop. Propellern hördes.' : t.depth > 150 ? 'Ubåten sjönk för djupt (150 m).' : null,
    timeLimit: 1800,
  },
  {
    id: 'astern',
    title: 'Back',
    description: `Ett nät spärrar vägen framåt. Backa ubåten 450 m till den gula bojen rakt akterut och stanna vid den, på 30 m djup. Ubåten får inte vända: kursen ska hållas inom ${ASTERN_MAX_YAW}° från 000.`,
    initial: { depth: 30, speed: 3 * KN, neutral: true, north: ASTERN_START[0], east: ASTERN_START[1], heading: 0 },
    waypoint: ASTERN_BUOY,
    objectives: [
      {
        text: 'Slå back',
        check: (t) => t.u < -0.5 * KN,
      },
      {
        text: 'Backa till den gula bojen',
        check: (t) => waypointInfo(t, ASTERN_BUOY).distance < 60,
      },
      {
        text: 'Stanna vid bojen',
        check: (t) => Math.abs(t.u) < 0.3 * KN && waypointInfo(t, ASTERN_BUOY).distance < 100,
        holdSeconds: 5,
      },
    ],
    failure: (t) => {
      const yaw = Math.abs(((((t.heading * 180) / Math.PI) % 360) + 540) % 360 - 180);
      if (yaw > ASTERN_MAX_YAW) return 'Ubåten vände. Uppdraget var att backa.';
      if (t.depth < 15 || t.depth > 60) return 'Djupet avvek för mycket (15–60 m).';
      return null;
    },
    timeLimit: 1200,
  },
  {
    id: 'sound-transit',
    title: 'Genom sundet',
    description: 'Ta ubåten i ytläge norrut genom ett smalt sund i skärgården till den gula bojen, utan att gå på grund. Håll koll på ekolodet (Under köl).',
    initial: { east: 2560, heading: (20 * Math.PI) / 180 },
    waypoint: [1200, 2848],
    objectives: [
      {
        text: 'Gå genom sundet till den gula bojen',
        check: (t) => waypointInfo(t, [1200, 2848]).distance < 60,
      },
    ],
  },
  {
    id: 'emergency-blow',
    title: 'Nödblåsning',
    description: 'Kompenseringstanken har vattenfyllts på 200 m och ubåten är flera ton för tung. Ta dig till ytan innan den når krossdjupet 300 m.',
    initial: { depth: 200, speed: 4 * KN, tankFills: { comp: 1 }, east: -3000 },
    locks: { safetyNet: false },
    objectives: [
      {
        text: 'Nå ytan',
        check: (t) => t.depth < 10,
      },
    ],
    failure: (t) => (t.depth > 300 ? 'Ubåten nådde krossdjupet 300 m.' : null),
    timeLimit: 600,
  },
  {
    id: 'periscope-recce',
    title: 'Periskopspaning',
    description: `Gå på periskopdjup, hissa periskopet och ta ut bäringen till Västra fyren (vitt torn med rött band på en ö i nordost). Periskopet får inte synas mer än ${PERISCOPE_EXPOSURE_LIMIT} s i taget.`,
    initial: { depth: 13, speed: 4 * KN, neutral: true, east: 700, heading: 60 * DEG },
    objectives: [
      {
        text: 'Hissa periskopet',
        check: (t) => t.periscope > 0.99 && t.periscopeHeadDepth < 0,
      },
      {
        text: 'Rapportera bäringen till Västra fyren (±3°)',
        check: (_t, c) => {
          const r = c.lastBearing;
          return r !== null && r.lookout && bearingDiff(r.bearing, bearingTo(r.position, WEST_LIGHT)) <= 3;
        },
      },
      {
        text: 'Sänk periskopet',
        check: (t) => t.periscope < 0.01,
      },
    ],
    failure: (t, c) =>
      c.periscopeExposure > PERISCOPE_EXPOSURE_LIMIT
        ? `Periskopet var uppe i mer än ${PERISCOPE_EXPOSURE_LIMIT} s och upptäcktes.`
        : t.depth < 8
          ? 'Ubåten bröt ytan och upptäcktes.'
          : null,
    timeLimit: 900,
  },
  {
    id: 'ship-recce',
    title: 'Fartyget',
    description: `Ett lastfartyg, M/S Skagerack, går norrut väster om dig. Hissa periskopet, ta ut bäringen till fartyget (±3°) och sänk periskopet igen. Periskopet får inte synas mer än ${PERISCOPE_EXPOSURE_LIMIT} s i taget, och kom inte i vägen för fartyget.`,
    initial: { depth: 13, speed: 3 * KN, neutral: true, east: -800, heading: 330 * DEG },
    traffic: [RECCE_SHIP],
    objectives: [
      {
        text: 'Hissa periskopet',
        check: (t) => t.periscope > 0.99 && t.periscopeHeadDepth < 0,
      },
      {
        text: 'Rapportera bäringen till M/S Skagerack (±3°)',
        check: (_t, c) => {
          const r = c.lastBearing;
          const truth = r?.contacts[RECCE_SHIP.id];
          return r !== null && r.lookout && truth !== undefined && bearingDiff(r.bearing, truth) <= 3;
        },
      },
      {
        text: 'Sänk periskopet',
        check: (t) => t.periscope < 0.01,
      },
    ],
    failure: (t, c) =>
      c.periscopeExposure > PERISCOPE_EXPOSURE_LIMIT
        ? `Periskopet var uppe i mer än ${PERISCOPE_EXPOSURE_LIMIT} s och upptäcktes.`
        : t.depth < 8
          ? 'Ubåten bröt ytan och upptäcktes.'
          : null,
    timeLimit: 900,
  },
  {
    id: 'halocline',
    title: 'Saltsprånget',
    description: 'Östersjön: dyk genom saltsprångskiktet (60–80 m) till 90 m. Under det är vattnet saltare och tätare, och ubåten blir flera ton lättare. Håll 90 m ±3 m i en minut med högst 1 ton över- eller undervikt.',
    initial: { area: 'baltic', depth: 40, speed: 5 * KN, neutral: true, east: -2500 },
    objectives: [
      {
        text: 'Dyk till 90 m',
        check: (t) => t.depth > 86,
      },
      {
        text: 'Håll 90 m ±3 m i en minut, neutral inom ±1 000 kg',
        check: (t) => Math.abs(t.depth - 90) < 3 && Math.abs(t.netBuoyancy / G) < 1000,
        holdSeconds: 60,
      },
    ],
    failure: (t) => (t.depth > 110 ? 'Ubåten gick för djupt (110 m).' : null),
    timeLimit: 2400,
  },
  {
    id: 'fjord-entry',
    title: 'Fjordinloppet',
    description: 'Ta dig i undervattensläge in i fjorden till den gula bojen, 2,4 km innanför mynningen. Tröskeln vid mynningen är bara 55 m djup och fjorden slingrar sig mellan branta berg. Gå inte grundare än 15 m.',
    initial: { area: 'fjord', depth: 30, speed: 5 * KN, neutral: true, north: -2200, east: 0 },
    waypoint: FJORD_BUOY,
    objectives: [
      {
        text: 'Passera tröskeln',
        check: (t) => t.position[0] > 350,
      },
      {
        text: 'Gå till den gula bojen',
        check: (t) => waypointInfo(t, FJORD_BUOY).distance < 120,
      },
    ],
    failure: (t) => (t.depth < 15 ? 'Ubåten gick grundare än 15 m och kunde ses från land.' : null),
    timeLimit: 2400,
  },
  {
    id: 'night-light',
    title: 'Fyrljuset',
    description: 'Det är natt. Gå i ytläge österut mot Södra fyren (rött sken var 3:e sekund) tills du är 700 m från den. Se ut från bryggan (V) och håll koll på "Under köl".',
    conditions: 'night',
    initial: { north: -800, east: 0, heading: 90 * DEG },
    objectives: [
      {
        text: 'Gå mot Södra fyren tills den är 700 m bort',
        check: (t) => waypointInfo(t, SOUTH_LIGHT).distance < 700,
      },
    ],
    timeLimit: 1500,
  },
  {
    id: 'snorkel',
    title: 'Snorkling',
    description: 'Batteriet är nere på 25 %. Gå upp på periskopdjup, hissa snorkeln och ladda batteriet till 28 % med dieslarna. Bryt inte ytan.',
    initial: { area: 'atlantic', depth: 40, speed: 4 * KN, neutral: true, battery: 0.25 },
    objectives: [
      {
        text: 'Gå upp på periskopdjup',
        check: (t) => t.depth < 15,
        holdSeconds: 10,
      },
      {
        text: 'Hissa snorkeln',
        check: (t) => t.snorkel > 0.99 && t.inductionAir,
      },
      {
        text: 'Ladda batteriet till 28 %',
        check: (t) => t.battery >= 0.28,
      },
      {
        text: 'Sänk snorkeln',
        check: (t) => t.snorkel < 0.01,
      },
    ],
    failure: (t) => (t.depth < 8 ? 'Ubåten bröt ytan och upptäcktes.' : t.battery <= 0 ? 'Batteriet tog slut.' : null),
    timeLimit: 2400,
  },
  {
    id: 'leak',
    title: 'Läckan',
    description: 'En rörgenomföring i maskinrummet har sprungit läck på 120 m. Gå upp så att länspumpen hinner med, medan besättningen tätar läckan, och länsa maskinrummet. Krossdjupet är 300 m.',
    initial: { area: 'atlantic', depth: 120, speed: 4 * KN, neutral: true, leaks: { engine: 2e-3 } },
    objectives: [
      {
        text: 'Gå upp till 40 m eller grundare',
        check: (t) => t.depth <= 40,
      },
      {
        text: 'Läckan tätad och maskinrummet länsat',
        check: (t) => t.compartments.every((x) => x.water === 0 && x.holeArea === 0),
      },
    ],
    failure: (t) => (t.depth > 300 ? 'Ubåten nådde krossdjupet 300 m.' : null),
    timeLimit: 1500,
  },
  {
    id: 'canyon',
    title: 'Kanjonen',
    description:
      'Eggakanten. Ta dig neddykt genom en undervattenskanjon upp till bojen vid dess början. Väggarna är branta och kanjonen slingrar sig: håll dig nere i den.',
    initial: { area: 'shelf', north: canyonCentre(CANYON_START)[0], east: CANYON_START, depth: 220, speed: 5 * KN, neutral: true, heading: 90 * DEG },
    waypoint: canyonCentre(CANYON_END),
    objectives: [
      {
        text: 'Följ kanjonen till bojen',
        check: (t) => waypointInfo(t, canyonCentre(CANYON_END)).distance < 250,
      },
    ],
    failure: (t) => (t.depth > 300 ? 'Ubåten nådde krossdjupet 300 m.' : t.depth < 8 ? 'Ubåten bröt ytan.' : null),
    timeLimit: 2400,
  },
];

export type ScenarioStatus = 'running' | 'completed' | 'failed';

export interface ScenarioProgress {
  status: ScenarioStatus;
  index: number;
  total: number;
  objective: Objective | null;
  /** Seconds held so far for the current objective. */
  held: number;
  message: string | null;
  /** Sim time when completed or failed. */
  endTime: number | null;
}

/** Evaluates a scenario against the controller's simulation. Call `update()` after each sim step. */
export class ScenarioRunner {
  private index = 0;
  private heldSince: number | null = null;
  status: ScenarioStatus = 'running';
  message: string | null = null;
  endTime: number | null = null;
  private listeners: ((p: ScenarioProgress) => void)[] = [];

  constructor(
    readonly scenario: Scenario,
    readonly ctrl: Controller,
  ) {
    ctrl.options.locks = { ...scenario.locks };
    ctrl.world.night = scenario.conditions === 'night' || scenario.conditions === 'dusk';
    ctrl.world.add(scenario.traffic ?? []);
    ctrl.world.addLife(scenario.life ?? []);
    scenario.setup?.(ctrl);
  }

  onChange(fn: (p: ScenarioProgress) => void): void {
    this.listeners.push(fn);
  }

  get progress(): ScenarioProgress {
    const t = this.ctrl.sim.t;
    return {
      status: this.status,
      index: this.index,
      total: this.scenario.objectives.length,
      objective: this.scenario.objectives[this.index] ?? null,
      held: this.heldSince === null ? 0 : t - this.heldSince,
      message: this.message,
      endTime: this.endTime,
    };
  }

  private tick = 0;

  /** Call after every simulation step; objectives are evaluated every 10th step (10 Hz). */
  update(): void {
    if (this.status !== 'running') return;
    if (this.tick++ % 10 !== 0) return;
    const c = this.ctrl;
    const t = c.sim.telemetry();
    const fail =
      (t.grounded ? 'Ubåten gick på grund.' : null) ??
      (c.collidedWith ? `Ubåten kolliderade med ${c.collidedWith}.` : null) ??
      (t.hullCollapsed ? 'Skrovet kollapsade under krossdjupet.' : null) ??
      (c.sim.systems.flooding.water > FLOODED ? 'Ubåten tog in för mycket vatten och sjönk.' : null) ??
      this.scenario.failure?.(t, c) ??
      null;
    if (fail || (this.scenario.timeLimit !== undefined && t.t > this.scenario.timeLimit)) {
      this.finish('failed', fail ?? 'Tiden tog slut.');
      return;
    }
    const obj = this.scenario.objectives[this.index];
    if (!obj) return;
    if (obj.check(t, c)) {
      if (this.heldSince === null) this.heldSince = t.t;
      if (t.t - this.heldSince >= (obj.holdSeconds ?? 0)) {
        this.index++;
        this.heldSince = null;
        if (this.index >= this.scenario.objectives.length) {
          this.finish('completed', `Uppdraget slutfört på ${Math.round(t.t)} s.`);
          return;
        }
        c.addLog(`Mål klart: ${obj.text}`, 'info');
        this.emit();
      }
    } else if (this.heldSince !== null) {
      this.heldSince = null;
    }
  }

  private finish(status: ScenarioStatus, message: string): void {
    this.status = status;
    this.message = message;
    this.endTime = this.ctrl.sim.t;
    this.ctrl.addLog(message, status === 'completed' ? 'info' : 'error');
    this.emit();
  }

  private emit(): void {
    const p = this.progress;
    for (const fn of this.listeners) fn(p);
  }
}

/** "Du sköter djup och trim själv. Utan skyddsnät": the locks, as the game logged them. */
function lockText(locks: CrewLocks | undefined): string[] {
  if (!locks) return [];
  const self = CREW_SYSTEMS.filter((x) => x !== 'safetyNet' && locks[x] === false).map((x) => CREW_NAME[x].toLowerCase());
  const parts: string[] = [];
  if (self.length) parts.push(`Du sköter ${self.join(' och ')} själv`);
  if (locks.safetyNet === false) parts.push('Utan skyddsnät');
  return parts;
}

/**
 * A scenario set up as the game did when it had them (the log lines too, so
 * the determinism test's hashes stay the same): the simulation, the
 * controller with the scenario's world, the crew on everything not locked.
 */
export class ScenarioSession {
  readonly sim: Simulation;
  readonly ctrl: Controller;
  readonly runner: ScenarioRunner;

  constructor(readonly scenario: Scenario) {
    this.sim = new Simulation(scenario.initial);
    this.ctrl = new Controller(this.sim);
    this.ctrl.world.night = scenario.conditions === 'night' || scenario.conditions === 'dusk';
    this.runner = new ScenarioRunner(scenario, this.ctrl);
    this.ctrl.crewTakesAll();
    this.ctrl.addLog(`Scenario: ${scenario.title}. ${scenario.description}`, 'info');
    const self = lockText(scenario.locks);
    if (self.length) this.ctrl.addLog(`${self.join('. ')}.`, 'info');
  }

  step(): void {
    this.ctrl.step();
    this.runner.update();
  }
}
