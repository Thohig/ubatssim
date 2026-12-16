/**
 * The patrol: free play as it goes on. Deterministic, once a second, driven
 * by the game session (no DOM):
 *
 *  - the clock goes round (day, dusk, night, dawn; fog stays), which moves
 *    the scattering layer and the herring (`World.night`) and the light.
 *  - new civil traffic comes in on the area's lanes now and then.
 *  - the depot ship lies at anchor at the buoy.
 *  - the patrol's tally: distance and time.
 */
import type { AreaId } from '../sim/config/areas';
import { DT } from '../sim/simulation';
import type { VesselDef } from '../sim/vessel';
import { AREA_INFO, freighter, type ConditionsId } from './areas';
import type { Controller } from './controller';

const KN = 1852 / 3600;

export const PATROL = {
  /** A new civil ship every this many seconds, at most `trafficMax`. */
  trafficEvery: 1200,
  trafficMax: 3,
  /** The day [s]: day, dusk, night, dawn. */
  clock: { day: 7200, dusk: 1200, night: 7200 },
};

/** The light at sim time `t` for a game that started at `start` (fog does not change). */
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
  /** Distance over the ground [m]. */
  distance = 0;
  private traffic = 0;
  private last: [number, number];
  private steps = 0;

  constructor(
    private readonly ctrl: Controller,
    readonly area: AreaId,
    readonly startConditions: ConditionsId,
    /** False behind the start page: no new ships. */
    private readonly live = true,
  ) {
    this.conditions = startConditions;
    this.last = [ctrl.sim.y[0]!, ctrl.sim.y[1]!];
  }

  /** The depot ship's position [north, east]. */
  get depot(): [number, number] {
    return AREA_INFO[this.area].patrol.depot.position;
  }

  /** Call once per simulation step; works once a second. */
  update(): void {
    if (this.steps++ % Math.round(1 / DT) !== 0) return;
    const c = this.ctrl;
    const t = c.sim.t;
    const here: [number, number] = [c.sim.y[0]!, c.sim.y[1]!];
    this.distance += Math.hypot(here[0] - this.last[0], here[1] - this.last[1]);
    this.last = here;

    const light = conditionsAt(this.startConditions, t);
    if (light !== this.conditions) {
      const before = this.conditions;
      this.conditions = light;
      c.world.night = light === 'night' || light === 'dusk';
      c.addLog(light === 'dusk' ? (before === 'day' ? 'Det skymmer.' : 'Det gryr.') : light === 'night' ? 'Det är natt.' : 'Det är dag.', 'info');
    }

    if (this.live) this.newTraffic(t);
  }

  private newTraffic(t: number): void {
    if (this.traffic >= PATROL.trafficMax || t < (this.traffic + 1) * PATROL.trafficEvery) return;
    const lanes = AREA_INFO[this.area].patrol.lanes;
    const lane = lanes[this.traffic % lanes.length]!;
    const route = this.traffic % 2 === 0 ? lane : [...lane].reverse();
    this.ctrl.world.add([{ ...freighter(`ny-${this.traffic}`, NEW_SHIPS[this.traffic % NEW_SHIPS.length]!, route, 110 + 20 * (this.traffic % 3)), speed: (9 + (this.traffic % 3) * 2) * KN, repeat: 'loop' }]);
    this.traffic++;
  }
}
