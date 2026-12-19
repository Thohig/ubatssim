/**
 * The modelled ships (public/models/fartyg.glb): each kind has its hull, superstructure and lights, the hull has
 * the size of the collision's prism, and the parts are fitted to a ship of another size.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { VesselKind } from '../src/sim/vessel';
import { vesselHull } from '../src/sim/vesselHull';
import { freighter } from '../src/control/areas';
import { SHIP_LIGHTS, shipFit, shipParts } from '../src/render/vessels';

interface GltfJson {
  nodes: { name: string; translation?: [number, number, number]; rotation?: number[]; scale?: number[]; mesh?: number }[];
  meshes: { name: string; primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
  materials: { name: string }[];
  extensionsUsed?: string[];
}

/** The JSON chunk of the binary glTF file. */
function readGlb(): GltfJson {
  const data = readFileSync('public/models/fartyg.glb');
  expect(data.toString('latin1', 0, 4)).toBe('glTF');
  const length = data.readUInt32LE(12);
  expect(data.toString('latin1', 16, 20)).toBe('JSON');
  return JSON.parse(data.toString('utf8', 20, 20 + length)) as GltfJson;
}

/** The size each kind is built at [m]: length, beam, draught (the typical ships of src/control/areas.ts). */
const BUILT: Record<VesselKind, [number, number, number]> = {
  freighter: [130, 130 * 0.155, 130 * 0.06],
  ferry: [100, 17, 4.5],
  fishing: [18, 6, 3],
  sail: [11, 3.6, 1.9],
};
const KINDS = Object.keys(BUILT) as VesselKind[];

const gltf = readGlb();
const node = (name: string) => gltf.nodes.find((n) => n.name === name)!;
const at = (name: string) => new THREE.Vector3().fromArray(node(name).translation ?? [0, 0, 0]);
/** The bounding box of a mesh node's positions, in the node's own frame. */
function bounds(name: string): THREE.Box3 {
  const acc = gltf.accessors[gltf.meshes[node(name).mesh!]!.primitives[0]!.attributes.POSITION!]!;
  return new THREE.Box3(new THREE.Vector3().fromArray(acc.min!), new THREE.Vector3().fromArray(acc.max!));
}

/** A stand-in for the loaded scene: a box with the file's bounds per mesh and an empty per light, at the file's places. */
function fakeScene(): THREE.Group {
  const g = new THREE.Group();
  for (const n of gltf.nodes) {
    let o: THREE.Object3D = new THREE.Object3D();
    if (n.mesh !== undefined) {
      const b = bounds(n.name);
      const size = b.getSize(new THREE.Vector3());
      const geo = new THREE.BoxGeometry(size.x, size.y, size.z);
      geo.translate(...b.getCenter(new THREE.Vector3()).toArray());
      o = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    }
    o.name = n.name;
    o.position.copy(at(n.name));
    g.add(o);
  }
  return g;
}

describe('fartyg.glb', () => {
  it('has a hull, a superstructure and four lights per kind, unrotated and unscaled', () => {
    const want = KINDS.flatMap((k) => [`${k}Hull`, `${k}Top`, ...SHIP_LIGHTS.map((l) => `${k}Light${l}`)]);
    expect(gltf.nodes.map((n) => n.name).sort()).toEqual(want.sort());
    for (const n of gltf.nodes) {
      expect(n.rotation, n.name).toBeUndefined();
      expect(n.scale, n.name).toBeUndefined();
      expect(n.mesh !== undefined, n.name).toBe(!n.name.includes('Light'));
    }
  });

  it('has hulls with the length, beam and draught of the collision’s prism, around the waterline amidships', () => {
    for (const k of KINDS) {
      const [L, B, T] = BUILT[k];
      const b = bounds(`${k}Hull`);
      expect(b.min.z, k).toBeCloseTo(-L / 2, 2);
      expect(b.max.z, k).toBeCloseTo(L / 2, 2);
      expect(b.min.x, k).toBeCloseTo(-B / 2, 2);
      expect(b.max.x, k).toBeCloseTo(B / 2, 2);
      expect(b.min.y, k).toBeCloseTo(-T, 2);
      // The deck is the prism's freeboard; the yacht's is lower.
      const deck = at(`${k}Top`).y - at(`${k}Hull`).y;
      const freeboard = vesselHull({ ...freighter('a', 'A', [[0, 0]]), length: L, beam: B, draft: T }).freeboard;
      if (k === 'sail') expect(deck).toBeLessThan(freeboard);
      else expect(deck, k).toBeCloseTo(freeboard, 3);
    }
  });

  it('keeps the superstructure and the lights within the hull’s length and beam', () => {
    for (const k of KINDS) {
      const [L, B] = BUILT[k];
      const hull = at(`${k}Hull`);
      const top = bounds(`${k}Top`).translate(at(`${k}Top`).sub(hull));
      expect(top.min.x, k).toBeGreaterThanOrEqual(-B / 2 - 0.01);
      expect(top.max.x, k).toBeLessThanOrEqual(B / 2 + 0.01);
      expect(top.min.z, k).toBeGreaterThanOrEqual(-L / 2);
      expect(top.max.z, k).toBeLessThanOrEqual(L / 2);
      const [mast, port, starboard, stern] = SHIP_LIGHTS.map((l) => at(`${k}Light${l}`).sub(hull)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
      expect(mast.x, k).toBeCloseTo(0, 5);
      // The masthead light is the highest thing on board.
      expect(mast.y, k).toBeGreaterThan(top.max.y - 0.5);
      expect(port.x, k).toBeLessThan(0);
      expect(starboard.x, k).toBeCloseTo(-port.x, 5);
      expect(starboard.z, k).toBeCloseTo(port.z, 5);
      // Bow is −Z: the stern light is at the stern.
      expect(stern.z, k).toBeCloseTo(L / 2, 2);
    }
  });

  it('is small: positions, normals and vertex colours only, one material, Draco-compressed', () => {
    let triangles = 0;
    for (const m of gltf.meshes) {
      expect(m.primitives).toHaveLength(1);
      expect(Object.keys(m.primitives[0]!.attributes).sort(), m.name).toEqual(['COLOR_0', 'NORMAL', 'POSITION']);
      triangles += gltf.accessors[m.primitives[0]!.indices]!.count / 3;
    }
    expect(triangles).toBeLessThan(6000);
    expect(gltf.materials.map((m) => m.name)).toEqual(['ship']);
    expect(gltf.extensionsUsed).toEqual(['KHR_draco_mesh_compression']);
  });
});

describe('shipParts and shipFit', () => {
  it('reads each kind’s size, deck and lights from the scene', () => {
    const scene = fakeScene();
    for (const k of KINDS) {
      const [L, B, T] = BUILT[k];
      const p = shipParts(scene, k)!;
      expect(p.length, k).toBeCloseTo(L, 2);
      expect(p.beam, k).toBeCloseTo(B, 2);
      expect(p.draft, k).toBeCloseTo(T, 2);
      expect(p.lights).toHaveLength(4);
      // Relative to the hull: the kinds stand side by side in the file.
      expect(p.lights[0]!.x).toBeCloseTo(0, 5);
    }
  });

  it('gives null when a part is missing', () => {
    const scene = fakeScene();
    scene.remove(scene.getObjectByName('ferryLightStern')!);
    expect(shipParts(scene, 'ferry')).toBeNull();
    expect(shipParts(scene, 'freighter')).not.toBeNull();
  });

  it('fits a ship of the built size unchanged', () => {
    const p = shipParts(fakeScene(), 'freighter')!;
    const fit = shipFit(p, { length: 130, beam: 130 * 0.155, draft: 130 * 0.06 });
    expect(fit.hull.distanceTo(new THREE.Vector3(1, 1, 1))).toBeLessThan(1e-4);
    expect(fit.top.distanceTo(new THREE.Vector3(1, 1, 1))).toBeLessThan(1e-4);
    expect(fit.deck).toBeCloseTo(p.deck, 4);
    const l = p.lights[1]!;
    const [x, y, z] = fit.at(l);
    expect(new THREE.Vector3(x, y, z).distanceTo(l)).toBeLessThan(1e-3);
  });

  it('scales the hull to another ship’s length, beam and draught, with the superstructure on its deck', () => {
    const p = shipParts(fakeScene(), 'ferry')!;
    // A long ferry: the draught is capped (areas.ts), so the hull is not scaled evenly.
    const d = { length: 160, beam: 160 * 0.17, draft: 6.5 };
    const fit = shipFit(p, d);
    expect(p.length * fit.hull.z).toBeCloseTo(d.length, 2);
    expect(p.beam * fit.hull.x).toBeCloseTo(d.beam, 2);
    expect(p.draft * fit.hull.y).toBeCloseTo(d.draft, 2);
    // The deck follows the hull, which is the collision's freeboard for that draught.
    expect(fit.deck).toBeCloseTo(vesselHull({ ...freighter('a', 'A', [[0, 0]]), ...d }).freeboard, 2);
    // The superstructure keeps its shape along the length and stands on the deck.
    expect(fit.top.y).toBeCloseTo(fit.top.z, 6);
    const stern = fit.at(p.lights[3]!);
    expect(stern[2]).toBeCloseTo(d.length / 2, 2);
    expect(stern[1]).toBeGreaterThan(fit.deck);
    const port = fit.at(p.lights[1]!);
    expect(port[0]).toBeCloseTo(-d.beam / 2, 2);
  });
});
