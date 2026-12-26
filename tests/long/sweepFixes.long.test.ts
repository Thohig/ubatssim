// The faults found in the review of December 2026 that take minutes of game time: each failed before its fix.
import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { patrolShips } from '../../src/control/patrol';
import { Simulation } from '../../src/sim/simulation';
import { World } from '../../src/sim/world';

const KN = 1852 / 3600;
const run = (c: Controller, seconds: number, until?: () => boolean): boolean => {
  for (let i = 0; i < seconds * 100; i++) {
    c.step();
    if (until?.()) return true;
  }
  return false;
};

describe('the crew', () => {
  it('ends the way against the sea lift after a depth order to deep water', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', neutral: true, depth: 9, speed: 4 * KN, sea: 'rough' }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
    expect(run(c, 300, () => c.conn.seaBoost)).toBe(true);
    run(c, 3);
    c.submit({ kind: 'setDepth', depth: 100 }, 'touch');
    run(c, 400);
    // On Stopp at 100 m: the boat lies still there, it does not go on at 8 knots.
    expect(c.sim.y[2]!).toBeGreaterThan(95);
    expect(c.conn.seaBoost).toBe(false);
    expect(c.conn.depthBoost).toBe(false);
    expect(Math.abs(c.sim.kinematics().u) / KN).toBeLessThan(1);
  });

  it('stops an ascent ordered from Stopp for land ahead', () => {
    // 300 m deep, a bay 300 m wide closed at 900 m north: no room to turn.
    const bed = (n: number, e: number) => (n > 900 || Math.abs(e) > 150 ? 2 : 300);
    const c = new Controller(new Simulation({ area: 'atlantic', designTrim: true, depth: 100, speed: 0, heading: 0, ground: bed }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    run(c, 1);
    c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
    const grounded = run(c, 420, () => c.sim.groundContacts > 0);
    expect(grounded).toBe(false);
    expect(c.log.some((l) => /land förut! Besättningen slår full back/.test(l.text))).toBe(true);
  });

  it('forgets the target the safety net limited when the limited depth itself is ordered', () => {
    for (const how of ['holdCourse', 'setDepth'] as const) {
      let bed = 90;
      const c = new Controller(new Simulation({ area: 'atlantic', designTrim: true, depth: 40, speed: 6 * KN, ground: () => bed }));
      c.crewTakesAll();
      c.submit({ kind: 'setSpeed', knots: 6 }, 'touch');
      c.submit({ kind: 'setDepth', depth: 150 }, 'touch');
      run(c, 240);
      const limited = c.setpoints.depth;
      expect(limited).toBeLessThan(90);
      c.submit(how === 'holdCourse' ? { kind: 'holdCourse' } : { kind: 'setDepth', depth: limited }, 'touch');
      run(c, 5);
      const ordered = c.setpoints.depth;
      bed = 800;
      run(c, 60);
      expect(c.setpoints.depth).toBe(ordered);
      expect(c.log.some((l) => /tillbaka till 150 m/.test(l.text))).toBe(false);
    }
  });
});

describe('a ship at anchor', () => {
  it('comes back to its place and heading after a blow', () => {
    const depot = patrolShips('atlantic')[0]!;
    const [dn, de] = depot.route[0]!;
    const boat = new Simulation({ area: 'atlantic', speed: 5 * KN, heading: Math.PI / 2, north: dn + 20, east: de - 150, current: { speed: 0, toward: 0, decay: 1 } });
    boat.commands.rps = boat.rpsForSpeed(5 * KN);
    const world = new World(boat);
    world.add([depot]);
    const ship = world.vessels[0]!;
    const heading = ship.state.heading;
    let struck = false;
    let moved = 0;
    for (let i = 0; i < 100 * 900; i++) {
      world.step();
      for (const e of world.drainEvents()) {
        if (e.kind === 'struck' && !struck) {
          struck = true;
          boat.commands.rps = -3;
        }
      }
      if (struck && boat.kinematics().u < -1) boat.commands.rps = 0;
      moved = Math.max(moved, Math.hypot(ship.state.north - dn, ship.state.east - de));
    }
    expect(struck).toBe(true);
    expect(moved).toBeGreaterThan(5);
    expect(Math.hypot(ship.state.north - dn, ship.state.east - de)).toBeLessThan(2);
    const turned = Math.abs(((ship.state.heading - heading + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
    expect(turned).toBeLessThan(0.05);
  });
});
