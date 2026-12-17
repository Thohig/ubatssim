import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FAR_PATCH, NEAR_PATCH, nearCentreFor } from '../src/render/terrain';
import { shipAttitude } from '../src/render/vessels';
import { drawnElevation, waveFade } from '../src/render/waveShader';
import { MenuMusic } from '../src/audio/menuMusic';
import { SEA_STATES } from '../src/sim/config/seaStates';
import { waveComponents, waveElevation } from '../src/sim/waves';

describe('terrain patches', () => {
  /** The boat sails a long, winding path; the far patch follows the near one as terrain.ts does. */
  const sail = (visit: (boat: [number, number], near: [number, number]) => void) => {
    let near: [number, number] | null = null;
    for (let i = 0; i <= 20000; i++) {
      const s = i * 1.7;
      const boat: [number, number] = [s * 0.8 + 900 * Math.sin(s / 2000), s * 0.5 - 700 * Math.cos(s / 1300)];
      near = nearCentreFor(near, boat[0], boat[1]) ?? near;
      visit(boat, near!);
    }
  };

  it('the far patch is centred on the near patch on a grid of whole cells of both, so its hole lies under the near patch', () => {
    const farCell = FAR_PATCH.size / FAR_PATCH.segments;
    const nearCell = NEAR_PATCH.size / NEAR_PATCH.segments;
    expect(NEAR_PATCH.snap % farCell).toBe(0);
    expect(NEAR_PATCH.snap % nearCell).toBe(0);
    expect(FAR_PATCH.holeHalf).toBeLessThan(NEAR_PATCH.size / 2);
    // Re-centring always moves (the snapped centre differs from the old one).
    expect(NEAR_PATCH.recentre).toBeGreaterThanOrEqual(NEAR_PATCH.snap / 2);
    sail((boat, near) => {
      expect(Math.abs(near[0] % NEAR_PATCH.snap)).toBe(0);
      expect(Math.abs(boat[0] - near[0])).toBeLessThanOrEqual(NEAR_PATCH.recentre);
      expect(Math.abs(boat[1] - near[1])).toBeLessThanOrEqual(NEAR_PATCH.recentre);
    });
  });

  it('the far terrain reaches beyond the day visibility in every direction', () => {
    const dayFog = 0.00013; // PALETTES.day.airFog
    const reach = FAR_PATCH.size / 2 - NEAR_PATCH.recentre;
    // FogExp2 lets through under 2 % of the land's colour at the edge.
    expect(Math.exp(-((dayFog * reach) ** 2))).toBeLessThan(0.02);
    expect(reach).toBeGreaterThan(2 / dayFog);
  });

  it('the near patch keeps detail at least 550 m ahead of the boat', () => {
    expect(NEAR_PATCH.size / 2 - NEAR_PATCH.recentre).toBeGreaterThanOrEqual(550);
  });
});

describe('a sinking ship', () => {
  const bowY = (heading: number, sunk: number) => {
    const o = new THREE.Object3D();
    shipAttitude(o, heading, sunk, 0);
    o.updateMatrixWorld();
    return new THREE.Vector3(0, 0, -50).applyMatrix4(o.matrixWorld);
  };
  const starboardY = (heading: number, sunk: number) => {
    const o = new THREE.Object3D();
    shipAttitude(o, heading, sunk, 0);
    o.updateMatrixWorld();
    return new THREE.Vector3(10, 0, 0).applyMatrix4(o.matrixWorld).y;
  };

  it('settles by the stern on any heading, without rolling', () => {
    for (const h of [0, Math.PI / 2, Math.PI, 4.2]) {
      const bow = bowY(h, 0.8);
      expect(bow.y).toBeGreaterThan(10);
      expect(Math.abs(starboardY(h, 0.8))).toBeLessThan(1e-9);
      // The bow still points along the heading (north = −Z, east = +X).
      const a = Math.atan2(bow.x, -bow.z);
      expect(Math.sin(a)).toBeCloseTo(Math.sin(h), 9);
      expect(Math.cos(a)).toBeCloseTo(Math.cos(h), 9);
    }
  });

  it('afloat it lies level', () => {
    expect(bowY(1.3, 0).y).toBeCloseTo(0, 9);
  });
});

describe('the sea surface where things float', () => {
  const comps = waveComponents(SEA_STATES.rough);
  const half = 280;

  it('fades like the shader', () => {
    expect(waveFade(0, 0, half)).toBe(1);
    expect(waveFade(200, -100, half)).toBe(1);
    expect(waveFade(half, 0, half)).toBe(0);
    expect(waveFade(0, -1000, half)).toBe(0);
    expect(waveFade(half * 0.925, 0, half)).toBeCloseTo(0.5, 9);
  });

  it('is the physics\' waves near the grid centre and flat beyond the wave grid', () => {
    const n0 = 1200;
    const e0 = -340;
    const t = 321.5;
    for (const [dn, de] of [[0, 0], [100, -150], [-230, 30]] as const) {
      expect(drawnElevation(comps, t, n0, e0, half, n0 + dn, e0 + de)).toBe(waveElevation(comps, n0 + dn, e0 + de, t));
    }
    let maxFar = 0;
    let maxWave = 0;
    for (let i = 0; i < 200; i++) {
      const n = n0 + 1000 + i * 7;
      maxFar = Math.max(maxFar, Math.abs(drawnElevation(comps, t, n0, e0, half, n, e0 + i * 3)));
      maxWave = Math.max(maxWave, Math.abs(waveElevation(comps, n, e0 + i * 3, t)));
    }
    expect(maxWave).toBeGreaterThan(1);
    expect(maxFar).toBe(0);
  });

  it('a calm sea is flat', () => {
    expect(drawnElevation([], 10, 0, 0, half, 5, 5)).toBe(0);
  });
});

describe('the menu music\'s ping', () => {
  /** A minimal Web Audio stand-in that records the oscillators and whether they start. */
  const fakeContext = () => {
    const oscs: { started: boolean; freq: number }[] = [];
    const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {} });
    const node = () => ({ connect() {}, disconnect() {}, gain: param() });
    const ctx = {
      currentTime: 0,
      state: 'running',
      createGain: () => node(),
      createOscillator: () => {
        const rec = { started: false, freq: 0 };
        oscs.push(rec);
        const frequency = param();
        return {
          ...node(),
          type: 'sine',
          frequency: new Proxy(frequency, { set: (t, k, v) => ((t as Record<string, unknown>)[k as string] = v, k === 'value' && (rec.freq = v as number), true) }),
          start() { rec.started = true; },
          stop() {},
        };
      },
    };
    return { ctx, oscs };
  };

  it('starts both of its detuned oscillators', () => {
    const music = new MenuMusic();
    const { ctx, oscs } = fakeContext();
    const m = music as unknown as { ctx: unknown; far: unknown; play(e: unknown, at: number): void };
    m.ctx = ctx;
    m.far = ctx.createGain();
    m.play({ kind: 'ping', t: 0, freq: 440 }, 0);
    expect(oscs.length).toBe(3);
    expect(oscs.every((o) => o.started)).toBe(true);
    expect(oscs.some((o) => Math.abs(o.freq - 440 * 1.003) < 1e-9)).toBe(true);
  });
});
