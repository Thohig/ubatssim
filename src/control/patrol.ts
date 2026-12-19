/**
 * The world as it goes on. Deterministic, once a second, driven
 * by the game session (no DOM):
 *
 *  - the clock goes round (day, dusk, night, dawn; fog stays), which moves
 *    the scattering layer and the herring (`World.night`) and the light.
 *  - new civil traffic comes in on the area's lanes now and then.
 *  - the depot ship lies at anchor at the buoy.
 *
 * There is no end and no tally: the game goes on until the player leaves or the boat is lost.
 */
import { T } from '../i18n/mark';
import type { AreaId } from '../sim/config/areas';
import { DT } from '../sim/simulation';
import type { VesselDef } from '../sim/vessel';
import type { World } from '../sim/world';
import { AREA_INFO, freighter, type ConditionsId } from './areas';

const KN = 1852 / 3600;

export const PATROL = {
  /** A new civil ship every this many seconds, at most `trafficMax`. */
  trafficEvery: 1200,
  trafficMax: 3,
  /** The day [s]: day, dusk, night, dawn. */
  clock: { day: 7200, dusk: 1200, night: 7200 },
};

/** The light `t` seconds after a game started at `start` (fog does not change). */
export function conditionsAt(start: ConditionsId, t: number): ConditionsId {
  if (start === 'fog') return 'fog';
  const { day, dusk, night } = PATROL.clock;
  const phases: [ConditionsId, number][] = [['day', day], ['dusk', dusk], ['night', night], ['dusk', dusk]];
  const startAt = start === 'day' ? 0 : start === 'dusk' ? day : day + dusk;
  let x = (startAt + t) % (2 * dusk + day + night);
  for (const [c, len] of phases) {
    if (x < len) return c;
    x -= len;
  }
  return 'day';
}

const DEPOT_ID = 'depot';
const NEW_SHIPS = ['M/S Frej', 'M/S Gerda', 'M/S Hedda', 'M/S Idun', 'M/S Jorunn'];

/** The ships a patrol starts with besides the area's civil traffic: the depot ship at anchor. */
export function patrolShips(area: AreaId): VesselDef[] {
  const p = AREA_INFO[area].patrol;
  return [{ ...freighter(DEPOT_ID, p.depot.name, [p.depot.position], 90), speed: 0, propellerRps: 0, repeat: 'loop' }];
}

export class Patrol {
  /** The light now (changes with the clock). */
  conditions: ConditionsId;
  private traffic = 0;
  private steps = 0;

  constructor(
    private readonly world: World,
    /** Where the clock's lines go: the log of every boat in the world. */
    private readonly log: (text: string) => void,
    readonly area: AreaId,
    readonly startConditions: ConditionsId,
    /** False behind the start page: no new ships. */
    private readonly live = true,
    /** World time when the patrol started [s]: the clock and the traffic count from here. */
    private readonly t0 = world.t,
  ) {
    this.conditions = startConditions;
  }

  /** The depot ship's position [north, east]. */
  get depot(): [number, number] {
    return AREA_INFO[this.area].patrol.depot.position;
  }

  /** Call once per simulation step; works once a second. */
  update(): void {
    if (this.steps++ % Math.round(1 / DT) !== 0) return;
    // Time since the patrol started: a world rebuilt after a vote keeps its time.
    const t = this.world.t - this.t0;

    const light = conditionsAt(this.startConditions, t);
    if (light !== this.conditions) {
      const before = this.conditions;
      this.conditions = light;
      this.world.night = light === 'night' || light === 'dusk';
      this.log(light === 'dusk' ? (before === 'day' ? T`Det skymmer.` : T`Det gryr.`) : light === 'night' ? T`Det är natt.` : T`Det är dag.`);
    }

    if (this.live) this.newTraffic(t);
  }

  private newTraffic(t: number): void {
    if (this.traffic >= PATROL.trafficMax || t < (this.traffic + 1) * PATROL.trafficEvery) return;
    const lanes = AREA_INFO[this.area].patrol.lanes;
    const lane = lanes[this.traffic % lanes.length]!;
    const route = this.traffic % 2 === 0 ? lane : [...lane].reverse();
    this.world.add([{ ...freighter(`ny-${this.traffic}`, NEW_SHIPS[this.traffic % NEW_SHIPS.length]!, route, 110 + 20 * (this.traffic % 3)), speed: (9 + (this.traffic % 3) * 2) * KN, repeat: 'loop' }]);
    this.traffic++;
  }
}
