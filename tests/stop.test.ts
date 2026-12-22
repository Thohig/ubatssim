import { describe, expect, it } from 'vitest';
import { Controller } from '../src/control/controller';
import { Simulation } from '../src/sim/simulation';

const KN = 1852 / 3600;

/** A boat at 50 m going `kn` knots on the speed autopilot, then a new speed; time to |u| < 0.1 m/s, distance, and the most astern speed in the minute after. */
function stopFrom(kn: number, order: number) {
  const c = new Controller(new Simulation({ area: 'atlantic', depth: 50, designTrim: true, speed: kn * KN }));
  c.crewTakesAll();
  c.submit({ kind: 'setSpeed', knots: kn }, 'keyboard');
  for (let i = 0; i < 500; i++) c.step();
  c.submit({ kind: 'setSpeed', knots: order }, 'keyboard');
  const n0 = c.sim.y[0]!;
  let t = -1;
  let rpsMin = 0;
  for (let i = 0; i < 30000 && t < 0; i++) {
    c.step();
    rpsMin = Math.min(rpsMin, c.sim.commands.rps);
    if (Math.abs(c.sim.kinematics().u) < 0.1) t = i / 100;
  }
  const distance = c.sim.y[0]! - n0;
  let uMin = Infinity;
  // How far it moves through the water in the minute after [m] (the Atlantic's current carries it over the ground).
  let after = 0;
  for (let i = 0; i < 6000; i++) {
    c.step();
    const u = c.sim.kinematics().u;
    uMin = Math.min(uMin, u);
    after += u * 0.01;
  }
  return { t, distance, uMin, rpsMin, c, after };
}

describe('Stopp', () => {
  it('backs full as a crew does: from 8 knots stopped within 70 s and 200 m (it took 205 s)', () => {
    const r = stopFrom(8, 0);
    expect(r.t).toBeGreaterThan(0);
    expect(r.t).toBeLessThan(70);
    expect(r.distance).toBeLessThan(200);
    // It does not go on astern: the shaft comes back to zero.
    expect(r.uMin).toBeGreaterThan(-0.3);
  });

  it('while the boat goes ahead the drive may run harder astern than going stern first', () => {
    const r = stopFrom(8, 0);
    const p = r.c.sim.cfg.propulsion;
    expect(r.rpsMin).toBeLessThan(-p.maxRpsAstern - 0.5);
    expect(r.rpsMin).toBeGreaterThanOrEqual(-p.maxRpsBrake - 1e-9);
  });

  // Below 0.5 m/s the stop was the speed autopilot's (1 rev/s per m/s): ordered at 1 knot, with the shaft hardly
  // turning astern yet, the boat ran on for 25 m and 73 s.
  it('ordered at 1 knot the boat is stopped within 12 m and 30 s', () => {
    const r = stopFrom(1, 0);
    expect(r.t).toBeGreaterThan(0);
    expect(r.t).toBeLessThan(30);
    expect(r.distance).toBeLessThan(12);
    expect(r.uMin).toBeGreaterThan(-0.05);
  });

  // The command stood at the braking limit when the full astern ended, and the shaft was still turning astern
  // when the way was off: the boat made 0.1 m/s astern and lay 8–10 m back three minutes later.
  it.each([4, 8])('from %d knots the boat lies where it stopped: no sternway after', (kn) => {
    const r = stopFrom(kn, 0);
    expect(r.t).toBeGreaterThan(0);
    expect(r.uMin).toBeGreaterThan(-0.05);
    // The minute after: within 2 m of where the way came off.
    expect(Math.abs(r.after)).toBeLessThan(2);
    expect(Math.abs(r.c.sim.kinematics().u)).toBeLessThan(0.05);
  });

  it('from sternway the same: stopped from 3 knots astern, and no way ahead after', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', depth: 50, designTrim: true }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: -3 }, 'keyboard');
    for (let i = 0; i < 12000; i++) c.step();
    expect(c.sim.kinematics().u).toBeLessThan(-1);
    c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
    let uMax = -Infinity;
    for (let i = 0; i < 9000; i++) {
      c.step();
      uMax = Math.max(uMax, c.sim.kinematics().u);
    }
    expect(uMax).toBeLessThan(0.05);
    expect(Math.abs(c.sim.kinematics().u)).toBeLessThan(0.05);
  });

  it('full speed astern is still limited to the stern-first shaft speed', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', depth: 50, designTrim: true }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: -7 }, 'keyboard');
    for (let i = 0; i < 40000; i++) c.step();
    expect(c.sim.commands.rps).toBeGreaterThanOrEqual(-c.sim.cfg.propulsion.maxRpsAstern - 1e-9);
    expect(c.sim.kinematics().u / KN).toBeGreaterThan(-7.2);
  });
});
