import { afterEach, describe, expect, it } from 'vitest';
import { AREA_INFO, AREA_ORDER } from '../src/control/areas';
import { PATROL, conditionsAt, patrolShips } from '../src/control/patrol';
import { GameSession } from '../src/game/session';
import { TIP_GAP, Tips } from '../src/game/tips';
import type { InitialConditions } from '../src/sim/simulation';

const saved = { patrol: structuredClone(PATROL) };
afterEach(() => {
  Object.assign(PATROL, structuredClone(saved.patrol));
});

const session = (initial: InitialConditions, conditions: 'day' | 'dusk' | 'night' | 'fog' = 'day') =>
  new GameSession({ initial, intro: '', conditions, helpHint: '' });

const run = (s: GameSession, seconds: number) => {
  for (let i = 0; i < seconds * 100; i++) s.step();
};

const said = (s: GameSession, re: RegExp) => s.ctrl.log.some((e) => re.test(e.text));

describe('the clock', () => {
  it('goes round day, dusk, night and dawn from where the game started; fog stays', () => {
    const { day, dusk, night } = PATROL.clock;
    expect(conditionsAt('day', 0)).toBe('day');
    expect(conditionsAt('day', day + 1)).toBe('dusk');
    expect(conditionsAt('day', day + dusk + 1)).toBe('night');
    expect(conditionsAt('day', day + dusk + night + 1)).toBe('dusk');
    expect(conditionsAt('day', day + 2 * dusk + night + 1)).toBe('day');
    expect(conditionsAt('night', 1)).toBe('night');
    expect(conditionsAt('dusk', dusk + 1)).toBe('night');
    expect(conditionsAt('fog', day + dusk + 1)).toBe('fog');
  });

  it('moves the light in the game and the night in the world, and says so', () => {
    PATROL.clock = { day: 2, dusk: 2, night: 2 };
    const s = session({ depth: 13, neutral: true });
    expect(s.conditions).toBe('day');
    run(s, 3);
    expect(s.conditions).toBe('dusk');
    expect(s.ctrl.world.night).toBe(true);
    run(s, 2);
    expect(s.conditions).toBe('night');
    run(s, 4);
    expect(s.conditions).toBe('day');
    expect(s.ctrl.world.night).toBe(false);
    expect(said(s, /^Det skymmer\./) && said(s, /^Det är natt\./) && said(s, /^Det gryr\./) && said(s, /^Det är dag\./)).toBe(true);
  });
});

describe('the depot ship and the lanes', () => {
  it('the patrol adds only the depot ship, at anchor', () => {
    const ships = patrolShips('westCoast');
    expect(ships.map((d) => d.id)).toEqual(['depot']);
    expect(ships[0]!.speed).toBe(0);
  });

  it('the depot ship lies where a boat can come alongside, and the lanes keep to deep water', async () => {
    const { AREAS } = await import('../src/sim/config/areas');
    const { heightFunction } = await import('../src/sim/terrain');
    for (const a of AREA_ORDER) {
      const h = heightFunction(AREAS[a].terrain);
      for (const d of patrolShips(a)) {
        const pts = d.route.length === 1 ? [d.route[0]!, d.route[0]!] : d.route;
        for (let i = 0; i + 1 < pts.length; i++) {
          for (let k = 0; k <= 50; k++) {
            const f = k / 50;
            expect(-h(pts[i]![0] + (pts[i + 1]![0] - pts[i]![0]) * f, pts[i]![1] + (pts[i + 1]![1] - pts[i]![1]) * f), `${a}/${d.id}`).toBeGreaterThan(d.draft + 3);
          }
        }
      }
      for (const lane of AREA_INFO[a].patrol.lanes) {
        for (let k = 0; k <= 50; k++) {
          const f = k / 50;
          expect(-h(lane[0]![0] + (lane[1]![0] - lane[0]![0]) * f, lane[0]![1] + (lane[1]![1] - lane[0]![1]) * f), `${a} lane`).toBeGreaterThan(12);
        }
      }
    }
  });

});

describe('the patrol goes on', () => {
  it('new civil ships come in on the lanes, at most a few', () => {
    PATROL.trafficEvery = 2;
    const s = session({ area: 'atlantic', depth: 13, neutral: true });
    const n = s.ctrl.world.vessels.length;
    run(s, 12);
    expect(s.ctrl.world.vessels.length).toBe(n + PATROL.trafficMax);
    expect(s.ctrl.world.vessels.slice(n).every((v) => v.def.kind === 'freighter')).toBe(true);
  });
});

describe('tips', () => {
  it('one tip at a time, each once, and none when they are off', () => {
    const s = session({ area: 'atlantic', depth: 100, neutral: true });
    const tips = new Tips([], true);
    expect(tips.update(s)).toBe('deep');
    expect(said(s, /^Tips: Under språngskiktet/)).toBe(true);
    expect(tips.update(s)).toBeNull(); // too soon
    run(s, TIP_GAP + 1);
    expect(new Tips(['deep'], true).update(session({ area: 'atlantic', depth: 100, neutral: true }))).not.toBe('deep');
    expect(new Tips([], false).update(s)).toBeNull();
  });
});
