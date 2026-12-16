import { expect, it } from 'vitest';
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
