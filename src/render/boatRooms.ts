/**
 * The other rooms seen from inside: the fore room, the living spaces, the engine room and the motor room, in the
 * control room's scene (controlRoom.ts), so that one looks and walks from room to room through the open doors.
 * Built from interior.ts and boatPlan.ts, each room one mesh with its light baked in (roomShade.ts), and apart from
 * them only what moves: the doors, the diesels and the shaft. Only reads from the simulation.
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

export interface BoatRooms {
  meshes: THREE.Mesh[];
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
  const shut: (THREE.Mesh | null)[] = doors.map(() => null);
  let diesels: THREE.Mesh | null = null;
  let shaft: THREE.Mesh | null = null;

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
      if (d.fore === 'control' || d.aft === 'control' || shut[i]) continue;
      const slab: THREE.BufferGeometry[] = [];
      put(slab, itemGeometry({ at: [x, d.y, zc], shape: { type: 'box', size: [0.06, DOOR.width - 0.02, DOOR.height - 0.02] } }), FRAME);
      for (const s of [-1, 1]) put(slab, itemGeometry({ at: [x + s * 0.08, d.y, zc], shape: { type: 'cylinder', radius: 0.15, length: 0.03, axis: 'x' } }), COLORS.steel);
      shut[i] = add(slab, surface);
    }

    add(still, surface);
    add(lamps, lamp);
    if (engines.length) diesels = add(engines, surface);
    if (turning.length) shaft = add(turning, surface);
  }

  return {
    meshes,
    update(state, running, angle, t) {
      shut.forEach((m, i) => {
        if (m) m.visible = (state[i] ?? 0) > 0.5;
      });
      // Running, the diesels shake on their mounts (as in the cutaway).
      if (diesels) diesels.position.copy(running ? bodyToLocal([0, 0.008 * Math.sin(t * 70), 0.008 * Math.sin(t * 53)]) : bodyToLocal([0, 0, 0]));
      if (shaft) shaft.rotation.z = angle;
    },
  };
}
