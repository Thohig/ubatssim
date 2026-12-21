/** Periscope depth in a seaway, for the long tests (split over files: a rough sea costs ~12 s per six minutes). */
import { Controller } from '../src/control/controller';
import { PERISCOPE_DEPTH } from '../src/control/crew';
import type { SeaStateId } from '../src/sim/config/seaStates';
import { Simulation } from '../src/sim/simulation';

const KN = 1852 / 3600;
const DEG = Math.PI / 180;

/**
 * The crew holds periscope depth on a course [°] with the speed ordered [knots], started neutral there. After
 * three minutes: the mean, least and greatest depth [m], and how much of the time the top of the hull and of the
 * sail were out of the water.
 */
export function periscopeInSeaway(sea: SeaStateId, knots: number, heading: number, seconds = 360) {
  const c = new Controller(new Simulation({ area: 'atlantic', sea, depth: PERISCOPE_DEPTH, neutral: true, speed: Math.max(knots, 4) * KN, heading: heading * DEG }));
  c.crewTakesAll();
  c.submit({ kind: 'setSpeed', knots }, 'keyboard');
  c.submit({ kind: 'setHeading', heading }, 'keyboard');
  c.submit({ kind: 'setDepth', depth: PERISCOPE_DEPTH }, 'keyboard');
  const { radius, sail } = c.sim.cfg.hull;
  let [n, sum, min, max, hullOut, sailOut] = [0, 0, Infinity, 0, 0, 0];
  for (let i = 1; i <= seconds * 100; i++) {
    c.step();
    if (i < 18000 || i % 10 !== 0) continue;
    const d = c.sim.y[2]!;
    n++;
    sum += d;
    min = Math.min(min, d);
    max = Math.max(max, d);
    if (c.sim.bodyPointDepth([0, 0, -radius]) < 0) hullOut++;
    if (c.sim.bodyPointDepth([sail.position[0], 0, sail.position[2] - sail.height / 2]) < 0) sailOut++;
  }
  return { c, mean: sum / n, min, max, hullOut: hullOut / n, sailOut: sailOut / n };
}
