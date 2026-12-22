// The grounding's damping (src/sim/contact.ts, `SUBMARINE.contact`): a boat that runs head-on into a steep rock
// face stops against it, and a boat lying on the bottom lies still.
import { describe, expect, it } from 'vitest';
import type { GroundDepth } from '../src/sim/contact';
import { Simulation } from '../src/sim/simulation';

const noCurrent = { speed: 0, toward: 0, decay: 1 };

describe('grounding', () => {
  it('head-on into a steep rock face the boat stops; it is not thrown back at half its speed', () => {
    // 80 m of water, and from north 100 a face that rises 5 m per metre. The shaft is stopped.
    const wall: GroundDepth = (n) => (n > 100 ? 80 - 5 * (n - 100) : 80);
    for (const u0 of [2, 5]) {
      const sim = new Simulation({ current: noCurrent, ground: wall, depth: 50, neutral: true, speed: u0 });
      sim.commands.rps = 0;
      let hit: number | null = null;
      let back = 0;
      let before = 0;
      for (let i = 0; i < 60 * 100 && (hit === null || sim.t < hit + 5); i++) {
        if (hit === null) before = sim.kinematics().u;
        sim.step();
        if (hit === null && sim.groundContacts > 0) hit = sim.t;
        if (hit !== null) back = Math.min(back, sim.kinematics().u);
      }
      expect(hit, `${u0} m/s`).not.toBeNull();
      expect(before, `${u0} m/s`).toBeGreaterThan(0.6 * u0);
      // With the earlier damping (2·10⁶ N s/m, a fifth of critical for one point) it came back at 0.52 of the speed.
      expect(-back, `${u0} m/s`).toBeLessThan(0.25 * before);
    }
  });

  it('a heavy boat settles on a flat bottom and lies still, pressed in about a decimetre', () => {
    const sim = new Simulation({ current: noCurrent, ground: () => 56, depth: 50, designTrim: true, tankFills: { comp: 1 } });
    for (let i = 0; i < 150 * 100; i++) sim.step();
    expect(sim.groundContacts).toBeGreaterThan(4);
    // The keel is the hull radius below the axis: 56 − 3.1 = 52.9 m, plus the penetration.
    expect(sim.y[2]!).toBeGreaterThan(52.9);
    expect(sim.y[2]!).toBeLessThan(53.1);
    let moving = 0;
    for (let i = 0; i < 20 * 100; i++) {
      sim.step();
      moving = Math.max(moving, Math.abs(sim.y[9]!), Math.abs(sim.y[10]!), Math.abs(sim.y[11]!));
    }
    expect(moving).toBeLessThan(1e-6);
  });
});
