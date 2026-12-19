/**
 * The modelled boat (public/models/ubat.glb): its parts sit where the configuration says, and they replace the
 * primitives of the submarine model.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SUBMARINE } from '../src/sim/config/submarine';
import type { Vec3 } from '../src/sim/math/vec3';
import { bodyToLocal } from '../src/render/coords';
import { applyHullParts, buildSubmarineModel, HULL_PARTS, PAINT_BASE, updateSubmarineModel } from '../src/render/submarineModel';

interface GltfJson {
  nodes: { name: string; translation?: [number, number, number]; rotation?: number[]; scale?: number[]; mesh: number }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { count: number }[];
  materials: { name: string; pbrMetallicRoughness: { baseColorFactor: [number, number, number, number] } }[];
  extensionsUsed?: string[];
}

/** The JSON chunk of the binary glTF file. */
function readGlb(): GltfJson {
  const data = readFileSync('public/models/ubat.glb');
  expect(data.toString('latin1', 0, 4)).toBe('glTF');
  const length = data.readUInt32LE(12);
  expect(data.toString('latin1', 16, 20)).toBe('JSON');
  return JSON.parse(data.toString('utf8', 20, 20 + length)) as GltfJson;
}

/** A stand-in for the loaded scene: one small mesh per part, at the place the file gives it. */
function fakeParts(gltf: GltfJson): THREE.Group {
  const g = new THREE.Group();
  for (const n of gltf.nodes) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    mesh.name = n.name;
    mesh.position.fromArray(n.translation ?? [0, 0, 0]);
    g.add(mesh);
  }
  return g;
}

const cfg = SUBMARINE;
const fin = (id: string) => cfg.fins.find((f) => f.id === id)!.position as Vec3;
/** Where each part's origin belongs, body frame. */
const ORIGINS: Record<(typeof HULL_PARTS)[number], Vec3> = {
  outerHull: [0, 0, 0],
  sail: cfg.hull.sail.position,
  rudder: fin('rudder'),
  sternPlanes: fin('sternPlanes'),
  propeller: cfg.propulsion.position,
  periscopeMast: cfg.periscope.base,
  periscopeHead: cfg.periscope.base,
  radarMast: cfg.radar.base,
  radarHead: cfg.radar.base,
  snorkelMast: cfg.snorkel.base,
  snorkelHead: cfg.snorkel.base,
};

describe('The modelled boat (ubat.glb)', () => {
  const gltf = readGlb();

  it('has every part, unrotated and unscaled, with its origin where the configuration has it', () => {
    expect(gltf.nodes.map((n) => n.name).sort()).toEqual([...HULL_PARTS].sort());
    for (const n of gltf.nodes) {
      expect(n.rotation, n.name).toBeUndefined();
      expect(n.scale, n.name).toBeUndefined();
      const want = bodyToLocal(ORIGINS[n.name as (typeof HULL_PARTS)[number]]);
      const at = n.translation ?? [0, 0, 0];
      expect(at[0], n.name).toBeCloseTo(want.x, 5);
      expect(at[1], n.name).toBeCloseTo(want.y, 5);
      expect(at[2], n.name).toBeCloseTo(want.z, 5);
    }
  });

  it('keeps within the triangle budget and carries vertex colours', () => {
    let triangles = 0;
    for (const m of gltf.meshes) {
      expect(m.primitives).toHaveLength(1);
      const p = m.primitives[0]!;
      expect(Object.keys(p.attributes).sort()).toEqual(['COLOR_0', 'NORMAL', 'POSITION']);
      triangles += gltf.accessors[p.indices]!.count / 3;
    }
    expect(triangles).toBeLessThan(20000);
    expect(gltf.extensionsUsed).toEqual(['KHR_draco_mesh_compression']);
  });

  it('has the materials of the game: the paint base for hull and sail, the game’s own colour for the rest', () => {
    const m = buildSubmarineModel(cfg);
    expect(gltf.materials.map((x) => x.name).sort()).toEqual(['fins', 'outerHull', 'propeller', 'sail']);
    for (const x of gltf.materials) {
      const want = PAINT_BASE[x.name] !== undefined ? new THREE.Color(PAINT_BASE[x.name]!) : (m.materials[x.name] as THREE.MeshStandardMaterial).color;
      const [r, g, b] = x.pbrMetallicRoughness.baseColorFactor;
      expect(r, x.name).toBeCloseTo(want.r, 3);
      expect(g, x.name).toBeCloseTo(want.g, 3);
      expect(b, x.name).toBeCloseTo(want.b, 3);
    }
  });

  it('replaces the primitives, and the materials stay the model’s own', () => {
    const m = buildSubmarineModel(cfg);
    const parts = fakeParts(gltf);
    const materials = { ...m.materials };
    expect(applyHullParts(m, parts)).toBe(true);
    expect(m.modelled).toBe(true);
    const geo = (name: string) => (parts.getObjectByName(name) as THREE.Mesh).geometry;
    const hull = m.layers.outerHull.children[0] as THREE.Mesh;
    expect(hull.geometry).toBe(geo('outerHull'));
    expect(hull.material).toBe(materials.outerHull);
    expect(m.sail.geometry).toBe(geo('sail'));
    expect(m.sail.position.distanceTo(bodyToLocal(cfg.hull.sail.position))).toBeLessThan(1e-5);
    for (const [pivot, name, mat] of [
      [m.rudderPivot, 'rudder', 'fins'],
      [m.planesPivot, 'sternPlanes', 'fins'],
      [m.propeller, 'propeller', 'propeller'],
    ] as const) {
      expect(pivot.children).toHaveLength(1);
      const mesh = pivot.children[0] as THREE.Mesh;
      expect(mesh.geometry).toBe(geo(name));
      expect(mesh.material).toBe(materials[mat]);
      expect(mesh.position.length()).toBe(0);
    }
    for (const key of ['outerHull', 'sail', 'fins', 'propeller']) expect(m.materials[key]!.vertexColors, key).toBe(true);
    expect(m.materials.pressureHull!.vertexColors).toBe(false);
    // Hull and sail take the paint base; fins and propeller keep their colour.
    const hex = (key: string) => (m.materials[key] as THREE.MeshStandardMaterial).color.getHex();
    expect(hex('outerHull')).toBe(PAINT_BASE.outerHull);
    expect(hex('sail')).toBe(PAINT_BASE.sail);
    expect(hex('fins')).toBe(0x3a434a);
  });

  it('leaves the primitives alone when a part is missing', () => {
    const m = buildSubmarineModel(cfg);
    const parts = fakeParts(gltf);
    parts.remove(parts.getObjectByName('propeller')!);
    const before = (m.layers.outerHull.children[0] as THREE.Mesh).geometry;
    expect(applyHullParts(m, parts)).toBe(false);
    expect(m.modelled).toBe(false);
    expect((m.layers.outerHull.children[0] as THREE.Mesh).geometry).toBe(before);
    expect(m.propeller.children.length).toBeGreaterThan(1);
  });

  it('slides the modelled masts up whole, head and mast together', () => {
    const m = buildSubmarineModel(cfg);
    applyHullParts(m, fakeParts(gltf));
    const raise = (f: number) => updateSubmarineModel(m, 0, 0, 0, f, cfg.periscope.extension, f, cfg.snorkel.extension, f, cfg.radar.extension);
    raise(0);
    for (const mesh of [m.periscopeMast, m.periscopeHead, m.radarMast, m.radarHead, m.snorkelMast, m.snorkelHead]) expect(mesh.visible).toBe(false);
    for (const f of [0.5, 1]) {
      raise(f);
      for (const [mast, head, c] of [
        [m.periscopeMast, m.periscopeHead, cfg.periscope],
        [m.radarMast, m.radarHead, cfg.radar],
        [m.snorkelMast, m.snorkelHead, cfg.snorkel],
      ] as const) {
        const foot = bodyToLocal(c.base);
        expect(mast.visible && head.visible).toBe(true);
        expect(mast.scale.y).toBe(1);
        expect(mast.position.x).toBeCloseTo(foot.x, 5);
        expect(mast.position.z).toBeCloseTo(foot.z, 5);
        expect(mast.position.y).toBeCloseTo(foot.y + f * c.extension, 5);
        expect(head.position.toArray()).toEqual(mast.position.toArray());
      }
    }
  });

  it('still raises the primitive masts by scaling them', () => {
    const m = buildSubmarineModel(cfg);
    updateSubmarineModel(m, 0, 0, 0, 1, cfg.periscope.extension, 1, cfg.snorkel.extension, 1, cfg.radar.extension);
    expect(m.periscopeMast.scale.y).toBe(cfg.periscope.extension);
    expect(m.periscopeHead.position.y).toBeCloseTo(m.periscopeMast.position.y + cfg.periscope.extension - 0.45, 6);
    expect(m.radarHead.position.y).toBeCloseTo(m.radarMast.position.y + cfg.radar.extension, 6);
    expect(m.snorkelHead.position.y).toBeCloseTo(m.snorkelMast.position.y + cfg.snorkel.extension - 0.35, 6);
  });
});
