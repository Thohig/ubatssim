import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import type { SeaStateId } from '../../src/sim/config/seaStates';
import { Simulation } from '../../src/sim/simulation';

const KN = 1852 / 3600;
const DEG = Math.PI / 180;

/** Neutral and level in deep water with the crew at everything, at `speed` [m/s], ordered to the depth `to`. */
const boat = (speed: number, depth: number, to: number, sea: SeaStateId = 'calm') => {
  const c = new Controller(new Simulation({ area: 'atlantic', sea, current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, depth, neutral: true, speed, heading: 250 * DEG }));
  c.crewTakesAll();
  c.submit({ kind: 'setSpeed', knots: speed / KN }, 'keyboard');
  c.submit({ kind: 'setDepth', depth: to }, 'keyboard');
  c.submit({ kind: 'setHeading', heading: 250 }, 'keyboard');
  return c;
};

describe("at the reversal speed of the stern planes (~2.8 knots) the weight carries the depth", () => {
  // The planes cannot move the boat here, and the compensation only aimed for weight beyond 1 m: 0.8 m off its
  // depth the boat lay 0.7–1.0 m off for good (measured after 15 minutes).
  for (const [speed, depth, off] of [[1.44, 100, 0.8], [1.46, 100, -0.8], [1.45, 30, 0.8]] as const) {
    it(`${speed} m/s at ${depth} m, ${off} m off the depth: within 0.3 m after four minutes, and stays there`, () => {
      const to = depth + off;
      const c = boat(speed, depth, to);
      for (let i = 0; i < 24000; i++) c.step();
      let most = 0;
      for (let i = 0; i < 24000; i++) {
        c.step();
        if (i % 10 === 0) most = Math.max(most, Math.abs(c.sim.y[2]! - to));
      }
      expect(most).toBeLessThan(0.3);
      expect(c.conn.crewSpeed()).toBeNull();
      expect(c.sim.kinematics().u).toBeCloseTo(speed, 1);
      // Gently: a handful of pump orders, not one every ten seconds.
      expect(c.log.filter((e) => e.text.includes('ompens')).length).toBeLessThan(20);
    });
  }
});

describe('2.8 knots near the surface in a seaway', () => {
  /** How far the stern planes are ordered to travel [° per minute] between two and six minutes. */
  const planesTravel = (speed: number) => {
    const c = boat(speed, 16, 16, 'moderate');
    let travel = 0;
    let last = 0;
    for (let i = 1; i <= 36000; i++) {
      c.step();
      if (i > 12000) travel += Math.abs(c.sim.commands.sternPlanes - last);
      last = c.sim.commands.sternPlanes;
    }
    return travel / DEG / 4;
  };

  // The waves took the speed across the band 1.42–1.48 m/s and back, the pitch reference changing sign each time:
  // 298° a minute at 1.45 m/s against 114° at 1.65 m/s.
  it('the planes work no harder at the reversal speed than at 3.2 knots', () => {
    expect(planesTravel(1.45)).toBeLessThan(1.3 * planesTravel(1.65));
  });
});
