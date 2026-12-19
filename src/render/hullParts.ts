/**
 * Loads the models built in Blender (public/models/*.glb, sources in assets/blender/) once each: the boat
 * (ubat.glb), whose parts go to every submarine model, and the ships (fartyg.glb, src/render/vessels.ts). The
 * files are Draco-compressed; Three.js brings the decoder (the smaller one for glTF), which the build puts beside
 * the other files and the page fetches on the first load.
 *
 * A failed load is no error: the boats and the ships keep their primitives.
 */
import * as THREE from 'three';
import { DRACO_GLTF_CONFIG, DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { applyHullParts, type SubmarineModel } from './submarineModel';

const models = new Map<string, Promise<THREE.Object3D | null>>();

/** The scene of public/models/<name>.glb, or null where it cannot be loaded (no page, no network). */
export function loadModel(name: string): Promise<THREE.Object3D | null> {
  const known = models.get(name);
  if (known) return known;
  const file = `${name}.glb`;
  const loading = new Promise<THREE.Object3D | null>((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return resolve(null);
    try {
      const draco = new DRACOLoader().setDecoderPath(DRACO_GLTF_CONFIG);
      new GLTFLoader().setDRACOLoader(draco).load(
        `${import.meta.env.BASE_URL}models/${file}`,
        (gltf) => {
          draco.dispose();
          resolve(gltf.scene);
        },
        undefined,
        (e) => {
          console.warn(`${file}:`, e);
          draco.dispose();
          resolve(null);
        },
      );
    } catch (e) {
      console.warn(`${file}:`, e);
      resolve(null);
    }
  });
  models.set(name, loading);
  return loading;
}

/**
 * A part's geometry (a copy, for the caller to own and dispose) in its node's own frame, or null if the file has
 * no such mesh. The node's place is `partAt`.
 */
export function partGeometry(model: THREE.Object3D, name: string): THREE.BufferGeometry | null {
  const o = model.getObjectByName(name);
  return o instanceof THREE.Mesh ? (o.geometry as THREE.BufferGeometry).clone() : null;
}

/** Where a part or an empty of the file stands, or null. */
export function partAt(model: THREE.Object3D, name: string): THREE.Vector3 | null {
  return model.getObjectByName(name)?.position.clone() ?? null;
}

/** The parts of miljo.glb (assets/blender/env_build.py). */
export const ENV_PARTS = {
  whales: { clicks: 'Clicks', song: 'Song', pulse: 'Pulse', whistle: 'Whistle' },
  lighthouse: 'lighthouse',
  lighthouseLamp: 'lighthouseLamp',
  buoys: { red: 'buoyRed', green: 'buoyGreen', yellow: 'buoyYellow' },
  buoyLamp: 'buoyLamp',
  wreck: (i: number) => `wreck${i}`,
  tree: 'tree',
  house: 'house',
  houseWindows: 'houseWindows',
} as const;

/** The scene of ubat.glb. */
export const loadHullParts = (): Promise<THREE.Object3D | null> => loadModel('ubat');

/** Gives a model the modelled parts when they have loaded. */
export function modelHull(model: SubmarineModel): void {
  void loadHullParts().then((p) => {
    if (p) applyHullParts(model, p);
  });
}
