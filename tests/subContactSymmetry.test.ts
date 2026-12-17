import { describe, expect, it } from 'vitest';
import { Controller } from '../src/control/controller';
import { Simulation } from '../src/sim/simulation';
import { World } from '../src/sim/world';

const KN = 1852 / 3600;

describe('the contact between two boats is symmetric', () => {
  // The rammer's bow strikes the other boat between two of its rings of contact points (4.75 m apart), where none
  // of the rammed boat's own points enter the rammer's hull: the rammed boat must still feel the blow.
  for (const off of [1.2, 2.375]) {
    it(`a bow striking ${off} m off the other boat's ring makes a hole in both and pushes the rammed boat`, () => {
      const a = new Simulation({ area: 'atlantic', depth: 40, neutral: true, speed: 6 * KN, heading: 0 });
      const b = new Simulation({ area: 'atlantic', north: 75, east: off, depth: 40, neutral: true, heading: Math.PI / 2 });
      const world = new World(a);
      world.addSub(b, 'U Tumlaren');
      const ca = new Controller(a, world);
      const cb = new Controller(b, world);
      const northBefore = b.y[0]!;
      for (let i = 0; i < 2000; i++) {
        ca.beforeStep();
        cb.beforeStep();
        world.step();
        ca.afterStep();
        cb.afterStep();
      }
      const blows = (c: Controller) => c.log.filter((e) => /^Kollision med/.test(e.text));
      expect(blows(ca)).toHaveLength(1);
      expect(blows(cb)).toHaveLength(1);
      expect(a.systems.flooding.water).toBeGreaterThan(0);
      expect(b.systems.flooding.water).toBeGreaterThan(0);
      // Momentum goes over to the rammed boat.
      expect(b.y[0]! - northBefore).toBeGreaterThan(2);
    });
  }
});
