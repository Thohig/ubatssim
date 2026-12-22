/**
 * The boat of the steerage tests (steerage.long.test.ts, steerageHand.long.test.ts).
 *
 * Steerage way on the surface in a sea (`CONN.steerTime`): the waves' yaw moment and the leeway they give do not
 * grow with the boat's speed, the rudder's moment does. Where the ordered speed leaves the rudder hard over and the
 * boat off its course, the crew runs 6 knots for the turn, and keeps them where the course cannot be held slower.
 */
import { Controller } from '../../src/control/controller';
import { Simulation } from '../../src/sim/simulation';
import type { SeaStateId } from '../../src/sim/config/seaStates';

export const KN = 1852 / 3600;
const DEG = Math.PI / 180;
export const boat = (sea: SeaStateId, knots: number): Controller => {
  const c = new Controller(new Simulation({ area: 'atlantic', sea, current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, speed: knots * KN }));
  c.crewTakesAll();
  c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
  c.submit({ kind: 'setSpeed', knots }, 'keyboard');
  return c;
};
export const off = (c: Controller, to: number) => Math.abs(((c.sim.kinematics().heading / DEG - to + 540) % 360) - 180);
export const run = (c: Controller, seconds: number, each?: () => void) => {
  for (let i = 1; i <= seconds * 100; i++) {
    c.step();
    if (each && i % 100 === 0) each();
  }
};
export const said = (c: Controller, part: string) => c.log.filter((e) => e.text.includes(part)).length;
