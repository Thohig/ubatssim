/** The way through the boat: every door and ladder can be reached, from the fore room to the motor room. */
import { describe, expect, it } from 'vitest';
import { SUBMARINE } from '../src/sim/config/submarine';
import { AT_BULKHEAD, DOOR, PUMP_HATCH, doorways, ladders } from '../src/render/boatPlan';
import { canStand, walkPath, walkSpace } from '../src/render/controlRoom.data';
import { interiorItems, itemExtremes } from '../src/render/interior';

const cfg = SUBMARINE;
const R = cfg.hull.pressureHullRadius;
const doors = doorways(cfg);
const stairs = ladders(cfg);
/** Where one stands on a compartment's floor at a door: at the bulkhead, or at the foot of the steps down from it. */
const at = (space: string, d: (typeof doors)[number]): [number, number] => {
  const steps = stairs.find((l) => l.space === space && l.kind === 'steps' && l.top[0] === d.x);
  return steps ? [steps.foot[0], steps.foot[1]] : [d.x + (space === d.fore ? AT_BULKHEAD : -AT_BULKHEAD), d.y];
};

describe('the way through the boat', () => {
  it('has a door in every bulkhead between two compartments, within the hull and above both floors', () => {
    expect(doors.map((d) => [d.fore, d.aft])).toEqual([['fore', 'control'], ['control', 'living'], ['living', 'engine'], ['engine', 'motor']]);
    for (const d of doors) {
      for (const y of [d.y - DOOR.width / 2, d.y + DOOR.width / 2]) {
        for (const z of [d.sill, d.sill - DOOR.height]) expect(Math.hypot(y, z), `${d.fore}/${d.aft}`).toBeLessThan(R - 0.05);
      }
      for (const id of [d.fore, d.aft]) expect(cfg.compartments.find((c) => c.id === id)!.decks[0]!.floor).toBeGreaterThanOrEqual(d.sill);
    }
  });

  it('has steps where the floor lies below the sill, and a ladder to the pump room', () => {
    expect(stairs.map((l) => `${l.space} ${l.kind}`)).toEqual(['fore steps', 'engine steps', 'control hatch']);
  });

  it('is open: a walker gets to and from every door, through every compartment', () => {
    for (const c of cfg.compartments) {
      const walk = walkSpace(cfg, c.id);
      const mine = doors.filter((d) => d.fore === c.id || d.aft === c.id).map((d) => at(c.id, d));
      for (const p of mine) expect(canStand(walk, ...p), `${c.id}: at ${p.join(', ')}`).toBe(true);
      // The ends of the boat: right forward and right aft, somewhere across.
      if (c.id === 'fore') mine.push([walk.x1, 0]);
      if (c.id === 'motor') mine.push([walk.x0, 1.2]);
      for (let i = 1; i < mine.length; i++) expect(walkPath(walk, mine[0]!, mine[i]!), c.id).not.toBeNull();
    }
  });

  it('nothing stands in a doorway or in the steps', () => {
    const items = interiorItems(cfg).filter((i) => i.material !== 'deck' && !i.climb);
    const boxes = [
      ...doors.map((d) => ({ name: `${d.fore}/${d.aft}`, x: [d.x - AT_BULKHEAD, d.x + AT_BULKHEAD], y: d.y, z: d.sill })),
      ...stairs.filter((l) => l.kind === 'steps').map((l) => ({ name: `${l.space} steps`, x: [l.top[0], l.foot[0]].sort((a, b) => a - b), y: l.top[1], z: l.foot[2] })),
    ];
    for (const b of boxes) {
      for (const item of items) {
        const p = itemExtremes(item);
        const span = (k: 0 | 1 | 2) => [Math.min(...p.map((q) => q[k])), Math.max(...p.map((q) => q[k]))] as const;
        const [x0, x1] = span(0);
        const [y0, y1] = span(1);
        const [z0, z1] = span(2);
        const inside = x1 > b.x[0]! && x0 < b.x[1]! && y1 > b.y - 0.28 && y0 < b.y + 0.28 && z1 > b.z - DOOR.height + 0.05 && z0 < b.z - 0.02;
        expect(inside, `${b.name}: ${item.space} ${item.material} ${item.at.join(', ')}`).toBe(false);
      }
    }
  });

  it('the pump room is reached through its hatch: free above and below, from the control room’s doors to the pumps', () => {
    const l = stairs.find((s) => s.kind === 'hatch')!;
    const upper = walkSpace(cfg);
    const lower = walkSpace(cfg, 'control', 1);
    expect(walkPath(upper, at('control', doors[0]!), [l.top[0], l.top[1]])).not.toBeNull();
    expect(canStand(upper, PUMP_HATCH.x, PUMP_HATCH.y)).toBe(true);
    expect(canStand(lower, l.foot[0], l.foot[1])).toBe(true);
    for (const x of [lower.x0, lower.x1]) expect(walkPath(lower, [l.foot[0], l.foot[1]], [x, 0.3])).not.toBeNull();
  });

  it('both sides of every compartment are furnished', () => {
    for (const c of cfg.compartments) {
      for (const side of [-1, 1]) {
        const n = interiorItems(cfg).filter((i) => i.space === c.id && !i.climb && i.material !== 'deck' && i.at[1] * side > 0.5).length;
        expect(n, `${c.id} ${side < 0 ? 'port' : 'starboard'}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
