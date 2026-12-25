// @vitest-environment happy-dom
/** The way through the boat: every door and ladder can be reached, from the fore room to the motor room. */
import { describe, expect, it } from 'vitest';
import { SUBMARINE } from '../src/sim/config/submarine';
import { AT_BULKHEAD, DOOR, PUMP_HATCH, doorways, ladders } from '../src/render/boatPlan';
import { STATION_ORDER, boatWalk, canStand, controlStations, eyeHeight, floorAt, walkPath, walkSpace } from '../src/render/controlRoom.data';
import * as THREE from 'three';
import { createControlRoom } from '../src/render/controlRoom';
import { bodyToLocal } from '../src/render/coords';
import { interiorItems, itemExtremes } from '../src/render/interior';
import { followView, viewInfo } from '../src/game/wiring';
import { parseView } from '../src/net/protocol';
import { ViewState } from '../src/ui/views';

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

describe('walking through the whole boat', () => {
  const stations = controlStations(cfg);
  const run = (v: ViewState, seconds: number, each?: () => void) => {
    for (let t = 0; t < seconds && (v.moving || v.walkDir !== 0); t += 1 / 60) {
      v.update(1 / 60);
      each?.();
    }
  };

  it('goes from the fore room to the motor room with the eye at its height over the floor, down and up the steps, without a jump', () => {
    const v = new ViewState();
    v.goToStation('fore');
    v.set('control');
    expect(v.space()).toBe('fore');
    v.goToStation('motor');
    const seen = new Set<string>();
    let last = v.eyeNow();
    run(v, 30, () => {
      const e = v.eyeNow();
      seen.add(v.space());
      expect(Math.abs(e[2] - eyeHeight(cfg, e[0], e[1]))).toBeLessThan(0.15);
      // 1.5 m down over the steps' length, no faster than that slope allows at the pace through the boat.
      expect(Math.abs(e[2] - last[2])).toBeLessThan(0.25);
      last = e;
    });
    expect(v.moving).toBe(false);
    expect([...seen]).toEqual(cfg.compartments.map((c) => c.id));
  });

  it('on the keys the steps are walked: aft out of the fore room the eye rises to the control room’s', () => {
    const v = new ViewState();
    v.goToStation('fore');
    v.set('control');
    const d = doors[0]!;
    v.walkTo(d.x + 1.8, d.y);
    run(v, 10);
    const low = v.eyeNow()[2];
    // Looking aft, along the steps.
    v.controlYaw = Math.PI;
    v.walkDir = 1;
    for (let i = 0; i < 90; i++) v.update(1 / 60);
    expect(v.space()).toBe('control');
    expect(low - v.eyeNow()[2]).toBeGreaterThan(1.2);
  });

  it('a shut door is in the way, for the keys, the taps and the stations; one that shuts on the way stops the walk', () => {
    const shut = boatWalk(cfg, [false, true, false, false]);
    const eye = (id: string): [number, number] => {
      const s = stations.find((q) => q.id === id)!;
      return [s.eye[0], s.eye[1]];
    };
    expect(walkPath(shut, eye('periscope'), eye('living'))).toBeNull();
    expect(walkPath(shut, eye('periscope'), eye('fore'))).not.toBeNull();
    const v = new ViewState();
    v.set('control');
    v.setDoors([1, 1, 1, 1]);
    expect(v.goToStation('engine')).toBe(false);
    expect(v.stationName()).toBe('Periskopet');
    // Plats goes past the rooms that cannot be reached.
    v.nextStation(-1);
    expect(v.stationName()).toBe('Pumparna');
    run(v, 20);
    v.setDoors([0, 0, 0, 0]);
    expect(v.goToStation('motor')).toBe(true);
    for (let i = 0; i < 10; i++) v.update(1 / 60);
    v.setDoors([1, 1, 1, 1]);
    run(v, 10);
    expect(v.moving).toBe(false);
    expect(v.space()).toBe('control');
    const e = v.eyeNow();
    expect(canStand(boatWalk(cfg, [true, true, true, true]), e[0], e[1])).toBe(true);
  });

  it('a door shut on someone in it lets them out to the nearer side', () => {
    const v = new ViewState();
    v.set('control');
    const d = doors[1]!;
    v.walkTo(d.x + 0.1, d.y);
    run(v, 10);
    expect(v.eyeNow()[0]).toBeCloseTo(d.x + 0.1, 6);
    v.setDoors([1, 1, 1, 1]);
    run(v, 5);
    expect(v.space()).toBe('control');
    const e = v.eyeNow();
    expect(canStand(boatWalk(cfg, [true, true, true, true]), e[0], e[1])).toBe(true);
  });

  it('is drawn: a tap on each room’s floor and on the steps is a place to walk to, and a shut door hides the next room', () => {
    const r = createControlRoom(cfg);
    const frame = (door: number) => r.update({ lighting: 'white', alarm: false, shake: 0, water: [], diesels: true, doors: [door, door, door, door], screens: null }, [0, 0, -1], 1, 0.5);
    frame(0);
    r.scene.updateMatrixWorld(true);
    const down = new THREE.Vector3(0, -1, 0);
    const places: [number, number][] = [...stations.map((s): [number, number] => [s.eye[0], s.eye[1]]), ...stairs.filter((l) => l.kind === 'steps').map((l): [number, number] => [(l.top[0] + l.foot[0]) / 2, l.top[1]])];
    for (const [x, y] of places) {
      const pump = stations.some((s) => s.deck === 1 && s.eye[0] === x && s.eye[1] === y) ? 1 : 0;
      r.setHatch(pump === 1);
      const at = r.deckAt(new THREE.Raycaster(bodyToLocal([x, y, eyeHeight(cfg, x, y, pump)]), down));
      expect(at, `${x}, ${y} (floor ${floorAt(cfg, x, y)})`).not.toBeNull();
      expect(at![0]).toBeCloseTo(x, 3);
      expect(at![2]).toBe(pump);
    }
    // Aft through each door, at the height of its middle.
    for (const d of doors) {
      const ray = () => new THREE.Raycaster(bodyToLocal([d.x + 0.3, d.y, d.sill - 1]), new THREE.Vector3(0, 0, 1));
      const reach = () => ray().intersectObjects(r.scene.children, false).find((h) => h.object.visible)?.distance ?? Infinity;
      frame(0);
      expect(reach(), `${d.fore}/${d.aft} open`).toBeGreaterThan(0.6);
      frame(1);
      expect(reach(), `${d.fore}/${d.aft} shut`).toBeLessThan(0.6);
    }
  });
});

describe('the hull in glass', () => {
  it('is the player’s choice inside the boat, apart from the cutaway’s, and follows to the shared screen', () => {
    const v = new ViewState();
    v.set('control');
    expect(v.camera(0, 1)).not.toHaveProperty('glass');
    v.toggleGlassHull();
    expect(v.camera(0, 1)).toMatchObject({ mode: 'control', glass: true });
    expect(v.cutPlan).toBe('side');
    const screen = new ViewState();
    const said = parseView(JSON.parse(JSON.stringify(viewInfo(v))));
    expect(said).not.toBeNull();
    followView(screen, said!, 0.1);
    expect(screen.glassHull).toBe(true);
    expect(screen.cutPlan).toBe('side');
    // Out in the cutaway its own cut is told, and the hull's glass is kept.
    v.set('cutaway');
    v.toggleCutPlan();
    followView(screen, viewInfo(v), 0.1);
    expect(screen.cutPlan).toBe('top');
    expect(screen.glassHull).toBe(true);
  });

  it('leaves the room’s own background out, and the screens and the deck can still be tapped', () => {
    const r = createControlRoom(cfg);
    r.update({ lighting: 'white', alarm: false, shake: 0, water: [], diesels: false, doors: [0, 0, 0, 0], screens: null }, [0, 0, -1], 1);
    r.scene.updateMatrixWorld(true);
    expect(r.scene.background).not.toBeNull();
    r.setGlass(true);
    expect(r.scene.background).toBeNull();
    const eye = controlStations(cfg)[0]!.eye;
    expect(r.deckAt(new THREE.Raycaster(bodyToLocal(eye), new THREE.Vector3(0, -1, 0)))).not.toBeNull();
    r.setGlass(false);
    expect(r.scene.background).not.toBeNull();
  });
});

describe('the pump room under the deck', () => {
  const run = (v: ViewState, seconds: number, each?: () => void) => {
    for (let t = 0; t < seconds && v.moving; t += 1 / 60) {
      v.update(1 / 60);
      each?.();
    }
  };
  const low = floorAt(cfg, 7, 0, 1);

  it('its station is reached down the ladder and left up it, the eye never through the deck beside the hatch', () => {
    const v = new ViewState();
    v.set('control');
    expect(v.roomId()).toBe('control');
    for (const [id, room] of [['pumps', 'pumps'], ['motor', 'motor'], ['pumps', 'pumps'], ['fore', 'fore']] as const) {
      expect(v.goToStation(id)).toBe(true);
      let last = v.eyeNow();
      run(v, 30, () => {
        const e = v.eyeNow();
        // Down or up only on the hatch.
        if (last[0] > 3.4 && last[0] < 12 && Math.abs(e[2] - last[2]) > 0.05) expect(Math.hypot(e[0] - PUMP_HATCH.x, e[1] - PUMP_HATCH.y), `${id} at ${e.join(', ')}`).toBeLessThan(0.4);
        last = e;
      });
      expect(v.moving, id).toBe(false);
      expect(v.roomId(), id).toBe(room);
      const s = controlStations(cfg)[STATION_ORDER.indexOf(id)]!;
      expect(v.eyeNow()).toEqual(s.eye);
    }
  });

  it('a new order or the keys on the ladder wait until one is off it', () => {
    const v = new ViewState();
    v.set('control');
    v.goToStation('pumps');
    while (v.moving && v.eyeNow()[2] < -1) v.update(1 / 60);
    const [x, y] = v.eyeNow();
    expect([x, y]).toEqual([PUMP_HATCH.x, PUMP_HATCH.y]);
    v.walkDir = 1;
    v.update(1 / 60);
    expect(v.eyeNow()[0]).toBe(x);
    v.walkDir = 0;
    expect(v.goToStation('helm')).toBe(true);
    let deepest = -9;
    run(v, 30, () => (deepest = Math.max(deepest, v.eyeNow()[2])));
    // To the foot first, then up again.
    expect(deepest).toBeCloseTo(eyeHeight(cfg, 7, 0, 1), 1);
    expect(v.roomId()).toBe('control');
    expect(v.stationName()).toBe('Pulpeten');
  });

  it('shut doors do not close it, and the keys walk its own floor', () => {
    const v = new ViewState();
    v.set('control');
    v.setDoors([1, 1, 1, 1]);
    expect(v.goToStation('pumps')).toBe(true);
    run(v, 30);
    v.walkDir = 1;
    for (let i = 0; i < 300; i++) v.update(1 / 60);
    const e = v.eyeNow();
    expect(v.roomId()).toBe('pumps');
    expect(canStand(walkSpace(cfg, 'control', 1), e[0], e[1])).toBe(true);
    expect(low - e[2]).toBeCloseTo(floorAt(cfg, 7, 0) - eyeHeight(cfg, 7, 0), 2);
  });

  it('a tap on the hatch leads down, and one on the ladder up again', () => {
    const r = createControlRoom(cfg);
    r.update({ lighting: 'white', alarm: false, shake: 0, water: [], diesels: false, doors: [0, 0, 0, 0], screens: null }, [0, 0, -1], 1);
    r.scene.updateMatrixWorld(true);
    const to = (from: [number, number, number], at: [number, number, number]) => {
      const o = bodyToLocal(from);
      return r.deckAt(new THREE.Raycaster(o, bodyToLocal(at).sub(o).normalize()));
    };
    expect(to([7, 0.4, eyeHeight(cfg, 7, 0.4)], [PUMP_HATCH.x, PUMP_HATCH.y, floorAt(cfg, 7, 0.4)])?.[2]).toBe(1);
    r.setHatch(true);
    expect(to([7, 0.3, eyeHeight(cfg, 7, 0.3, 1)], [PUMP_HATCH.x, PUMP_HATCH.y, floorAt(cfg, 7, 0.3)])?.[2]).toBe(0);
  });
});

