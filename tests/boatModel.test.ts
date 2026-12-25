/**
 * The modelled rooms beside the control room (public/models/rum.glb): the parts the game puts in the primitives' place,
 * each within its compartment and the pressure hull, the doors in their openings, and small enough for a phone.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DOOR, doorways } from '../src/render/boatPlan';
import { BOAT_PARTS } from '../src/render/boatRooms';
import { SUBMARINE } from '../src/sim/config/submarine';

interface GltfJson {
  nodes: { name: string; translation?: number[]; rotation?: number[]; scale?: number[]; mesh?: number }[];
  meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
  extensionsUsed?: string[];
}

const data = readFileSync('public/models/rum.glb');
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
const comp = (id: string) => SUBMARINE.compartments.find((c) => c.id === id)!;
const R = SUBMARINE.hull.pressureHullRadius;

describe('the modelled rooms', () => {
  it('has the parts the game replaces, untransformed, with their shading in the vertex colours', () => {
    expect(gltf.extensionsUsed).toContain('KHR_draco_mesh_compression');
    expect(gltf.nodes.map((n) => n.name).sort()).toEqual([...BOAT_PARTS].sort());
    for (const name of BOAT_PARTS) {
      const n = node(name);
      expect(n.translation ?? [0, 0, 0], name).toEqual([0, 0, 0]);
      expect(n.rotation ?? n.scale, name).toBeUndefined();
      expect(prim(name).attributes.COLOR_0, name).toBeDefined();
    }
  });

  it('each room reaches from bulkhead to bulkhead, on its floor and within the pressure hull', () => {
    for (const id of ['fore', 'living', 'engine', 'motor']) {
      const [min, max] = bounds(id);
      const [x0, x1] = comp(id).xRange;
      expect(min[0], id).toBeCloseTo(x0, 1);
      expect(max[0], id).toBeCloseTo(x1, 1);
      expect(max[2], id).toBeGreaterThanOrEqual(comp(id).decks[0]!.floor);
      expect(max[2], id).toBeLessThan(comp(id).decks[0]!.floor + 0.06);
      for (const v of [min[1], max[1], min[2]]) expect(Math.abs(v), id).toBeLessThan(R);
    }
    const [min, max] = bounds('pump');
    const [up, low] = comp('control').decks;
    expect(max[2]).toBeCloseTo(low!.floor, 1);
    expect(min[2]).toBeGreaterThanOrEqual(up!.floor);
  });

  it('the diesels stand in the engine room and the shaft turns about the centre line', () => {
    const [min, max] = bounds('diesels');
    expect(min[0]).toBeGreaterThan(comp('engine').xRange[0]);
    expect(max[0]).toBeLessThan(comp('engine').xRange[1]);
    const [a, b] = bounds('shaft');
    expect(a[1]).toBeCloseTo(-b[1], 1);
    expect(a[2]).toBeCloseTo(-b[2], 1);
  });

  it('has a door in each of the two after bulkheads, where the opening is', () => {
    for (const [name, i] of [['doorEngine', 2], ['doorMotor', 3]] as const) {
      const { x, y, sill } = doorways(SUBMARINE)[i]!;
      const [min, max] = bounds(name);
      expect((min[0] + max[0]) / 2, name).toBeCloseTo(x, 2);
      expect(min[1], name).toBeGreaterThanOrEqual(y - DOOR.width / 2);
      expect(max[1], name).toBeLessThanOrEqual(y + DOOR.width / 2);
      expect(max[2], name).toBeLessThanOrEqual(sill);
      expect(min[2], name).toBeGreaterThanOrEqual(sill - DOOR.height);
    }
  });

  it('stays within the budget for a phone', () => {
    let tris = 0;
    for (const name of BOAT_PARTS) tris += gltf.accessors[prim(name).indices]!.count / 3;
    expect(tris).toBeGreaterThan(15_000);
    expect(tris).toBeLessThan(50_000);
    expect(data.length).toBeLessThan(250_000);
  });
});
