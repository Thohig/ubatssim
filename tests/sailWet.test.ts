/** The sail out of the water: its added mass, its force, the roll of a surfaced boat, and the crew stern first. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { rollOf, rotationToThree } from '../src/render/coords';
import { SUBMARINE as cfg } from '../src/sim/config/submarine';
import { hullDamping, sailAddedMassMatrix, sailWetness } from '../src/sim/hydrodynamics';
import { quatFromEuler, quatToMat3 } from '../src/sim/math/quat';
import { IDX } from '../src/sim/rigidBody';
import { Simulation } from '../src/sim/simulation';
import { crewBoat, KN } from './manoeuvres';

const DEG = Math.PI / 180;
const level = quatToMat3(quatFromEuler(0, 0, 0));

/** The peaks to starboard [°] and their times after the boat is let go at 15° of heel. */
function rollDecay(sim: Simulation, seconds: number): { peaks: number[]; period: number } {
  const y = sim.y.slice();
  y.set(quatFromEuler(15 * DEG, 0, 0), IDX.QUAT);
  sim.y = y;
  const peaks: number[] = [];
  const at: number[] = [];
  let [a, b] = [0, 15];
  for (let i = 0; i < seconds * 100; i++) {
    sim.step();
    const roll = sim.telemetry().roll / DEG;
    if (b > a && b >= roll && b > 0) {
      peaks.push(b);
      at.push(i / 100);
    }
    [a, b] = [b, roll];
  }
  return { peaks, period: (at[at.length - 1]! - at[0]!) / (at.length - 1) };
}

describe("the sail's wet part", () => {
  it('is 0 on the surface, 1 submerged, half with the water halfway up, and follows a wave and the pitch', () => {
    const { radius: r, sail } = cfg.hull;
    expect(sailWetness(cfg, [0, 0, 1.8], level)).toBe(0);
    expect(sailWetness(cfg, [0, 0, 13], level)).toBe(1);
    expect(sailWetness(cfg, [0, 0, r + sail.height / 2], level)).toBeCloseTo(0.5, 9);
    expect(sailWetness(cfg, [0, 0, r], level, 1)).toBeCloseTo(1 / sail.height, 9);
    // Bow down the sail, forward of midships, goes deeper.
    expect(sailWetness(cfg, [0, 0, r], quatToMat3(quatFromEuler(0, -10 * DEG, 0)))).toBeGreaterThan(0.2);
  });

  it('gives the added mass: none on the surface, all of it submerged, and as before when nothing is dry', () => {
    expect(sailAddedMassMatrix(cfg, 1025, 0).get(1, 1)).toBe(0);
    expect(sailAddedMassMatrix(cfg, 1025, 1).get(1, 1)).toBe(sailAddedMassMatrix(cfg, 1025).get(1, 1));
    const surfaced = new Simulation({});
    const deep = new Simulation({ depth: 50 });
    expect(deep.MA.get(1, 1) - surfaced.MA.get(1, 1)).toBeCloseTo(sailAddedMassMatrix(cfg, surfaced.water.rhoSurface).get(1, 1), 0);
  });
});

describe('the roll of a surfaced boat', () => {
  it('dies out slowly at zero speed: a period of ~8 s and about 5 % of critical damping; submerged faster', () => {
    const calm = { area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000 } as const;
    const up = rollDecay(new Simulation(calm), 45);
    expect(up.period).toBeGreaterThan(7);
    expect(up.period).toBeLessThan(9.5);
    const zeta = Math.log(up.peaks[0]! / up.peaks[4]!) / 4 / (2 * Math.PI);
    expect(zeta).toBeGreaterThan(0.04);
    expect(zeta).toBeLessThan(0.07);
    const down = rollDecay(new Simulation({ ...calm, depth: 50, neutral: true }), 25);
    expect(down.peaks[1]!).toBeLessThan(up.peaks[1]!);
  });

  it('in a rough beam sea it rolls 10–25°', () => {
    const c = crewBoat({ sea: 'rough', heading: 160 * DEG, speed: 6 * KN });
    c.submit({ kind: 'setSpeed', knots: 6 }, 'keyboard');
    c.submit({ kind: 'setHeading', heading: 160 }, 'keyboard');
    let most = 0;
    for (let i = 0; i < 20000; i++) {
      c.step();
      if (i % 10 === 0) most = Math.max(most, Math.abs(c.sim.telemetry().roll) / DEG);
    }
    expect(most).toBeGreaterThan(10);
    expect(most).toBeLessThan(25);
  });

  it('the bridge view knows the roll (`rollOf`), whatever the heading', () => {
    for (const heading of [0, 70, 200]) {
      const q = rotationToThree(quatToMat3(quatFromEuler(12 * DEG, 0, heading * DEG)));
      expect(rollOf(q) / DEG).toBeCloseTo(12, 6);
      // Leaning against all of it the horizon is level: the starboard side points neither up nor down.
      const upright = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rollOf(q)));
      expect(new THREE.Vector3(1, 0, 0).applyQuaternion(upright).y).toBeCloseTo(0, 9);
    }
  });
});

describe('the yaw damping of a boat lying still', () => {
  it('is gone with way on ahead, and stays astern', () => {
    const sim = new Simulation({ depth: 50 });
    const n = (u: number) => hullDamping(cfg, sim.hull, [u, 0, 0, 0, 0, 1e-4], 1025)[5]! / 1e-4;
    const speed = cfg.hydro.way.speed;
    const steady = (u: number) => 0.5 * 1025 * cfg.hull.length ** 4 * cfg.hydro.Nr * Math.abs(u);
    expect(n(0)).toBeCloseTo(cfg.hydro.lowSpeed.Nr, -6);
    expect(n(2 * speed) - steady(2 * speed)).toBeGreaterThan(0.02 * cfg.hydro.lowSpeed.Nr);
    expect(n(-2 * speed) - steady(2 * speed)).toBeLessThan(0.95 * cfg.hydro.lowSpeed.Nr);
  });
});

describe('the crew stern first on the surface', () => {
  const back = (knots: number, sea: 'calm' | 'moderate' = 'calm') => {
    const c = crewBoat({ sea });
    c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: -knots }, 'keyboard');
    return c;
  };
  const off = (h: number, to: number) => Math.abs(((h / DEG - to + 540) % 360) - 180);

  it('holds the course full astern in a calm', () => {
    const c = back(7);
    let most = 0;
    for (let i = 0; i < 50000; i++) {
      c.step();
      most = Math.max(most, off(c.sim.kinematics().heading, 0));
    }
    expect(c.sim.kinematics().u / KN).toBeLessThan(-6.3);
    expect(most).toBeLessThan(2);
  });

  it('goes ahead for an ordered turn of 60°, backs again and stays on the new course', () => {
    const c = back(6);
    for (let i = 0; i < 15000; i++) c.step();
    c.submit({ kind: 'setHeading', heading: 60 }, 'keyboard');
    for (let i = 0; i < 3000; i++) c.step();
    // Stern first the rudder gives a slide, not a turn (it used to lie hard over at 3 knots astern while the boat
    // came near the course once and then left it for good): the crew goes ahead for the turn.
    expect(c.conn.crewSpeed()).toEqual({ knots: 3, reason: 'fram för giren' });
    expect(c.conn.plan().details.join(' ')).toContain('går därför fram 3 knop');
    for (let i = 0; i < 30000; i++) c.step();
    // Backing again at the ordered speed, and on the course for the minutes that follow.
    expect(c.conn.crewSpeed()).toBeNull();
    expect(c.sim.kinematics().u / KN).toBeLessThan(-4);
    let most = 0;
    for (let i = 0; i < 30000; i++) {
      c.step();
      most = Math.max(most, off(c.sim.kinematics().heading, 60));
    }
    expect(most).toBeLessThan(4);
    expect(c.sim.kinematics().u / KN).toBeLessThan(-5.8);
    expect(c.log.filter((e) => e.text.startsWith('Akterut i ytläge vänder rodret inte ubåten'))).toHaveLength(1);
  });

  it('says so when the sea turns the boat whatever the rudder does', () => {
    const c = back(3, 'moderate');
    for (let i = 0; i < 20000; i++) c.step();
    expect(c.log.filter((e) => e.text.startsWith('Rodret räcker inte när ubåten backar'))).toHaveLength(1);
  });
});
