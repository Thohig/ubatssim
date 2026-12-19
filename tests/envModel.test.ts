/**
 * What stands and swims in the sea, modelled (public/models/miljo.glb): the parts the game looks for, their
 * measures, and the budget, tightest for the trees and houses that are drawn in thousands.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SHELF_TERRAIN } from '../src/sim/config/terrain';
import { ENV_PARTS } from '../src/render/hullParts';

interface GltfJson {
  nodes: { name: string; translation?: [number, number, number]; rotation?: number[]; scale?: number[]; mesh?: number }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
  materials: { name: string }[];
  extensionsUsed?: string[];
}

const data = readFileSync('public/models/miljo.glb');
const gltf = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12))) as GltfJson;
const node = (name: string) => gltf.nodes.find((n) => n.name === name);
const prim = (name: string) => gltf.meshes[node(name)!.mesh!]!.primitives[0]!;
const tris = (name: string) => gltf.accessors[prim(name).indices]!.count / 3;
/** A mesh's bounds in the file's frame (x starboard, y up, z aft): [min, max]. */
function bounds(name: string): [[number, number, number], [number, number, number]] {
  const acc = gltf.accessors[prim(name).attributes.POSITION!]!;
  return [acc.min as [number, number, number], acc.max as [number, number, number]];
}

const WHALES = Object.values(ENV_PARTS.whales);
const BUOYS = Object.values(ENV_PARTS.buoys);
const MESHES = [
  ...WHALES.flatMap((k) => [`whale${k}Body`, `whale${k}Tail`]),
  ENV_PARTS.lighthouse,
  ...BUOYS,
  ...SHELF_TERRAIN.wrecks.map((_, i) => ENV_PARTS.wreck(i)),
  ENV_PARTS.tree,
  ENV_PARTS.house,
  ENV_PARTS.houseWindows,
];

describe('the modelled sea life, marks, wrecks, trees and houses', () => {
  it('is a Draco-compressed binary glTF file with every part, coloured by its vertices', () => {
    expect(data.toString('latin1', 0, 4)).toBe('glTF');
    expect(gltf.extensionsUsed).toContain('KHR_draco_mesh_compression');
    expect(gltf.materials.map((m) => m.name)).toEqual(['paint']);
    for (const name of MESHES) {
      expect(node(name), name).toBeDefined();
      expect(node(name)!.mesh, name).toBeDefined();
      expect(node(name)!.rotation, name).toBeUndefined();
      expect(node(name)!.scale, name).toBeUndefined();
      expect(prim(name).attributes.COLOR_0, name).toBeDefined();
    }
    for (const name of [ENV_PARTS.lighthouseLamp, ENV_PARTS.buoyLamp]) expect(node(name), name).toBeDefined();
  });

  it('has whales one metre long, nose forward, with the tail hinged aft', () => {
    for (const k of WHALES) {
      const [min, max] = bounds(`whale${k}Body`);
      expect(min[2], k).toBeCloseTo(-0.5, 2); // the nose, forward (−z)
      const joint = node(`whale${k}Tail`)!.translation!;
      expect(joint[2], k).toBeGreaterThan(0.3);
      expect(max[2], k).toBeCloseTo(joint[2], 2); // the body ends at the joint
      const [, tmax] = bounds(`whale${k}Tail`);
      expect(joint[2] + tmax[2], k).toBeGreaterThan(0.49);
      expect(joint[2] + tmax[2], k).toBeLessThan(0.53);
    }
    // The killer whale's fin is the tall one.
    expect(bounds('whaleWhistleBody')[1][1]).toBeGreaterThan(2 * bounds('whaleClicksBody')[1][1]);
  });

  it('has a lighthouse with its lamp in the lantern and buoys with theirs on top', () => {
    const [min, max] = bounds(ENV_PARTS.lighthouse);
    expect(min[1]).toBeLessThan(0); // its foot goes into the rock
    expect(max[1]).toBeGreaterThan(14);
    const lamp = node(ENV_PARTS.lighthouseLamp)!.translation!;
    expect(lamp[1]).toBeGreaterThan(12.5);
    expect(lamp[1]).toBeLessThan(13.7);
    const top = node(ENV_PARTS.buoyLamp)!.translation!;
    for (const b of BUOYS) {
      const [bmin, bmax] = bounds(b);
      expect(bmin[1], b).toBeLessThan(-1); // most of the float is under water
      expect(Math.abs(bmax[1] - top[1]), b).toBeLessThan(0.1);
    }
  });

  it('has each wreck in the measures the terrain has it', () => {
    SHELF_TERRAIN.wrecks.forEach((w, i) => {
      const [min, max] = bounds(ENV_PARTS.wreck(i));
      expect(max[2] - min[2], w.name).toBeCloseTo(w.length, 0);
      expect(-min[0], w.name).toBeCloseTo(w.beam / 2, 1); // the port side (a mast may lie over the other)
      // The hull is three quarters of the height, its keel a little into the mud.
      expect(min[1], w.name).toBeLessThan(0);
      expect(min[1], w.name).toBeGreaterThan(-0.1 * w.height);
      expect(max[1], w.name).toBeGreaterThan(0.675 * w.height);
      expect(max[1], w.name).toBeLessThan(1.4 * w.height);
    });
  });

  it('keeps the trees and houses as the primitives stood, and cheap', () => {
    const [tmin, tmax] = bounds(ENV_PARTS.tree);
    expect(tmin[1]).toBeCloseTo(0, 3);
    expect(tmax[1]).toBeGreaterThan(8.5);
    expect(tmax[1]).toBeLessThan(9.5);
    const [hmin, hmax] = bounds(ENV_PARTS.house);
    expect(hmin[1]).toBeCloseTo(0, 3);
    // Six metres wide and nine long under the eaves.
    expect(hmax[0]).toBeGreaterThanOrEqual(3);
    expect(hmax[0]).toBeLessThan(3.8);
    expect(hmax[2]).toBeGreaterThanOrEqual(4.5);
    expect(hmax[2]).toBeLessThan(5.2);
    // Up to 7000 trees and 900 houses are drawn.
    expect(tris(ENV_PARTS.tree)).toBeLessThanOrEqual(16);
    expect(tris(ENV_PARTS.house)).toBeLessThanOrEqual(48);
    expect(tris(ENV_PARTS.houseWindows)).toBeLessThanOrEqual(12);
  });

  it('stays small', () => {
    for (const k of WHALES) expect(tris(`whale${k}Body`) + tris(`whale${k}Tail`), k).toBeLessThan(600);
    expect(tris(ENV_PARTS.lighthouse)).toBeLessThan(1000);
    for (const b of BUOYS) expect(tris(b), b).toBeLessThan(500);
    SHELF_TERRAIN.wrecks.forEach((_, i) => expect(tris(ENV_PARTS.wreck(i))).toBeLessThan(800));
    expect(data.length).toBeLessThan(80_000);
  });
});
