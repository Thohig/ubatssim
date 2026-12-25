/**
 * The modelled control room (public/models/manoverrum.glb): the parts the game puts in the primitives' place, within
 * the room and the pressure hull, and small enough for a phone.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SUBMARINE } from '../src/sim/config/submarine';
import { DOOR, doorways } from '../src/render/boatPlan';
import { ROOM_PARTS } from '../src/render/controlRoom';

interface GltfJson {
  nodes: { name: string; translation?: number[]; rotation?: number[]; scale?: number[]; mesh?: number }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
  materials: { name: string }[];
  extensionsUsed?: string[];
}

const data = readFileSync('public/models/manoverrum.glb');
const gltf = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12))) as GltfJson;
const node = (name: string) => gltf.nodes.find((n) => n.name === name)!;
const prim = (name: string) => gltf.meshes[node(name).mesh!]!.primitives[0]!;
/** A part's bounds in the body frame (file x, y, z = body y, −z, −x): [min, max]. */
function bounds(name: string): [[number, number, number], [number, number, number]] {
  const acc = gltf.accessors[prim(name).attributes.POSITION!]!;
  const [x0, y0, z0] = acc.min as [number, number, number];
  const [x1, y1, z1] = acc.max as [number, number, number];
  return [[-z1, x0, -y1], [-z0, x1, -y0]];
}

const room = SUBMARINE.compartments.find((c) => c.id === 'control')!;
const [x0, x1] = room.xRange;
const floor = room.decks[0]!.floor;
const R = SUBMARINE.hull.pressureHullRadius;

describe('the modelled control room', () => {
  it('is a binary glTF file with the parts the game replaces, untransformed', () => {
    expect(data.toString('latin1', 0, 4)).toBe('glTF');
    expect(gltf.extensionsUsed).toContain('KHR_draco_mesh_compression');
    for (const name of ROOM_PARTS) {
      const n = node(name);
      expect(n, name).toBeDefined();
      expect(n.mesh, name).toBeDefined();
      expect(n.translation ?? [0, 0, 0], name).toEqual([0, 0, 0]);
      expect(n.rotation, name).toBeUndefined();
      expect(n.scale, name).toBeUndefined();
    }
    expect(gltf.nodes).toHaveLength(ROOM_PARTS.length);
  });

  it('has its shading in the vertex colours of one material', () => {
    expect(gltf.materials.map((m) => m.name)).toEqual(['room']);
    for (const name of ROOM_PARTS) expect(prim(name).attributes.COLOR_0, name).toBeDefined();
  });

  it('fills the room from bulkhead to bulkhead, on the upper deck and within the pressure hull', () => {
    const [min, max] = bounds('room');
    expect(min[0]).toBeCloseTo(x0, 2);
    expect(max[0]).toBeCloseTo(x1, 2);
    // From just under the deck plates to the crown, and no wider than the hull at the deck's height.
    expect(max[2]).toBeLessThanOrEqual(floor + 0.06);
    expect(max[2]).toBeGreaterThan(floor);
    expect(min[2]).toBeGreaterThanOrEqual(-R);
    expect(min[2]).toBeLessThan(-R + 0.1);
    const half = Math.sqrt(R * R - floor * floor);
    expect(min[1]).toBeGreaterThanOrEqual(-half);
    expect(max[1]).toBeLessThanOrEqual(half);
  });

  it('has a door in each bulkhead, where the opening is', () => {
    for (const [name, x] of [['doorFwd', x1], ['doorAft', x0]] as const) {
      const { y, sill } = doorways(SUBMARINE).find((d) => d.x === x)!;
      const [min, max] = bounds(name);
      expect(Math.min(Math.abs(min[0] - x), Math.abs(max[0] - x)), name).toBeLessThan(0.1);
      expect(max[0] - min[0], name).toBeLessThan(0.25);
      expect(min[1], name).toBeGreaterThanOrEqual(y - DOOR.width / 2);
      expect(max[1], name).toBeLessThanOrEqual(y + DOOR.width / 2);
      expect(max[2], name).toBeLessThanOrEqual(sill);
      expect(min[2], name).toBeGreaterThanOrEqual(sill - DOOR.height);
    }
  });

  it('stays within the budget for a phone', () => {
    let tris = 0;
    for (const name of ROOM_PARTS) tris += gltf.accessors[prim(name).indices]!.count / 3;
    expect(tris).toBeGreaterThan(5000);
    expect(tris).toBeLessThan(15000);
    expect(data.length).toBeLessThan(150_000);
  });
});
