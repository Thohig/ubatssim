import { Controller } from '../../src/control/controller';
import type { SeaStateId } from '../../src/sim/config/seaStates';
import { Simulation } from '../../src/sim/simulation';

const KN = 1852 / 3600;
export const DEG = Math.PI / 180;

/** Neutral and level in deep water with the crew at everything, at `speed` [m/s], ordered to the depth `to`. */
export const boat = (speed: number, depth: number, to: number, sea: SeaStateId = 'calm') => {
  const c = new Controller(new Simulation({ area: 'atlantic', sea, current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, depth, neutral: true, speed, heading: 250 * DEG }));
  c.crewTakesAll();
  c.submit({ kind: 'setSpeed', knots: speed / KN }, 'keyboard');
  c.submit({ kind: 'setDepth', depth: to }, 'keyboard');
  c.submit({ kind: 'setHeading', heading: 250 }, 'keyboard');
  return c;
};
