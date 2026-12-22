import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import type { Order } from '../../src/control/orders';
import { GameSession, freePlaySpec } from '../../src/game/session';
import type { AreaId } from '../../src/sim/config/areas';
import { Simulation } from '../../src/sim/simulation';

const NO_CURRENT = { speed: 0, toward: 0, decay: 1 };

describe('hovering: the integral', () => {
  // A small leak by the target wound the integral to 188 kg light; the boat then rose 3,5 m above the target,
  // outside the integral's zone, and hung there for good (26,3–26,8 m against 30 m, also dry again).
  it('what a leak taught it is forgotten outside the zone: the boat comes back to the target', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', current: NO_CURRENT, ground: () => 1000, depth: 30, neutral: true, speed: 0, leaks: { engine: 0.002 } }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 30 }, 'touch');
    let worst = 0;
    for (let i = 0; i < 700 * 100; i++) {
      c.step();
      if (c.sim.t > 500) worst = Math.max(worst, Math.abs(c.sim.y[2]! - 30));
    }
    expect(c.hovering).toBe(true);
    expect(worst).toBeLessThan(2);
  });
});

/** The game as the player meets it: the area's start (moved to `pos`), the crew on everything, the orders at t = 3 s. */
function play(area: AreaId, start: string, orders: Order[], seconds: number, pos?: [number, number]) {
  const spec = freePlaySpec(area, start, 'day', 'calm', '')!;
  if (pos) spec.initial = { ...spec.initial, north: pos[0], east: pos[1] };
  const s = new GameSession(spec);
  for (let i = 0; i < 300; i++) s.step();
  for (const o of orders) s.ctrl.submit(o, 'touch');
  let grounded = false;
  for (let i = 0; i < seconds * 100; i++) {
    s.step();
    if (i % 50 === 0 && s.sim.telemetry().grounded) grounded = true;
  }
  const said = (re: RegExp) => s.ctrl.log.filter((e) => re.test(e.text));
  return { s, grounded, said };
}

describe('the safety net near land', () => {
  // Half ahead on the surface from the first start of Västerhavet: the crew stopped for land and turned to port,
  // onto an islet between the old course and the new one, at 3,9 knots. Stopped straight it comes clear.
  it('stopping for land, the crew does not turn the bow onto an islet in between', () => {
    const { grounded, said } = play('westCoast', 'surface', [{ kind: 'setHeading', heading: 90 }, { kind: 'setSpeed', knots: 8 }, { kind: 'setDepth', depth: 0 }], 440);
    expect(said(/land förut!/).length).toBeGreaterThan(0);
    expect(grounded).toBe(false);
  });

  // In the canyon at 200 m: a course across it and 8 knots. The look-ahead followed the bow, saw the wall when
  // the bow had come round, at 7,5 knots, and the boat ran into it at 3,3.
  it('a course ordered into a canyon wall: the crew does not run the engine up on the way round', () => {
    const { s, grounded, said } = play('shelf', 'canyon', [{ kind: 'setHeading', heading: 0 }, { kind: 'setSpeed', knots: 8 }, { kind: 'setDepth', depth: 200 }], 100);
    expect(said(/land på den nya kursen! Besättningen saktar in till 4 knop/).some((e) => e.t < 30)).toBe(true);
    expect(grounded).toBe(false);
    expect(s.ctrl.log.some((e) => /Grundstötning/.test(e.text))).toBe(false);
  });

  // Slow ahead at periscope depth straight at the shore: only a warning, and aground at 4,1 knots after 153 s.
  it('at 4 knots submerged the crew stops for land within the stopping distance', () => {
    const { grounded, said } = play('westCoast', 'periscope', [{ kind: 'setHeading', heading: 90 }, { kind: 'setSpeed', knots: 4 }, { kind: 'setDepth', depth: 13 }], 180, [-210, 2300]);
    expect(said(/land förut! Besättningen slår full back/).length).toBe(1);
    expect(grounded).toBe(false);
  });
});
