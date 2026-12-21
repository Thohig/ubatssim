/**
 * The manoeuvring trials (tests/long/manoeuvres.long.test.ts, docs/fysikmodell.md "Manöverprov"), as a shipyard
 * runs them: the turning circle, the stop, the heel of a hard turn on the surface, and the crew's own turns and
 * depth changes. Deep water, calm sea, no current, the crew at everything the trial does not do by hand.
 */
import { Controller } from '../src/control/controller';
import type { Order } from '../src/control/orders';
import { Simulation, type InitialConditions } from '../src/sim/simulation';

export const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const HULL = 60;

export function crewBoat(init: InitialConditions): Controller {
  const c = new Controller(new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, ...init }));
  c.crewTakesAll();
  return c;
}

const wrap = (deg: number): number => ((((deg + 180) % 360) + 360) % 360) - 180;

export interface TurningCircle {
  /** Way made north until the course has changed 90° [hull lengths]. */
  advance: number;
  /** Way made east until the course has changed 180° [hull lengths]. */
  tacticalDiameter: number;
  /** Diameter of the steady circle [hull lengths]. */
  steadyDiameter: number;
  /** Speed lost in the steady turn [fraction of the approach speed]. */
  speedLoss: number;
  /** Time for 180° [s]. */
  time180: number;
  /** Largest heel into the turn and out of it [°]. */
  heelIn: number;
  heelOut: number;
  /** Largest loss of depth until 180° [m], the crew at the planes (0 on the surface). */
  depthLoss: number;
}

/** 25° of rudder to starboard at a constant shaft speed, from a steady approach. `depth` undefined: surfaced. */
export function turningCircle(knots: number, depth?: number, seconds = 420): TurningCircle {
  const c = crewBoat({ depth, neutral: depth !== undefined, speed: knots * KN });
  c.submit({ kind: 'setSpeed', knots }, 'keyboard');
  if (depth !== undefined) c.submit({ kind: 'setDepth', depth }, 'keyboard');
  for (let i = 0; i < 6000; i++) c.step();
  const sim = c.sim;
  const u0 = sim.kinematics().u;
  c.submit({ kind: 'setRpm', rpm: sim.commands.rps * 60 }, 'keyboard');
  c.submit({ kind: 'rudder', angle: 25 }, 'keyboard');
  const [n0, e0, d0] = [sim.y[0]!, sim.y[1]!, sim.y[2]!];
  let last = sim.kinematics().heading;
  let turned = 0;
  const r: TurningCircle = { advance: NaN, tacticalDiameter: NaN, steadyDiameter: NaN, speedLoss: NaN, time180: NaN, heelIn: 0, heelOut: 0, depthLoss: 0 };
  let path = 0;
  let turnedThen = 0;
  for (let i = 1; i <= seconds * 100; i++) {
    c.step();
    if (i % 10 !== 0) continue;
    const t = sim.telemetry();
    turned += wrap((t.heading - last) / DEG);
    last = t.heading;
    if (Number.isNaN(r.advance) && turned >= 90) r.advance = (sim.y[0]! - n0) / HULL;
    if (Number.isNaN(r.time180) && turned >= 180) {
      r.time180 = i / 100;
      r.tacticalDiameter = (sim.y[1]! - e0) / HULL;
    }
    r.heelIn = Math.max(r.heelIn, t.roll / DEG);
    r.heelOut = Math.max(r.heelOut, -t.roll / DEG);
    if (depth !== undefined && turned <= 180) r.depthLoss = Math.max(r.depthLoss, t.depth - d0);
    // The steady circle: the last two minutes.
    if (i === (seconds - 120) * 100) turnedThen = turned;
    if (i > (seconds - 120) * 100) path += t.speedOverGround * 0.1;
  }
  r.steadyDiameter = (2 * path) / ((turned - turnedThen) * DEG) / HULL;
  r.speedLoss = 1 - sim.kinematics().u / u0;
  return r;
}

/** Stopp from a steady speed: metres and seconds until the way is off (0.1 m/s). */
export function stoppingDistance(knots: number, depth: number | undefined = 100): { distance: number; time: number } {
  const c = crewBoat({ depth, neutral: depth !== undefined, speed: knots * KN });
  c.submit({ kind: 'setSpeed', knots }, 'keyboard');
  if (depth !== undefined) c.submit({ kind: 'setDepth', depth }, 'keyboard');
  for (let i = 0; i < 3000; i++) c.step();
  c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
  const n0 = c.sim.y[0]!;
  let i = 0;
  while (c.sim.kinematics().u > 0.1 && i < 30000) {
    c.step();
    i++;
  }
  return { distance: c.sim.y[0]! - n0, time: i / 100 };
}

export interface CrewTurn {
  /** Largest loss of depth [m] and gain of it. */
  depthLoss: number;
  depthGain: number;
  /** Time until the course is within 5° [s]. */
  time: number;
  /** An emergency blow by the safety net. */
  blown: boolean;
}

/** The crew turns `turn`° at a depth and speed. The course goal is a little short of 180° so that the side is given. */
export function crewTurn(knots: number, depth: number, turn = 175, seconds = 420): CrewTurn {
  const c = crewBoat({ depth, neutral: true, speed: knots * KN });
  const send = (o: Order) => c.submit(o, 'keyboard');
  send({ kind: 'setSpeed', knots });
  send({ kind: 'setDepth', depth });
  for (let i = 0; i < 6000; i++) c.step();
  send({ kind: 'setHeading', heading: turn });
  const r: CrewTurn = { depthLoss: 0, depthGain: 0, time: NaN, blown: false };
  for (let i = 1; i <= seconds * 100; i++) {
    c.step();
    if (i % 10 !== 0) continue;
    const k = c.sim.kinematics();
    r.depthLoss = Math.max(r.depthLoss, k.depth - depth);
    r.depthGain = Math.max(r.depthGain, depth - k.depth);
    if (Number.isNaN(r.time) && Math.abs(wrap(k.heading / DEG - turn)) < 5) r.time = i / 100;
    if (c.blowCommitted) {
      r.blown = true;
      break;
    }
  }
  return r;
}

/** The crew changes the depth: time until it stays within 0.5 m, and the largest overshoot [m]. */
export function depthChange(knots: number, from: number, to: number, seconds = 500): { time: number; overshoot: number } {
  const c = crewBoat({ depth: from, neutral: true, speed: knots * KN });
  c.submit({ kind: 'setSpeed', knots }, 'keyboard');
  c.submit({ kind: 'setDepth', depth: from }, 'keyboard');
  for (let i = 0; i < 3000; i++) c.step();
  c.submit({ kind: 'setDepth', depth: to }, 'keyboard');
  let time = 0;
  let overshoot = 0;
  for (let i = 1; i <= seconds * 100; i++) {
    c.step();
    const d = c.sim.y[2]!;
    if (Math.abs(d - to) > 0.5) time = i / 100;
    overshoot = Math.max(overshoot, Math.sign(to - from) * (d - to));
  }
  return { time, overshoot };
}

/**
 * A measured value against the table in the documentation: within 5 % or `abs`. Not a requirement but a record: a
 * change in the physics or the crew that moves a value shall be seen, and written into the table in both documents.
 */
export const recorded = (value: number, reference: number, abs: number): boolean => Math.abs(value - reference) <= Math.max(abs, 0.05 * Math.abs(reference));
