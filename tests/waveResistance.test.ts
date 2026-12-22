/** The resistance of the boat's own waves: near the surface only, and the speeds it leaves. */
import { describe, expect, it } from 'vitest';
import { SUBMARINE as cfg } from '../src/sim/config/submarine';
import { waveResistance } from '../src/sim/hydrodynamics';
import { forecastTrack } from '../src/ui/forecast';
import { crewBoat, KN } from './manoeuvres';

const drag = (knots: number, depth: number) => -waveResistance(cfg, 1025, knots * KN, depth);
const hull = (knots: number) => -0.5 * 1025 * cfg.hull.length ** 2 * cfg.hydro.Xuu * (knots * KN) ** 2;

describe('the wave-making resistance', () => {
  it('is exactly zero from three diameters down, and small at periscope depth at the speeds used there', () => {
    for (const knots of [4, 12, 19]) {
      expect(waveResistance(cfg, 1025, knots * KN, cfg.hydro.waves.depth)).toBe(0);
      expect(waveResistance(cfg, 1025, knots * KN, 250)).toBe(0);
    }
    expect(drag(6, 13)).toBeLessThan(0.001 * hull(6));
    expect(drag(19, 13)).toBeLessThan(0.55 * hull(19));
  });

  it('grows steeply with the speed on the surface, levels off, and works against the way astern too', () => {
    expect(drag(4, 1.8)).toBeLessThan(0.02 * hull(4));
    expect(drag(11.4, 1.8)).toBeGreaterThan(2 * hull(11.4));
    expect(drag(19, 1.8)).toBeLessThan(6 * hull(19));
    expect(drag(-6, 1.8)).toBe(-drag(6, 1.8));
  });

  it('falls all the way down without a step', () => {
    let before = drag(19, 0);
    for (let d = 0.05; d < 20; d += 0.05) {
      const now = drag(19, d);
      expect(now).toBeLessThanOrEqual(before);
      expect(before - now).toBeLessThan(0.03 * drag(19, 0));
      before = now;
    }
  });
});

describe('the speeds on the surface', () => {
  const run = (knots: number, depth?: number, seconds = 200) => {
    const c = crewBoat({ depth, neutral: depth !== undefined, speed: Math.min(knots, 11) * KN });
    if (depth !== undefined) c.submit({ kind: 'setDepth', depth }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots }, 'keyboard');
    for (let i = 0; i < seconds * 100; i++) c.step();
    return c;
  };

  it('Full makes 11–12 knots at full power there, 19 submerged; Halv is held', () => {
    const top = run(19);
    expect(top.sim.kinematics().u / KN).toBeGreaterThan(11);
    expect(top.sim.kinematics().u / KN).toBeLessThan(12);
    expect(top.sim.telemetry().shaftPower).toBeGreaterThan(0.95 * cfg.propulsion.maxPower);
    expect(top.conn.plan().details.join(' ')).toContain('I ytläge når ubåten bara ~11 knop');
    expect(run(19, 50, 300).sim.kinematics().u / KN).toBeGreaterThan(18.5);
    const half = run(8);
    expect(half.sim.kinematics().u / KN).toBeCloseTo(8, 1);
    expect(half.conn.plan().details.join(' ')).not.toContain('I ytläge når');
  });

  it('the shaft speed for a speed is higher there than deep, and the same from three diameters down', () => {
    const sim = run(4, undefined, 1).sim;
    expect(sim.rpsForSpeed(10 * KN)).toBeGreaterThan(1.2 * sim.rpsForSpeed(10 * KN, 50));
    expect(sim.rpsForSpeed(10 * KN, 18.6)).toBe(sim.rpsForSpeed(10 * KN, 200));
  });

  it('the chart does not promise 19 knots on the surface', () => {
    const track = (depth: number) => forecastTrack({ at: [0, 0], heading: 0, course: 0, turnRate: 0, speed: 11 * KN, goalSpeed: 19 * KN, current: [0, 0], depth });
    expect(track(1.8).at(-1)!.at[0]).toBeLessThan(180 * 11.5 * KN);
    expect(track(50).at(-1)!.at[0]).toBeGreaterThan(180 * 14 * KN);
  });
});
