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
  // The shaft reverses at 0,5 rev/s² in a stop from headway (`rpsSlewStop`): at 0,15 the same stop took 58 s and 147 m.
  it('backs full as a crew does: from 8 knots stopped within 50 s and 110 m (it took 205 s)', () => {
    const r = stopFrom(8, 0);
    expect(r.t).toBeGreaterThan(0);
    expect(r.t).toBeLessThan(50);
    expect(r.distance).toBeLessThan(110);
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

  // Almost all of a stop from a creep was the time the shaft took to reverse: 22 m from 2 knots and 37 m from 3.
  it.each([
    [2, 14, 21],
    [3, 25, 26],
  ])('from %d knots the boat is stopped within %d m and %d s', (kn, metres, seconds) => {
    const r = stopFrom(kn, 0);
    expect(r.t).toBeGreaterThan(0);
    expect(r.t).toBeLessThan(seconds);
    expect(r.distance).toBeLessThan(metres);
    expect(r.uMin).toBeGreaterThan(-0.05);
  });

  /**
   * The fastest the shaft command moves astern-wards and ahead-wards [rev/s²] over `seconds` s after `order` at `kn`
   * knots. The one step where the command follows the shaft's limit from 180 to 108 rpm, as the way comes off, is
   * left out.
   */
  function commandRates(kn: number, order: number, seconds: number) {
    const c = new Controller(new Simulation({ area: 'atlantic', depth: 50, designTrim: true, speed: Math.max(0, kn) * KN }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: kn }, 'keyboard');
    for (let i = 0; i < (kn < 0 ? 12000 : 500); i++) c.step();
    c.submit({ kind: 'setSpeed', knots: order }, 'keyboard');
    let down = 0;
    let up = 0;
    let last = c.sim.commands.rps;
    for (let i = 0; i < seconds * 100; i++) {
      c.step();
      const d = (c.sim.commands.rps - last) / 0.01;
      const limitStep = last < -c.sim.cfg.propulsion.maxRpsAstern - 1e-9 && Math.abs(c.sim.commands.rps + c.sim.cfg.propulsion.maxRpsAstern) < 1e-9;
      last = c.sim.commands.rps;
      if (limitStep) continue;
      down = Math.max(down, -d);
      up = Math.max(up, d);
    }
    return { down, up };
  }

  it('the fast reversal is for the stop from headway only: astern-wards at 0,5 rev/s², back to zero at 0,15', () => {
    const stop = commandRates(8, 0, 90);
    expect(stop.down).toBeCloseTo(0.5, 6);
    expect(stop.up).toBeLessThanOrEqual(0.15 + 1e-9);
    expect(stop.up).toBeGreaterThan(0.1);
  });

  // With the bow well up the screw going astern pushes the boat down as hard as it brakes it: stopped for land at
  // the top of a climb over rising ground it sank to the bottom. There the stop is the ordinary one.
  // Here the bottom rises 0,12 m per metre north from 95 m, and the safety net takes the boat up over it.
  function climbing(ground: (n: number) => number) {
    const c = new Controller(new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, depth: 70, neutral: true, speed: 6 * KN, ground }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 6 }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: 70 }, 'keyboard');
    const DEG = Math.PI / 180;
    // Until the bow has been more than 7° up for 30 s (the pitch is smoothed over 10 s).
    let up = 0;
    for (let i = 0; i < 40000 && up < 3000; i++) {
      c.step();
      up = c.sim.kinematics().pitch > 7 * DEG ? up + 1 : 0;
    }
    expect(up).toBe(3000);
    const keel = c.sim.leastUnderKeel();
    c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
    // The first two seconds of the stop: the bow stays up, and the command goes astern all the while.
    let rate = 0;
    let last = c.sim.commands.rps;
    for (let i = 0; i < 200; i++) {
      c.step();
      if (i > 0) rate = Math.max(rate, (last - c.sim.commands.rps) / 0.01);
      last = c.sim.commands.rps;
    }
    expect(c.sim.kinematics().pitch).toBeGreaterThan(6 * DEG);
    return { rate, keel };
  }

  it('…nor with the bow more than 5° up close over the bottom: the stop reverses at 0,15 rev/s²', () => {
    const r = climbing((n) => 95 - 0.12 * n);
    expect(r.keel).toBeLessThan(13);
    expect(r.rate).toBeGreaterThan(0.1);
    expect(r.rate).toBeLessThanOrEqual(0.15 + 1e-9);
  });

  it('…but with water under the keel the same climb is stopped with the fast reversal', () => {
    // The same climb, by order, over 300 m of water.
    const c = new Controller(new Simulation({ area: 'atlantic', depth: 120, designTrim: true, speed: 8 * KN }));
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 8 }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: 50 }, 'keyboard');
    const DEG = Math.PI / 180;
    let up = 0;
    for (let i = 0; i < 20000 && up < 3000; i++) {
      c.step();
      up = c.sim.kinematics().pitch > 7 * DEG ? up + 1 : 0;
    }
    expect(up).toBe(3000);
    expect(c.sim.leastUnderKeel()).toBeGreaterThan(30);
    c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
    let rate = 0;
    let last = c.sim.commands.rps;
    for (let i = 0; i < 200; i++) {
      c.step();
      if (i > 0) rate = Math.max(rate, (last - c.sim.commands.rps) / 0.01);
      last = c.sim.commands.rps;
    }
    expect(rate).toBeCloseTo(0.5, 6);
  });

  it.each([
    ['a lower bell ahead (8 → 4 knots)', 8, 4],
    ['a higher one (4 → 12 knots)', 4, 12],
    ['astern from ahead (4 → −3 knots)', 4, -3],
    ['a stop from sternway (−3 → 0 knots)', -3, 0],
  ])('…not for %s: the command moves at 0,15 rev/s² at most', (_, kn, order) => {
    const r = commandRates(kn, order, 90);
    expect(Math.max(r.down, r.up)).toBeLessThanOrEqual(0.15 + 1e-9);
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
