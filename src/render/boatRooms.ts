/**
 * The other rooms seen from inside: the fore room, the living spaces, the engine room and the motor room, in the
 * control room's scene (controlRoom.ts), so that one looks and walks from room to room through the open doors.
 * And the pump room under its deck, shown while the player is down there.
 * Built from interior.ts and boatPlan.ts, each room one mesh with its light baked in (roomShade.ts), and apart from
 * them only what moves: the doors, the diesels and the shaft; replaced by the modelled rooms (public/models/rum.glb,
 * assets/blender/rooms_build.py) when they have loaded. Only reads from the simulation.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SubmarineConfig } from '../sim/config/submarine';
import { DOOR, doorways } from './boatPlan';
import { bodyToLocal } from './coords';
import { interiorItems, type Item, type Material } from './interior';
import { bakeShade, itemGeometry } from './roomShade';

const COLORS: Record<Material, number> = {
  steel: 0x9aa6ad,
  deck: 0x55606a,
  furniture: 0xa98a63,
  console: 0x4f5f6b,
  screen: 0x3fa7c9,
  battery: 0x2f3a40,
  engine: 0x8a5a45,
  electric: 0x5b6f8f,
  pipe: 0xb08d57,
  air: 0x8fb0c4,
  fabric: 0x5d5070,
};
const HULL = 0xc3ccd2;
const BULKHEAD = 0x8c979e;
const FRAME = 0x7d8a92;
/** The bulkheads' thickness each way from their place: a room's own face of it stands this far in [m]. */
const HALF = 0.05;

/** The objects of rum.glb: the rooms, what moves in them, and the doors in the two after bulkheads. */
export const BOAT_PARTS = ['fore', 'living', 'engine', 'motor', 'pump', 'diesels', 'shaft', 'doorEngine', 'doorMotor'] as const;
type Part = (typeof BOAT_PARTS)[number];
/** The doors' parts by their number from forward (the first two are the control room's). */
const DOOR_PARTS: Partial<Record<number, Part>> = { 2: 'doorEngine', 3: 'doorMotor' };

export interface BoatRooms {
  meshes: THREE.Mesh[];
  /** Puts the modelled rooms in the primitives' place (the file's axes are the local frame's); nothing if a part is missing. */
  applyModel(parts: THREE.Object3D): void;
  /** Shows the pump room (the player is in it or on its ladder). */
  showPump(on: boolean): void;
  /** The doors from forward (0 open … 1 shut), whether the diesels run, the shaft's angle [rad], the time [s]. */
  update(doors: readonly number[], diesels: boolean, shaftAngle: number, t: number): void;
}

/** Builds every room but the control room. `surface` is the rooms' unlit material and `lamp` that of the lit lamps. */
export function createBoatRooms(cfg: SubmarineConfig, surface: THREE.Material, lamp: THREE.Material): BoatRooms {
  const R = cfg.hull.pressureHullRadius;
  const meshes: THREE.Mesh[] = [];
  const add = (parts: THREE.BufferGeometry[], m: THREE.Material) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts), m);
    for (const p of parts) p.dispose();
    meshes.push(mesh);
    return mesh;
  };
  const doors = doorways(cfg);
  const items = interiorItems(cfg);
  const made = new Map<Part, THREE.Mesh>();

  for (const c of cfg.compartments) {
    if (c.id === 'control') continue;
    const [x0, x1] = c.xRange;
    const floor = c.decks[0]!.floor;
    const still: THREE.BufferGeometry[] = [];
    const engines: THREE.BufferGeometry[] = [];
    const turning: THREE.BufferGeometry[] = [];
    const lamps: THREE.BufferGeometry[] = [];
    const put = (to: THREE.BufferGeometry[], g: THREE.BufferGeometry, color: number, inside = false) => {
      const flat = g.index ? g.toNonIndexed() : g;
      bakeShade(flat, color, inside, floor, R);
      to.push(flat);
    };
    const piece = (at: Item['at'], shape: Item['shape'], color: number) => put(still, itemGeometry({ at, shape }), color);

    for (const item of items) {
      // The lower deck lies under the floor.
      if (item.space !== c.id || item.at[2] > floor + 0.2) continue;
      const to = item.shaft ? turning : c.id === 'engine' && item.material === 'engine' ? engines : still;
      put(to, itemGeometry(item), COLORS[item.material]);
    }
    // A coupling on the shaft, so that it is seen to turn.
    if (c.id === 'motor') for (const size of [[0.3, 0.5, 0.1], [0.3, 0.1, 0.5]] as const) put(turning, itemGeometry({ at: [x0 + 1.1, 0, 0], shape: { type: 'box', size: [...size] } }), COLORS.steel);

    // The pressure hull's inside with its frames, and the pipes and the cable trays under the deckhead.
    const middle = (x0 + x1) / 2;
    const hull = new THREE.CylinderGeometry(R - 0.03, R - 0.03, x1 - x0, 48, 1, true);
    hull.rotateX(-Math.PI / 2);
    hull.translate(0, 0, -middle);
    put(still, hull, HULL, true);
    for (let x = x0 + 0.5; x < x1; x += 1) {
      const rib = new THREE.TorusGeometry(R - 0.04, 0.045, 4, 32);
      rib.translate(0, 0, -x);
      put(still, rib, COLORS.steel);
    }
    for (const y of [-0.45, 0.45]) piece([middle, y, -2.72], { type: 'cylinder', radius: 0.05, length: x1 - x0 - 0.1, axis: 'x' }, COLORS.pipe);
    for (const y of [-0.95, 0.95]) piece([middle, y, -2.55], { type: 'box', size: [x1 - x0 - 0.1, 0.3, 0.04] }, COLORS.electric);
    for (let x = x0 + 1.5; x < x1; x += 2.5) {
      const l = new THREE.BoxGeometry(0.2, 0.04, 0.9).toNonIndexed();
      l.translate(0, 2.7, -x);
      lamps.push(l);
    }

    // The bulkheads, with the doors' openings.
    for (const x of [x0, x1]) {
      const shape = new THREE.Shape().absarc(0, 0, R - 0.03, 0, Math.PI * 2, false);
      const d = doors.find((q) => q.x === x);
      if (d) {
        const [y0, y1, z0, z1] = [d.y - DOOR.width / 2, d.y + DOOR.width / 2, -d.sill, -d.sill + DOOR.height];
        shape.holes.push(new THREE.Path().moveTo(y0, z0).lineTo(y1, z0).lineTo(y1, z1).lineTo(y0, z1).lineTo(y0, z0));
      }
      const g = new THREE.ShapeGeometry(shape, 48);
      g.translate(0, 0, -(x + (x === x0 ? HALF : -HALF)));
      put(still, g, BULKHEAD);
      if (!d) continue;
      // The frame round the opening, through the bulkhead's thickness, on this room's side of it.
      const t = 0.07;
      const xc = x + (x === x0 ? 0.045 : -0.045);
      const zc = d.sill - DOOR.height / 2;
      for (const s of [-1, 1]) piece([xc, d.y + (s * (DOOR.width + t)) / 2, zc], { type: 'box', size: [0.13, t, DOOR.height + t] }, FRAME);
      piece([xc, d.y, d.sill - DOOR.height - t / 2], { type: 'box', size: [0.13, DOOR.width + 2 * t, t] }, FRAME);
      piece([xc, d.y, d.sill + 0.02], { type: 'box', size: [0.13, DOOR.width, 0.05] }, FRAME);
      // The control room has its own two doors.
      const i = doors.indexOf(d);
      if (d.fore === 'control' || d.aft === 'control' || made.has(DOOR_PARTS[i]!)) continue;
      const slab: THREE.BufferGeometry[] = [];
      put(slab, itemGeometry({ at: [x, d.y, zc], shape: { type: 'box', size: [0.06, DOOR.width - 0.02, DOOR.height - 0.02] } }), FRAME);
      for (const s of [-1, 1]) put(slab, itemGeometry({ at: [x + s * 0.08, d.y, zc], shape: { type: 'cylinder', radius: 0.15, length: 0.03, axis: 'x' } }), COLORS.steel);
      made.set(DOOR_PARTS[i]!, add(slab, surface));
    }

    made.set(c.id as Part, add(still, surface));
    add(lamps, lamp);
    if (engines.length) made.set('diesels', add(engines, surface));
    if (turning.length) made.set('shaft', add(turning, surface));
  }

  // The pump room under the control room's deck.
  let pumpLamps: THREE.Mesh;
  {
    const c = cfg.compartments.find((q) => q.id === 'control')!;
    const [x0, x1] = c.xRange;
    const up = c.decks[0]!.floor;
    const low = c.decks[1]!.floor;
    const parts: THREE.BufferGeometry[] = [];
    const put = (g: THREE.BufferGeometry, color: number, inside = false) => {
      const flat = g.index ? g.toNonIndexed() : g;
      bakeShade(flat, color, inside, low, -up);
      parts.push(flat);
    };
    for (const item of items) if (item.space === 'control' && item.at[2] > up + 0.2) put(itemGeometry(item), COLORS[item.material]);
    const hull = new THREE.CylinderGeometry(R - 0.03, R - 0.03, x1 - x0, 48, 1, true);
    hull.rotateX(-Math.PI / 2);
    hull.translate(0, 0, -(x0 + x1) / 2);
    put(hull, HULL, true);
    for (const x of [x0 + HALF, x1 - HALF]) {
      const r = R - 0.03;
      // The part of the bulkhead under the deck.
      const a = Math.asin(-up / r) - 0.02;
      const g = new THREE.ShapeGeometry(new THREE.Shape().absarc(0, 0, r, Math.PI - a, 2 * Math.PI + a, false), 48);
      g.translate(0, 0, -x);
      put(g, BULKHEAD);
    }
    made.set('pump', add(parts, surface));
    pumpLamps = add([5, 8, 11].map((x) => new THREE.BoxGeometry(0.3, 0.04, 0.9).translate(-0.1, -up - 0.15, -x)), lamp);
  }
  const showPump = (on: boolean) => {
    made.get('pump')!.visible = pumpLamps.visible = on;
  };
  showPump(false);

  return {
    meshes,
    showPump,
    applyModel(parts) {
      const found = BOAT_PARTS.map((n) => parts.getObjectByName(n));
      if (found.some((o) => !(o instanceof THREE.Mesh))) return;
      (found as THREE.Mesh[]).forEach((src, i) => {
        const mesh = made.get(BOAT_PARTS[i]!)!;
        src.updateWorldMatrix(true, false);
        mesh.geometry.dispose();
        mesh.geometry = src.geometry.clone().applyMatrix4(src.matrixWorld);
      });
    },
    update(state, running, angle, t) {
      doors.forEach((_, i) => {
        const m = DOOR_PARTS[i] && made.get(DOOR_PARTS[i]);
        if (m) m.visible = (state[i] ?? 0) > 0.5;
      });
      const diesels = made.get('diesels');
      const shaft = made.get('shaft');
      // Running, the diesels shake on their mounts (as in the cutaway).
      if (diesels) diesels.position.copy(running ? bodyToLocal([0, 0.008 * Math.sin(t * 70), 0.008 * Math.sin(t * 53)]) : bodyToLocal([0, 0, 0]));
      if (shaft) shaft.rotation.z = angle;
    },
  };
}
