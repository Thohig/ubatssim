/**
 * The control room view (Manöverrum): the room seen from inside, as its own
 * small scene in the model's local frame (scene.ts renders it instead of
 * the world, so neither the sea surface, the fog nor the particles get in).
 * The equipment is the control room's from interior.ts (the same data as
 * the cutaway), with the pressure hull's inside, the two bulkheads with
 * their doors (open or shut after the simulation), pipes and lamps under
 * the deckhead, the screens (controlScreens.ts) as textures, a lamp hanging
 * on its cord (it shows which way is down when the boat pitches and rolls),
 * an alarm lamp, and water on the deck when the room floods. The boat's
 * other rooms (boatRooms.ts) are in the same scene, behind the doors.
 *
 * No lights: the materials are unlit with the shading baked into vertex
 * colours from a lamp in the deckhead, and the light's colour (white, or
 * red at night and with the periscope up) is the
 * materials' colour. Built on first use. Only reads from the simulation.
 *
 * What stands still is replaced by the room built in Blender when it has loaded (public/models/manoverrum.glb,
 * `ROOM_PARTS`: frames, deck plates, the stations with their gauges and valves, the periscope well, and the lamps'
 * light and shadows baked into its vertex colours). The furniture there keeps the footprints of interior.ts, which
 * the walking and the screens are placed from; the lamps, the screens and the water stay the game's own.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SubmarineConfig, TankDef } from '../sim/config/submarine';
import type { Vec3 } from '../sim/math/vec3';
import { DOOR, doorways, PUMP_HATCH } from './boatPlan';
import { bodyToLocal } from './coords';
import { loadModel } from './hullParts';
import { atHatch, controlStations, floorAt, hatchLegs, screenFaces, underDeck, type Station, type StationPanel } from './controlRoom.data';
import { ControlScreens, type ControlScreensState } from './controlScreens';
import { interiorItems, type Material } from './interior';
import { createBoatRooms, type BoatRooms } from './boatRooms';
import { bakeShade, itemGeometry } from './roomShade';
import { tankSamples, waterLevel } from './tankLevel';

export type ControlLighting = 'white' | 'red';

/** What the room shows, every frame. */
export interface ControlRoomFrame {
  lighting: ControlLighting;
  /** The alarm lamp turning. */
  alarm: boolean;
  /** How hard the room shakes now (grounding, collision), 0…1. */
  shake: number;
  /** Water in the compartments from forward, fraction of each one's whole volume (0…1). */
  water: readonly number[];
  /** The diesels are running. */
  diesels: boolean;
  /** The watertight doors from forward, 0 open … 1 shut. */
  doors: readonly number[];
  /** New screen contents (a new object when they should be drawn again), or null to keep them. */
  screens: ControlScreensState | null;
}

const BASE: Record<Material, number> = {
  steel: 0x9aa6ad,
  deck: 0x55606a,
  furniture: 0xa98a63,
  console: 0x4f5f6b,
  screen: 0x1d2a31,
  battery: 0x2f3a40,
  engine: 0x7a4a3a,
  electric: 0x5b6f8f,
  pipe: 0xb08d57,
  air: 0x8fb0c4,
  fabric: 0x5d5070,
};
/** The objects of manoverrum.glb: what stands still, and the doors in the forward and the after bulkhead. */
export const ROOM_PARTS = ['room', 'doorFwd', 'doorAft'] as const;

const TINT: Record<ControlLighting, THREE.Color> = { white: new THREE.Color(1, 0.96, 0.9), red: new THREE.Color(0.95, 0.24, 0.17) };

/** In glass, what lies within this of the pressure hull's skin and of its two ends is left out [m]; the frames reach further in and stay. */
const GLASS_SKIN = 0.065;
const BACKGROUND = new THREE.Color(0x05090c);

/** How near a room's floor a tap counts as on it [m]: the steps' treads lie a little off the slope one walks. */
const DECK_REACH = 0.2;

export interface ControlRoom {
  scene: THREE.Scene;
  stations: readonly Station[];
  /** Updates the room for a frame: `up` is true up in the body frame, `t` the time [s]. */
  update(frame: ControlRoomFrame, up: Vec3, t: number, shaftAngle?: number): void;
  /** The pressure hull in glass: nothing is drawn where its skin is, so what was drawn before the rooms shows through. */
  setGlass(on: boolean): void;
  /** The hatch to the pump room open, and the pump room drawn. */
  setHatch(open: boolean): void;
  /** The screen under a ray (from the camera through a tapped point), or null. */
  pick(ray: THREE.Raycaster): StationPanel | null;
  /**
   * Where a ray meets a room's deck or the steps (body x and y [m], and the deck: 1 in the pump room), or null:
   * something else is there. The hatch, and its ladder from below, give the place on the other side of it.
   */
  deckAt(ray: THREE.Raycaster): [number, number, number] | null;
}

export function createControlRoom(cfg: SubmarineConfig): ControlRoom {
  const scene = new THREE.Scene();
  scene.background = BACKGROUND;
  const stations = controlStations(cfg);
  const room = cfg.compartments.find((c) => c.id === 'control')!;
  const [x0, x1] = room.xRange;
  const up = room.decks[0]!.floor;
  const R = cfg.hull.pressureHullRadius;
  let built = false;
  const bake = (g: THREE.BufferGeometry, color: number, inside: boolean) => bakeShade(g, color, inside, up, R);
  const tinted: THREE.MeshBasicMaterial[] = [];
  const screenMats: THREE.MeshBasicMaterial[] = [];
  const screenMeshes = new Map<THREE.Object3D, StationPanel>();
  const screens = new ControlScreens();
  const textures: THREE.CanvasTexture[] = [];
  let doorMeshes: THREE.Mesh[] = [];
  /** The primitives the modelled room replaces. */
  let plain: THREE.Mesh[] = [];
  let hanging: THREE.Group | null = null;
  let beacon: THREE.Mesh | null = null;
  let beaconMat: THREE.MeshBasicMaterial | null = null;
  let rooms: BoatRooms | null = null;
  /** The glass hull: on or off for every surface, and the faint sheen where the skin was. */
  const glassOn = { value: 0 };
  const hatchOpen = { value: 0 };
  let sheen: THREE.Mesh | null = null;
  const bow = cfg.compartments[0]!.xRange[1];
  const stern = cfg.compartments[cfg.compartments.length - 1]!.xRange[0];
  /** The water in each compartment from forward. */
  let water: { mesh: THREE.Mesh; samples: Vec3[]; middle: number; key: string; level: number }[] = [];

  function roomShell(c: SubmarineConfig['compartments'][number]): TankDef {
    const len = c.xRange[1] - c.xRange[0];
    return { id: c.id, name: c.name, kind: 'trim', position: [(c.xRange[0] + c.xRange[1]) / 2, 0, 0], shape: { type: 'cylinder', length: len, radius: R * 0.98 }, volume: Math.PI * R * R * len, initialFill: 0 };
  }

  const material = (color: number, extra: THREE.MeshBasicMaterialParameters = {}) => {
    const m = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide, ...extra });
    m.userData.base = color;
    // Local x and y are across the boat, z aft (coords.ts).
    m.onBeforeCompile = (s) => {
      s.uniforms.glassOn = glassOn;
      s.uniforms.hatchOpen = hatchOpen;
      s.uniforms.hatch = { value: new THREE.Vector4(PUMP_HATCH.y, -up, -PUMP_HATCH.x, PUMP_HATCH.size / 2) };
      s.uniforms.glassSkin = { value: new THREE.Vector3(R - GLASS_SKIN, GLASS_SKIN - bow, -stern - GLASS_SKIN) };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRoom;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoom = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRoom;\nuniform float glassOn;\nuniform vec3 glassSkin;\nuniform float hatchOpen;\nuniform vec4 hatch;')
        .replace('void main() {', 'void main() {\nif (glassOn > 0.5 && (length(vRoom.xy) > glassSkin.x || vRoom.z < glassSkin.y || vRoom.z > glassSkin.z)) discard;\nif (hatchOpen > 0.5 && abs(vRoom.x - hatch.x) < hatch.w && abs(vRoom.z - hatch.z) < hatch.w && abs(vRoom.y - hatch.y) < 0.09) discard;');
    };
    tinted.push(m);
    return m;
  };

  /** A mesh of the room that the model replaces. */
  function still(g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    scene.add(mesh);
    plain.push(mesh);
    return mesh;
  }

  /** Puts the modelled room in the primitives' place (the file's axes are the local frame's). */
  function applyModel(parts: THREE.Object3D): void {
    const found = ROOM_PARTS.map((n) => parts.getObjectByName(n));
    if (found.some((o) => !(o instanceof THREE.Mesh))) return;
    for (const m of plain) {
      scene.remove(m);
      m.geometry.dispose();
      const i = tinted.indexOf(m.material as THREE.MeshBasicMaterial);
      if (i >= 0) tinted.splice(i, 1);
      (m.material as THREE.Material).dispose();
    }
    plain = [];
    const mat = material(0xffffff);
    const meshes = (found as THREE.Mesh[]).map((src) => {
      src.updateWorldMatrix(true, false);
      const mesh = new THREE.Mesh(src.geometry.clone().applyMatrix4(src.matrixWorld), mat);
      scene.add(mesh);
      return mesh;
    });
    doorMeshes = [meshes[1]!, meshes[2]!];
  }

  function build(): void {
    built = true;
    // Equipment on the upper deck (the lower deck lies under the floor), merged per material.
    const byMat = new Map<Material, THREE.BufferGeometry[]>();
    const add = (m: Material, g: THREE.BufferGeometry) => (byMat.get(m) ?? byMat.set(m, []).get(m)!).push(g);
    for (const item of interiorItems(cfg)) {
      if (item.space !== 'control' || item.at[2] > up + 0.2) continue;
      add(item.material, itemGeometry(item));
    }
    // Under the deckhead: pipes and cable trays along the room, and lamps.
    for (const y of [-0.45, 0.45]) add('pipe', itemGeometry({ at: [(x0 + x1) / 2, y, -2.72], shape: { type: 'cylinder', radius: 0.05, length: x1 - x0 - 0.1, axis: 'x' } }));
    for (const y of [-0.95, 0.95]) add('electric', itemGeometry({ at: [(x0 + x1) / 2, y, -2.6], shape: { type: 'box', size: [x1 - x0 - 0.1, 0.3, 0.04] } }));
    for (const m of [...byMat.keys()]) {
      const merged = mergeGeometries(byMat.get(m)!.map((g) => g.toNonIndexed()));
      bake(merged, BASE[m], false);
      still(merged, material(BASE[m]));
    }
    // The pressure hull's inside: seen from within, so shaded as such.
    const hull = new THREE.CylinderGeometry(R - 0.03, R - 0.03, x1 - x0, 48, 1, true);
    hull.rotateX(-Math.PI / 2);
    hull.translate(0, 0, -(x0 + x1) / 2);
    const hullG = hull.toNonIndexed();
    bake(hullG, 0xc3ccd2, true);
    still(hullG, material(0xc3ccd2, { side: THREE.BackSide }));
    // The bulkheads with their doors (boatPlan.ts); the next rooms are seen through the open ones (boatRooms.ts).
    doorMeshes = [];
    for (const { x, y, sill } of doorways(cfg).filter((d) => d.fore === 'control' || d.aft === 'control')) {
      const shape = new THREE.Shape().absarc(0, 0, R - 0.03, 0, Math.PI * 2, false);
      const w = DOOR.width;
      const h = DOOR.height;
      const y0 = y - w / 2;
      const hole = new THREE.Path().moveTo(y0, -sill).lineTo(y0 + w, -sill).lineTo(y0 + w, -sill + h).lineTo(y0, -sill + h).lineTo(y0, -sill);
      shape.holes.push(hole);
      const g = new THREE.ShapeGeometry(shape, 48).toNonIndexed();
      g.translate(0, 0, -x);
      bake(g, 0x8c979e, false);
      still(g, material(0x8c979e));
      const doorG = new THREE.BoxGeometry(w - 0.02, h - 0.02, 0.06).toNonIndexed();
      doorG.translate(y, -sill + h / 2, -x);
      bake(doorG, 0x7d8a92, false);
      doorMeshes.push(still(doorG, material(0x7d8a92)));
    }
    // Lamps in the deckhead (always lit in the light's colour).
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    lampMat.userData.lamp = true;
    tinted.push(lampMat);
    for (const x of [x0 + 2, x0 + 5, x0 + 8]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.04, 0.9), lampMat);
      l.position.copy(bodyToLocal([x, 0, -2.78]));
      scene.add(l);
    }
    // A lamp hanging on its cord from the deckhead: it hangs towards true down.
    hanging = new THREE.Group();
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.55, 6), new THREE.MeshBasicMaterial({ color: 0x222222 }));
    cord.position.y = -0.275;
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.12, 16, 1, true), material(0x3d4a40));
    bake(shade.geometry, 0x3d4a40, false);
    shade.position.y = -0.58;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), lampMat);
    bulb.position.y = -0.62;
    hanging.add(cord, shade, bulb);
    hanging.position.copy(bodyToLocal([x0 + 6.8, 1.15, -2.62]));
    scene.add(hanging);
    // The alarm lamp over the helm.
    beaconMat = new THREE.MeshBasicMaterial({ color: 0x3a1010 });
    beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.12, 14), beaconMat);
    beacon.position.copy(bodyToLocal([x1 - 0.5, 0.6, -2.68]));
    scene.add(beacon);
    // The other rooms.
    rooms = createBoatRooms(cfg, material(0xffffff), lampMat);
    for (const m of rooms.meshes) scene.add(m);
    rooms.showPump(hatchOpen.value > 0.5);
    void loadModel('rum').then((m) => m && rooms?.applyModel(m));
    // Water on the decks: a level surface in each compartment, hidden by the decks and the hull where it should not show.
    water = cfg.compartments.map((c) => {
      const [a, b] = c.xRange;
      // Between its bulkheads only (local z = −x).
      const clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 0, -1), -a), new THREE.Plane(new THREE.Vector3(0, 0, 1), b)];
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshBasicMaterial({ color: 0x2f78b7, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, clippingPlanes }));
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, samples: tankSamples(roomShell(c), 10), middle: (a + b) / 2, key: '', level: 0 };
    });
    // The sheen of the glass hull.
    const skin = new THREE.CylinderGeometry(R - 0.03, R - 0.03, bow - stern, 48, 1, true);
    skin.rotateX(-Math.PI / 2);
    skin.translate(0, 0, -(bow + stern) / 2);
    sheen = new THREE.Mesh(skin, new THREE.MeshBasicMaterial({ color: 0xbfe4f2, transparent: true, opacity: 0.07, side: THREE.BackSide, depthWrite: false }));
    sheen.visible = glassOn.value > 0.5;
    scene.add(sheen);
    // The screens.
    for (const { panel, center: c, right, up: upv, width: w, height: h } of screenFaces(cfg)) {
      const tex = new THREE.CanvasTexture(screens.canvases[panel]);
      tex.colorSpace = THREE.SRGBColorSpace;
      textures.push(tex);
      const m = new THREE.MeshBasicMaterial({ map: tex });
      screenMats.push(m);
      const g = new THREE.PlaneGeometry(w, h);
      const r = bodyToLocal(right);
      const u = bodyToLocal(upv);
      const n = r.clone().cross(u);
      g.applyMatrix4(new THREE.Matrix4().makeBasis(r, u, n).setPosition(bodyToLocal(c)));
      const mesh = new THREE.Mesh(g, m);
      scene.add(mesh);
      screenMeshes.set(mesh, panel);
    }
    // The modelled room is fetched when the room is first seen.
    void loadModel('manoverrum').then((m) => m && applyModel(m));
  }

  const tint = new THREE.Color();
  const v = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const Y = new THREE.Vector3(0, 1, 0);

  function update(f: ControlRoomFrame, upBody: Vec3, t: number, shaftAngle = 0): void {
    if (!built) build();
    if (f.screens) {
      screens.draw(f.screens);
      for (const tx of textures) tx.needsUpdate = true;
    }
    // The light: its colour, flickering red while the alarm turns.
    const pulse = f.alarm ? 0.5 + 0.5 * Math.sin(t * 7) : 0;
    tint.copy(TINT[f.lighting]).lerp(TINT.red, 0.35 * pulse);
    for (const m of tinted) {
      if (m.userData.lamp) m.color.copy(tint).lerp(new THREE.Color(1, 1, 1), f.lighting === 'white' ? 0.6 : 0.2);
      else m.color.copy(tint);
    }
    for (const m of screenMats) m.color.setScalar(f.lighting === 'red' ? 0.7 : 1);
    if (beaconMat) beaconMat.color.setRGB(0.25 + 0.75 * pulse, 0.05 + 0.1 * pulse, 0.05);
    if (beacon) beacon.rotation.y = f.alarm ? t * 6 : 0;
    // Doors: forward is the first bulkhead (between the fore room and this), aft the second.
    const fwd = f.doors[0] ?? 1;
    const aft = f.doors[1] ?? 1;
    if (doorMeshes[0]) doorMeshes[0].visible = fwd > 0.5;
    if (doorMeshes[1]) doorMeshes[1].visible = aft > 0.5;
    // The hanging lamp points along true down.
    if (hanging) {
      bodyToLocal([-upBody[0], -upBody[1], -upBody[2]], v).normalize();
      q.setFromUnitVectors(Y.clone().negate(), v);
      hanging.quaternion.copy(q);
    }
    rooms?.update(f.doors, f.diesels, shaftAngle, t);
    // Water: the level surfaces, perpendicular to true up.
    water.forEach((w, i) => {
      const fill = f.water[i] ?? 0;
      w.mesh.visible = fill > 0.0005;
      if (!w.mesh.visible) return;
      const key = `${fill.toFixed(4)} ${upBody.map((x) => x.toFixed(2)).join(',')}`;
      if (key === w.key) return;
      w.key = key;
      w.level = waterLevel(w.samples, upBody, fill);
      const d = w.level - upBody[0] * w.middle;
      w.mesh.position.copy(bodyToLocal([w.middle + upBody[0] * d, upBody[1] * d, upBody[2] * d]));
      bodyToLocal(upBody, v).normalize();
      w.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v);
    });
  }

  /** The first thing a ray meets that is shown, but for the water. */
  function firstHit(ray: THREE.Raycaster): THREE.Intersection | null {
    if (!built) return null;
    return ray.intersectObjects(scene.children, false).find((h) => h.object.visible && h.object !== sheen && !water.some((w) => w.mesh === h.object)) ?? null;
  }

  function pick(ray: THREE.Raycaster): StationPanel | null {
    const hit = firstHit(ray);
    return hit ? (screenMeshes.get(hit.object) ?? null) : null;
  }

  function deckAt(ray: THREE.Raycaster): [number, number, number] | null {
    const hit = firstHit(ray);
    if (!hit) return null;
    // Local (x, y, z) = body (y, −z, −x).
    const [x, y, z] = [-hit.point.z, hit.point.x, -hit.point.y];
    const o = ray.ray.origin;
    const below = underDeck(cfg, [-o.z, o.x, -o.y]) ? 1 : 0;
    if (Math.abs(z - floorAt(cfg, x, y, below)) < DECK_REACH && !(below === 0 && atHatch(x, y))) return [x, y, below];
    if (!atHatch(x, y) || (below === 0 && Math.abs(z - up) > DECK_REACH)) return null;
    const end = hatchLegs(cfg, below)[3]!;
    return [end.x, end.y, end.deck];
  }

  function setHatch(open: boolean): void {
    hatchOpen.value = open ? 1 : 0;
    rooms?.showPump(open);
  }

  function setGlass(on: boolean): void {
    glassOn.value = on ? 1 : 0;
    // Drawn over the world: no background of its own.
    scene.background = on ? null : BACKGROUND;
    if (sheen) sheen.visible = on;
  }

  return { scene, stations, update, setGlass, setHatch, pick, deckAt };
}
