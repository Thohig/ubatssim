import { expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { quatToMat3 } from '../../src/sim/math/quat';
import { getQuat } from '../../src/sim/rigidBody';
import { Simulation } from '../../src/sim/simulation';
import { waveVelocity } from '../../src/sim/waves';

// A4, from the Swift port (VagkraftTests "hivar", milestone 9): with the waves' inertia force a neutral boat
// without way follows the water. The bounds are the Swift test's.
it('a neutral boat without way at 13 m in a rough sea heaves with the water', () => {
  const sim = new Simulation({ depth: 13, neutral: true, area: 'atlantic', sea: 'rough' });
  const vb: number[] = [];
  const vp: number[] = [];
  for (let i = 0; i < 240 * 100; i++) {
    sim.step();
    if (i >= 6000 && i % 10 === 0) {
      const R = quatToMat3(getQuat(sim.y));
      vb.push(R[6] * sim.y[7]! + R[7] * sim.y[8]! + R[8] * sim.y[9]!);
      vp.push(waveVelocity(sim.waves, sim.y[0]!, sim.y[1]!, sim.y[2]!, sim.t)[2]);
    }
  }
  const n = vb.length;
  const mb = vb.reduce((a, b) => a + b, 0) / n;
  const mp = vp.reduce((a, b) => a + b, 0) / n;
  let sbb = 0;
  let spp = 0;
  let sbp = 0;
  for (let i = 0; i < n; i++) {
    sbb += (vb[i]! - mb) ** 2;
    spp += (vp[i]! - mp) ** 2;
    sbp += (vb[i]! - mb) * (vp[i]! - mp);
  }
  // The speed's slope against the water's near 1 and clearly correlated; without the force the boat hardly moves.
  expect(Math.abs(sbp / spp - 1)).toBeLessThan(0.2);
  expect(sbp / Math.sqrt(sbb * spp)).toBeGreaterThan(0.8);
  // No steady drift downwards (the convective part removes it).
  expect(Math.abs(mb)).toBeLessThan(0.05);
});

// On the surface at 3 knots in a moderate sea (waves towards 070) the boat could not hold 000 (the rudder hard over,
// 30° off) nor turn to 070 (100° off after 400 s): the Froude–Krylov part of the waves' force, faded in with the
// slice's immersion, gave a mean yaw moment larger than the rudder's (src/sim/waveForces.ts).
for (const [from, to] of [[0, 70], [160, 250]] as const) {
  it(`on the surface at 3 knots in a moderate sea the boat holds ${from} and turns to ${to}`, () => {
    const DEG = Math.PI / 180;
    const c = new Controller(new Simulation({ area: 'atlantic', sea: 'moderate', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, heading: from * DEG, speed: 3 * (1852 / 3600) }));
    c.crewTakesAll();
    c.submit({ kind: 'setHeading', heading: from }, 'keyboard');
    // The shaft by hand at the revolutions for 3 knots: the crew steers, but cannot run the engine up for the turn
    // (`CONN.steerSpeed`), so that this is the boat's own answer.
    c.submit({ kind: 'setRpm', rpm: Math.round(60 * c.sim.rpsForSpeed(3 * (1852 / 3600), c.sim.y[2]!)) }, 'keyboard');
    const off = (course: number) => Math.abs(((c.sim.kinematics().heading / DEG - course + 540) % 360) - 180);
    let mean = 0;
    let hard = 0;
    for (let i = 0; i < 12000; i++) {
      c.step();
      if (i < 6000) continue;
      mean += off(from) / 6000;
      if (Math.abs(c.sim.commands.rudder) > 24 * DEG) hard += 1 / 6000;
    }
    // Measured 4° and 1° (before: 32° and 19°, the rudder hard over all the time).
    expect(mean).toBeLessThan(10);
    expect(hard).toBeLessThan(0.7);
    c.submit({ kind: 'setHeading', heading: to }, 'keyboard');
    let done = -1;
    for (let i = 1; i <= 24000 && done < 0; i++) {
      c.step();
      if (off(to) < 3) done = i / 100;
    }
    // Measured 166 s and 149 s (in a calm 123 s; before: never, and 121 s).
    expect(done).toBeGreaterThan(0);
    const u = c.sim.kinematics().u / (1852 / 3600);
    expect(u).toBeGreaterThan(2);
    expect(u).toBeLessThan(4);
  });
}
