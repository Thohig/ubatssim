/**
 * Terrain rendering: a detailed patch around the submarine and a coarse
 * far patch out to the horizon, both re-centred in whole cells as the boat
 * moves. The patch data (heights, normals, colours: terrainBuild.ts) is
 * built in a Web Worker so the game does not stall; the first patch of an
 * area is built at once on the main thread, and so is everything when
 * workers are not available.
 */
import * as THREE from 'three';
import { AREAS, type AreaId } from '../sim/config/areas';
import { heightFunction, type HeightFn } from '../sim/terrain';
import { buildPatch, type PatchData, type PatchRequest } from './terrainBuild';
import type { WorkerRequest } from './terrainWorker';
import { ENV_PARTS, loadModel, partGeometry } from './hullParts';

/**
 * The detailed patch around the boat (8 m cells). It is re-centred when the
 * boat is more than `recentre` from its centre, on a grid of `snap`: whole
 * cells of both patches, so that no vertex swims.
 */
export const NEAR_PATCH = { size: 1600, segments: 200, snap: 240, recentre: 200 } as const;
/**
 * The coarse patch (120 m cells) out to where the day haze hides land
 * (FogExp2 0.00013 lets through under 2 % at 15.4 km), always centred on
 * the near patch and sunk 6 m inside `holeHalf` of its centre, so the near
 * patch covers that hole and nothing coarse shows through the detail.
 */
export const FAR_PATCH = { size: 31200, segments: 260, holeHalf: 760 } as const;

/** The centre the near patch should move to with the boat at (north, east), or null to stay. */
export function nearCentreFor(centre: readonly [number, number] | null, north: number, east: number): [number, number] | null {
  if (centre && Math.abs(north - centre[0]) <= NEAR_PATCH.recentre && Math.abs(east - centre[1]) <= NEAR_PATCH.recentre) return null;
  const snap = NEAR_PATCH.snap;
  return [Math.round(north / snap) * snap, Math.round(east / snap) * snap];
}

interface Patch {
  mesh: THREE.Mesh;
  geo: THREE.PlaneGeometry;
  size: number;
  segments: number;
  /** Drop applied to vertices inside the near patch (far patch only). */
  holeHalf: number;
  /** Centre of the data shown now, and of a build in progress. */
  centre: [number, number] | null;
  pending: [number, number] | null;
}

function makePatch(size: number, segments: number, holeHalf: number, mat: THREE.Material): Patch {
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position!.count * 3), 3));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, geo, size, segments, holeHalf, centre: null, pending: null };
}

export interface TerrainView {
  update(north: number, east: number): void;
  /** Switch to another area (rebuilds at once on the next update). */
  setArea(area: AreaId): void;
  /** Lit windows in the houses. */
  setNight(on: boolean): void;
}

const MAX_TREES = 7000;
const MAX_HOUSES = 900;
const HOUSE_COLOURS = [0x8b2e22, 0x7a2a20, 0xeeeae0] as const;

/** Trees and houses on the land around the boat (placed in terrainBuild.ts). */
function createScatter(scene: THREE.Scene) {
  const treeGeo = new THREE.ConeGeometry(2.2, 9, 7);
  treeGeo.translate(0, 4.5, 0);
  const trees = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ roughness: 1 }), MAX_TREES);
  trees.count = 0;
  trees.frustumCulled = false;
  const bodyGeo = new THREE.BoxGeometry(6, 4, 9);
  bodyGeo.translate(0, 2, 0);
  const roofGeo = new THREE.CylinderGeometry(3.6, 3.6, 9.4, 3, 1);
  roofGeo.rotateX(Math.PI / 2);
  roofGeo.rotateZ(Math.PI / 2);
  roofGeo.scale(1, 0.55, 1);
  roofGeo.translate(0, 4.9, 0);
  const winGeo = new THREE.BoxGeometry(6.1, 1, 1.2);
  winGeo.translate(0, 2.1, 0);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ roughness: 0.85 }), MAX_HOUSES);
  const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ color: 0x2d2b2a, roughness: 0.9 }), MAX_HOUSES);
  const windows = new THREE.InstancedMesh(winGeo, new THREE.MeshBasicMaterial({ color: 0xffd58a }), MAX_HOUSES);
  for (const m of [bodies, roofs, windows]) {
    m.count = 0;
    m.frustumCulled = false;
  }
  windows.visible = false;
  scene.add(trees, bodies, roofs, windows);
  // The modelled spruce and cottage (miljo.glb) take the primitives' place: shaded by their vertex colours, tinted
  // by the instance's colour, and the roof is part of the house. Few triangles each: they are drawn in thousands.
  void loadModel('miljo').then((m) => {
    const tree = m && partGeometry(m, ENV_PARTS.tree);
    const house = m && partGeometry(m, ENV_PARTS.house);
    const lit = m && partGeometry(m, ENV_PARTS.houseWindows);
    if (!tree || !house || !lit) return;
    for (const [mesh, g] of [[trees, tree], [bodies, house], [windows, lit]] as const) {
      mesh.geometry.dispose();
      (mesh as THREE.InstancedMesh<THREE.BufferGeometry>).geometry = g;
    }
    for (const mesh of [trees, bodies]) {
      (mesh.material as THREE.MeshStandardMaterial).vertexColors = true;
      (mesh.material as THREE.MeshStandardMaterial).needsUpdate = true;
    }
    roofs.visible = false;
  });
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const col = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  return {
    apply(d: PatchData, centre: [number, number], kind: string) {
      const ox = centre[1];
      const oz = -centre[0];
      const nt = Math.min(MAX_TREES, d.trees.length / 4);
      for (let i = 0; i < nt; i++) {
        const s = d.trees[i * 4 + 3]!;
        v.set(d.trees[i * 4]! + ox, d.trees[i * 4 + 1]!, d.trees[i * 4 + 2]! + oz);
        q.setFromAxisAngle(up, s * 17);
        m4.compose(v, q, sc.set(s, s * (0.8 + 0.4 * ((s * 7) % 1)), s));
        trees.setMatrixAt(i, m4);
        // Pine dark; on the Norwegian coast some lighter birch among them.
        col.setHex(kind !== 'archipelago' && (s * 13) % 1 > 0.6 ? 0x56703a : 0x2a3a22);
        trees.setColorAt(i, col);
      }
      trees.count = nt;
      trees.instanceMatrix.needsUpdate = true;
      if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
      const nh = Math.min(MAX_HOUSES, d.houses.length / 5);
      for (let i = 0; i < nh; i++) {
        const style = d.houses[i * 5 + 4]!;
        const k = style === 1 ? 0.65 : 1;
        v.set(d.houses[i * 5]! + ox, d.houses[i * 5 + 1]!, d.houses[i * 5 + 2]! + oz);
        q.setFromAxisAngle(up, d.houses[i * 5 + 3]!);
        m4.compose(v, q, sc.set(k, k, k));
        bodies.setMatrixAt(i, m4);
        roofs.setMatrixAt(i, m4);
        // Boathouses have no lit windows.
        if (style === 1) m4.scale(sc.set(0, 0, 0));
        windows.setMatrixAt(i, m4);
        bodies.setColorAt(i, col.setHex(HOUSE_COLOURS[style as 0 | 1 | 2] ?? HOUSE_COLOURS[0]));
      }
      for (const m of [bodies, roofs, windows]) {
        m.count = nh;
        m.instanceMatrix.needsUpdate = true;
      }
      if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    },
    clear() {
      trees.count = bodies.count = roofs.count = windows.count = 0;
    },
    setNight(on: boolean) {
      windows.visible = on;
    },
  };
}

export function createTerrain(scene: THREE.Scene): TerrainView {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const near = makePatch(NEAR_PATCH.size, NEAR_PATCH.segments, 0, mat);
  const far = makePatch(FAR_PATCH.size, FAR_PATCH.segments, FAR_PATCH.holeHalf, mat);
  scene.add(near.mesh, far.mesh);
  const scattered = createScatter(scene);

  let area: AreaId = 'westCoast';
  let height: HeightFn = heightFunction(AREAS[area].terrain);
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null; // build on the main thread instead
  }
  let nextId = 1;
  const jobs = new Map<number, { patch: Patch; centre: [number, number]; area: AreaId }>();

  const apply = (p: Patch, d: PatchData, centre: [number, number]) => {
    const pos = p.geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, d.heights[i]!);
    pos.needsUpdate = true;
    // Into the existing buffers: a new attribute each time would leave the old one on the graphics card.
    for (const [name, data] of [['normal', d.normals], ['color', d.colors]] as const) {
      const attr = p.geo.attributes[name] as THREE.BufferAttribute;
      (attr.array as Float32Array).set(data);
      attr.needsUpdate = true;
    }
    p.mesh.position.set(centre[1], 0, -centre[0]);
    p.centre = centre;
    if (p === near) scattered.apply(d, centre, AREAS[area].terrain.kind);
  };

  const same = (a: readonly [number, number] | null, b: readonly [number, number]) => !!a && a[0] === b[0] && a[1] === b[1];
  /** A near patch that waits for the far patch with the same centre, so the far hole moves with it. */
  let heldNear: { data: PatchData; centre: [number, number] } | null = null;
  const finish = (p: Patch, d: PatchData, centre: [number, number]) => {
    if (same(p.pending, centre)) p.pending = null;
    apply(p, d, centre);
  };

  worker?.addEventListener('message', (ev: MessageEvent<PatchData & { id: number }>) => {
    const job = jobs.get(ev.data.id);
    jobs.delete(ev.data.id);
    if (!job || job.area !== area) return; // stale: another area since
    if (job.patch === near && same(far.pending, job.centre)) {
      heldNear = { data: ev.data, centre: job.centre }; // near.pending stays set until it is shown
      return;
    }
    finish(job.patch, ev.data, job.centre);
    if (job.patch === far && heldNear && same(heldNear.centre, job.centre)) {
      const h = heldNear;
      heldNear = null;
      finish(near, h.data, h.centre);
    }
  });

  // A worker that fails after it was made (its script did not load, or it threw) answers nothing more: the patches
  // are built here from then on, or the near patch stayed where it was while the boat went on.
  worker?.addEventListener('error', () => {
    worker?.terminate();
    worker = null;
    jobs.clear();
    near.pending = null;
    far.pending = null;
    heldNear = null;
  });

  const build = (p: Patch, cn: number, ce: number, now: boolean) => {
    const req: PatchRequest = { size: p.size, segments: p.segments, holeHalf: p.holeHalf, cn, ce, kind: AREAS[area].terrain.kind, scatter: p === near };
    if (now || !worker) {
      apply(p, buildPatch(height, req), [cn, ce]);
      return;
    }
    if (p.pending && p.pending[0] === cn && p.pending[1] === ce) return;
    const id = nextId++;
    jobs.set(id, { patch: p, centre: [cn, ce], area });
    p.pending = [cn, ce];
    worker.postMessage({ ...req, id, area } satisfies WorkerRequest);
  };

  return {
    setArea(a) {
      if (a === area && near.centre) return;
      area = a;
      height = heightFunction(AREAS[a].terrain);
      near.centre = far.centre = null;
      near.pending = far.pending = null;
      heldNear = null;
      scattered.clear();
    },
    setNight(on) {
      scattered.setNight(on);
    },
    update(n, e) {
      const c = nearCentreFor(near.centre, n, e);
      if (c) build(near, c[0], c[1], !near.centre);
      // The far patch goes wherever the near patch goes, so its hole stays under it.
      const target = near.pending ?? near.centre!;
      const at = far.pending ?? far.centre;
      if (!at || at[0] !== target[0] || at[1] !== target[1]) build(far, target[0], target[1], !far.centre);
    },
  };
}
