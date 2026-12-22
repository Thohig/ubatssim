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

  it('running onto a shelving bottom is one grounding with one hole, however many times the keel touches', () => {
    // 80 m of water shelving up 1 m in 10 from north 100; the boat at 20 m and 4 m/s with the shaft turning.
    const shelf: GroundDepth = (n) => (n > 100 ? 80 - 0.1 * (n - 100) : 80);
    const sim = new Simulation({ current: noCurrent, ground: shelf, depth: 20, neutral: true, speed: 4, north: 560 });
    sim.commands.rps = 2;
    const dmg = sim.cfg.damage;
    let touches = 0;
    let was = false;
    let first: number | null = null;
    let leaks = 0;
    let largest = 0;
    for (let i = 0; i < 60 * 100; i++) {
      const speed = Math.hypot(sim.y[7]!, sim.y[8]!, sim.y[9]!);
      sim.step();
      const now = sim.groundContacts > 0;
      if (now && !was) {
        touches++;
        first ??= speed;
      }
      was = now;
      leaks += sim.systems.flooding.drainEvents().filter((e) => e.kind === 'leak').length;
      largest = Math.max(largest, sim.systems.flooding.compartments.reduce((a, c) => a + c.holeArea, 0));
    }
    // The keel lifts off and comes down again a few seconds later: before, each touch made its own hole.
    expect(touches).toBeGreaterThan(1);
    expect(first).toBeGreaterThan(3);
    expect(leaks).toBe(1);
    const one = dmg.groundingHole * (first! / dmg.groundingSpeed) ** 2;
    expect(largest).toBeGreaterThan(0.9 * one);
    expect(largest).toBeLessThanOrEqual(one * 1.0001);
  });

  it('a second grounding later is a new one, and a harder touch in the same grounding makes the hole that much larger', () => {
    const sim = new Simulation({ current: noCurrent, ground: () => 5000, depth: 50, neutral: true });
    const f = sim.systems.flooding;
    const dmg = sim.cfg.damage;
    // The holes as they are made (the crew's plugging shrinks them at once).
    const made: number[] = [];
    const damage = f.damage.bind(f);
    f.damage = (id, area, cause) => {
      made.push(area);
      damage(id, area, cause);
    };
    /** The flooding's own step, with the boat going ahead at `u` m/s and touching the bottom or not. */
    const tick = (u: number, grounded: boolean) => {
      const y = Float64Array.from(sim.y);
      y[7] = u;
      sim.y = y;
      sim.groundContacts = grounded ? 1 : 0;
      f.update(0.01);
    };
    tick(2, true);
    expect(made).toHaveLength(1);
    expect(made[0]).toBeCloseTo(dmg.groundingHole * 4, 12);
    // Off the bottom for a second and down again harder: the hole grows to that of the harder touch.
    for (let i = 0; i < 100; i++) tick(3, false);
    tick(3, true);
    expect(made).toHaveLength(2);
    expect(made[0]! + made[1]!).toBeCloseTo(dmg.groundingHole * 9, 12);
    // And again more gently: nothing more.
    for (let i = 0; i < 100; i++) tick(2, false);
    tick(2, true);
    expect(made).toHaveLength(2);
    // Afloat for longer than the episode and aground again: a new grounding with its own hole.
    for (let i = 0; i < (dmg.groundingEpisode + 1) * 100; i++) tick(2, false);
    tick(2, true);
    expect(made).toHaveLength(3);
    expect(made[2]).toBeCloseTo(dmg.groundingHole * 4, 12);
  });
});
