import { describe, expect, it } from 'vitest';
import type { TankDef } from '../src/sim/config/submarine';
import { chordWidth, compartmentFreeSurface, freeSurfaceMoment, rectSurface, tankFreeSurface } from '../src/sim/freeSurface';
import type { Vec3 } from '../src/sim/math/vec3';
import { Simulation } from '../src/sim/simulation';

// A3, from the Swift port (FriYtaTests, milestone 9): the free liquid surface, tested against the formula for
// the righting arm, BG − ρ·i/Δ. The bounds are the Swift tests'.
const g = 9.81;
/** Gravity's direction in the body at heel φ and pitch θ (Fossen: n = (−sin θ, sin φ cos θ, cos φ cos θ)). */
const down = (phi: number, theta: number): Vec3 => [-Math.sin(theta), Math.sin(phi) * Math.cos(theta), Math.cos(phi) * Math.cos(theta)];
const tank = (shape: TankDef['shape'], volume: number): TankDef => ({ id: 't', name: 't', kind: 'trim', position: [0, 0, 0], shape, volume, initialFill: 0 });

describe('the free liquid surface', () => {
  it('a half-full box: the moment is ρ·g·i·sin φ in heel and ρ·g·i·sin θ in pitch, towards the tilt', () => {
    const def = tank({ type: 'box', size: [6, 3, 1.2] }, 20);
    const rho = 1025;
    const s = tankFreeSurface(def, 10, rho)!;
    expect(Math.abs(s.ix - (6 * 27) / 12)).toBeLessThan(1e-12);
    expect(Math.abs(s.iy - (3 * 216) / 12)).toBeLessThan(1e-12);
    const phi = (2 * Math.PI) / 180;
    const k = freeSurfaceMoment([s], down(phi, 0), g);
    expect(Math.abs(k[0] - rho * g * s.ix * Math.sin(phi))).toBeLessThan(1e-9 * k[0]);
    expect(k[0]).toBeGreaterThan(0); // heels to starboard: the water goes there and heels it more
    const theta = (1 * Math.PI) / 180;
    const m = freeSurfaceMoment([s], down(0, theta), g);
    expect(Math.abs(m[1] - rho * g * s.iy * Math.sin(theta))).toBeLessThan(1e-9 * m[1]);
    expect(m[1]).toBeGreaterThan(0); // bow up: the water goes aft and lifts the bow more
  });

  it('an empty and a full tank have no free surface; the box fades in near the edges, the cylinder by the chord', () => {
    const box = tank({ type: 'box', size: [3, 2.5, 1] }, 7.5);
    expect(tankFreeSurface(box, 0, 1025)).toBeNull();
    expect(tankFreeSurface(box, 7.5, 1025)).toBeNull();
    const half = tankFreeSurface(box, 3.75, 1025)!.ix;
    expect(Math.abs(tankFreeSurface(box, 7.5 * 0.99, 1025)!.ix - half / 2)).toBeLessThan(1e-9 * half);
    const cyl: TankDef = { ...tank({ type: 'cylinder', length: 6, radius: 2.8 }, 110), kind: 'mainBallast' };
    expect(Math.abs(tankFreeSurface(cyl, 55, 1025)!.width - 5.6)).toBeLessThan(1e-12);
    expect(tankFreeSurface(cyl, 110, 1025)).toBeNull();
    expect(tankFreeSurface(cyl, 109.9, 1025)!.width).toBeLessThan(0.5);
    expect(chordWidth(3, 0)).toBe(0);
    expect(chordWidth(3, 6)).toBe(0);
  });

  it('the shift stops at a sixth of the surface when the boat tilts a lot', () => {
    const s = rectSurface(1000, 1, 3, 2);
    const n = down(0, (60 * Math.PI) / 180);
    const m = freeSurfaceMoment([s], n, g);
    expect(Math.abs(m[1] - 0.5 * 1000 * g * n[2])).toBeLessThan(1e-9); // δx = −3/6
    expect(freeSurfaceMoment([s], [0, 1, 0], g)).toEqual([0, 0, 0]); // on its side
  });

  it("the boat: the tanks' surfaces take ~4 % of BG in heel and ~12 % in pitch; a half-flooded control room almost all of pitch's", () => {
    const sim = new Simulation({ depth: 50, designTrim: true });
    // The trim tanks and the compensating tank, not the full main ballast.
    expect(sim.freeSurfaces.length).toBe(3);
    const delta = sim.massProperties.mass;
    const rho = sim.water.rhoSurface;
    const bg = sim.cfg.design.bg;
    const rx = sim.freeSurfaces.reduce((a, s) => a + rho * s.ix, 0) / delta;
    const ry = sim.freeSurfaces.reduce((a, s) => a + rho * s.iy, 0) / delta;
    expect(rx / bg).toBeGreaterThan(0.03);
    expect(rx / bg).toBeLessThan(0.06);
    expect(ry / bg).toBeGreaterThan(0.09);
    expect(ry / bg).toBeLessThan(0.15);
    const control = sim.cfg.compartments.find((c) => c.id === 'control')!;
    const floodable = sim.systems.flooding.compartments.find((c) => c.id === 'control')!.volume;
    const room = compartmentFreeSurface(control.xRange[1] - control.xRange[0], sim.cfg.hull.pressureHullRadius, floodable / 2, floodable, rho)!;
    const ryRoom = (rho * room.iy) / (delta + room.mass);
    expect(ryRoom / bg).toBeGreaterThan(0.8);
  });

  it('a leak gives the compartment a free surface in the simulation', () => {
    const surfaceAfter = (flood: boolean) => {
      const sim = new Simulation({ depth: 50, designTrim: true });
      if (flood) sim.systems.flooding.damage('control', 0.02, undefined);
      for (let i = 0; i < 60 * 100; i++) sim.step();
      return sim.freeSurfaces.reduce((a, s) => a + s.iy, 0);
    };
    expect(surfaceAfter(true)).toBeGreaterThan(surfaceAfter(false) + 100);
  });
});
