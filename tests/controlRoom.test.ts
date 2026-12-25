// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ControlRoomFeed } from '../src/game/controlRoomFeed';
import { freePlaySpec, GameSession } from '../src/game/session';
import { bodyToLocal } from '../src/render/coords';
import { createControlRoom } from '../src/render/controlRoom';
import { ALARM_TIME, LOOK_PITCH, STATION_NAME, STATION_ORDER, WALK, alarmFor, boatWalk, canStand, controlStations, screenFaces, shakeFor, walkPath, walkSpace, walkStep } from '../src/render/controlRoom.data';
import { shortName } from '../src/render/controlScreens';
import { interiorItems } from '../src/render/interior';
import { SUBMARINE } from '../src/sim/config/submarine';
import type { Vec3 } from '../src/sim/math/vec3';
import { ViewState } from '../src/ui/views';

const cfg = SUBMARINE;
const room = cfg.compartments.find((c) => c.id === 'control')!;
const stations = controlStations(cfg);
const free = (conditions: 'day' | 'night' = 'day', start = 'periscope') => new GameSession(freePlaySpec('westCoast', start, conditions, 'calm', '')!);

/** The look direction of a station in the body frame (yaw to starboard, pitch up). */
const lookDir = (yaw: number, pitch: number): Vec3 => [Math.cos(pitch) * Math.cos(yaw), Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch)];

describe('control room stations', () => {
  it('in their order, with their names', () => {
    expect(stations.map((s) => s.id)).toEqual([...STATION_ORDER]);
    for (const s of stations) expect(s.name).toBe(STATION_NAME[s.id]);
  });

  it('every eye stands in the room, at eye height over the upper deck, clear of the hull and of the equipment', () => {
    const R = cfg.hull.pressureHullRadius;
    for (const s of stations) {
      const room = cfg.compartments.find((c) => c.id === s.space)!;
      const floor = room.decks[s.deck ?? 0]!.floor;
      const items = interiorItems(cfg).filter((i) => i.space === s.space && !i.climb);
      const [x, y, z] = s.eye;
      expect(x, s.id).toBeGreaterThan(room.xRange[0] + 0.3);
      expect(x, s.id).toBeLessThan(room.xRange[1] - 0.3);
      expect(floor - z, s.id).toBeGreaterThan(1.4);
      expect(floor - z, s.id).toBeLessThan(1.9);
      expect(Math.hypot(y, z), s.id).toBeLessThan(R - 0.4);
      // Standing on free deck: nothing between the deck and the eye where the body stands (the floor plates aside).
      for (const it of items) {
        if (it.material === 'deck') continue;
        const d: Vec3 = [x - it.at[0], y - it.at[1], z - it.at[2]];
        let footprint: boolean;
        let half: number;
        if (it.shape.type === 'box') {
          footprint = Math.abs(d[0]) < it.shape.size[0] / 2 + 0.2 && Math.abs(d[1]) < it.shape.size[1] / 2 + 0.2;
          half = it.shape.size[2] / 2;
        } else if (it.shape.axis === 'z') {
          footprint = Math.hypot(d[0], d[1]) < it.shape.radius + 0.2;
          half = it.shape.length / 2;
        } else {
          const a = it.shape.axis === 'x' ? 0 : 1;
          footprint = Math.abs(d[a]!) < it.shape.length / 2 && Math.abs(d[1 - a]!) < it.shape.radius + 0.2;
          half = it.shape.radius;
        }
        // Overhead things (above the eye) and the lower deck's (under the floor) are no obstacle.
        const inTheWay = it.at[2] + half > z - 0.1 && it.at[2] - half < floor - 0.05;
        expect(footprint && inTheWay, `${s.id} stands in ${JSON.stringify(it.at)}`).toBe(false);
      }
    }
  });

  it('a station with a screen looks at it, and the screen faces the eye', () => {
    const faces = screenFaces(cfg);
    for (const s of stations) {
      if (!s.panel) continue;
      const f = faces.find((x) => x.panel === s.panel)!;
      const to: Vec3 = [f.center[0] - s.eye[0], f.center[1] - s.eye[1], f.center[2] - s.eye[2]];
      const len = Math.hypot(...to);
      const look = lookDir(s.yaw, s.pitch);
      const cos = (to[0] * look[0] + to[1] * look[1] + to[2] * look[2]) / len;
      expect(Math.acos(cos), s.id).toBeLessThan(0.15);
      // The face's normal (right × up) points back towards the eye.
      const n: Vec3 = [f.right[1] * f.up[2] - f.right[2] * f.up[1], f.right[2] * f.up[0] - f.right[0] * f.up[2], f.right[0] * f.up[1] - f.right[1] * f.up[0]];
      expect(n[0] * to[0] + n[1] * to[1] + n[2] * to[2], s.id).toBeLessThan(0);
      expect(len, s.id).toBeLessThan(2.6);
    }
    // Every screen belongs to a station.
    expect(faces.map((f) => f.panel).sort()).toEqual(stations.flatMap((s) => (s.panel ? [s.panel] : [])).sort());
  });
});

describe('the room and the log', () => {
  it('a grounding or a collision shakes hard; other lines not', () => {
    expect(shakeFor('Grundstötning!')).toBeGreaterThan(0.5);
    expect(shakeFor('Kollision med M/S X!')).toBeGreaterThan(0.5);
    expect(shakeFor('Fart 4 knop, ja')).toBe(0);
  });

  it('the lines that sound the alarm turn the alarm lamp', () => {
    expect(alarmFor('Läckage i Manöverrum.')).toBe(true);
    expect(alarmFor('Grundstötning!')).toBe(true);
    expect(alarmFor('Kurs 090, ja')).toBe(false);
  });

  it('tank names fit their columns on the ballast panel', () => {
    for (const t of cfg.tanks) expect(shortName(t.name).length).toBeLessThanOrEqual(10);
    expect(shortName('Kompenseringstank')).toBe('Komp.');
  });
});

describe('the view', () => {
  /** Lets the view go on for a while, a frame at a time. */
  const run = (v: ViewState, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) v.update(1 / 60);
  };

  it('←/→ go round the stations; a station looks its own way; the look turns all the way round and tilts within a limit', () => {
    const v = new ViewState();
    v.set('control');
    expect(v.stationName()).toBe('Periskopet');
    v.nextStation(-1);
    expect(v.stationName()).toBe('Förrådet');
    v.nextStation(1);
    v.nextStation(1);
    expect(v.stationName()).toBe('Pulpeten');
    run(v, 10);
    expect(v.moving).toBe(false);
    v.drag(-10000, -10000);
    expect(Math.abs(v.controlYaw)).toBeLessThanOrEqual(Math.PI);
    expect(v.controlPitch).toBeCloseTo(-LOOK_PITCH);
    v.goToStation('plot');
    run(v, 10);
    expect(v.controlYaw).toBe(0);
    expect(v.camera(0, 1)).toEqual({ mode: 'control', station: STATION_ORDER.indexOf('plot'), yaw: 0, pitch: 0 });
  });

  it('from another view a station is taken at once; in the room the eye goes there round the furniture', () => {
    const v = new ViewState();
    v.goToStation('helm');
    expect(v.moving).toBe(false);
    v.set('control');
    expect(v.camera(0, 1)).toEqual({ mode: 'control', station: STATION_ORDER.indexOf('helm'), yaw: 0, pitch: 0 });
    const walk = walkSpace(cfg);
    let changes = 0;
    v.onChange(() => changes++);
    v.goToStation('sonar');
    expect(v.moving).toBe(true);
    expect(v.stationName()).toBe('Sonarhytten');
    // The look has not jumped: it is the helm's, counted from the sonar cabin's direction.
    const helm = stations[STATION_ORDER.indexOf('helm')]!;
    const sonar = stations[STATION_ORDER.indexOf('sonar')]!;
    expect(sonar.yaw + v.controlYaw).toBeCloseTo(helm.yaw);
    let last = v.eyeNow();
    let t = 0;
    for (; v.moving && t < 20; t += 1 / 60) {
      v.update(1 / 60);
      const e = v.eyeNow();
      // Free deck all the way (a step between two free places may come a centimetre nearer a round thing).
      expect(canStand(walk, e[0], e[1], -0.01), `at ${e[0].toFixed(2)}, ${e[1].toFixed(2)}`).toBe(true);
      // No faster than the pace.
      expect(Math.hypot(e[0] - last[0], e[1] - last[1])).toBeLessThan((WALK.glide / 60) * 1.01);
      last = e;
    }
    // Some seconds through the room, not a jump and not a stroll.
    expect(t).toBeGreaterThan(1.5);
    expect(t).toBeLessThan(8);
    expect(v.camera(0, 1)).toEqual({ mode: 'control', station: STATION_ORDER.indexOf('sonar'), yaw: 0, pitch: 0 });
    // Told when it starts and when it is there.
    expect(changes).toBe(2);
  });

  it('↑ walks the way the player looks and stops at the furniture; the eye bobs and the height is the walker’s', () => {
    const v = new ViewState();
    v.set('control');
    v.goToStation('ballast');
    run(v, 10);
    // The ballast station looks to port, at its panel: ahead is into the panel.
    const from = v.eyeNow();
    v.walkDir = 1;
    run(v, 5);
    const at = v.eyeNow();
    expect(at[1]).toBeLessThan(from[1] - 0.5);
    expect(at[0]).toBeCloseTo(from[0], 1);
    expect(canStand(walkSpace(cfg), at[0], at[1])).toBe(true);
    // Stopped by the panel: no further however long the key is held.
    run(v, 2);
    expect(v.eyeNow()[1]).toBeCloseTo(at[1], 6);
    // Back again: the eye is its own height over the deck, and bobs while it goes.
    v.walkDir = -1;
    const heights = new Set<string>();
    for (let i = 0; i < 60; i++) {
      v.update(1 / 60);
      const c = v.camera(0, 1);
      if (c.mode === 'control' && c.eye) heights.add(c.eye[2].toFixed(3));
    }
    expect(heights.size).toBeGreaterThan(3);
    expect(v.eyeNow()[1]).toBeGreaterThan(at[1] + 1);
    expect(v.eyeNow()[2]).toBeCloseTo(walkSpace(cfg).z, 2);
    // The keys do nothing in another view.
    v.set('external');
    v.walkDir = 1;
    v.update(1);
    v.set('control');
    expect(v.controlEye).toBeNull();
  });

  it('a tap on the deck walks there; a tap in the furniture goes beside it or nowhere', () => {
    const v = new ViewState();
    v.set('control');
    const walk = walkSpace(cfg);
    // The starboard side aft of the plot table, clear deck.
    const goal: [number, number] = [room.xRange[0] + 3, 1.0];
    expect(canStand(walk, ...goal)).toBe(true);
    v.walkTo(...goal);
    expect(v.moving).toBe(true);
    run(v, 10);
    expect(v.moving).toBe(false);
    expect(v.eyeNow()[0]).toBeCloseTo(goal[0], 6);
    expect(v.eyeNow()[1]).toBeCloseTo(goal[1], 6);
    // The look is the player's: it has not turned.
    expect(v.controlYaw).toBe(0);
    // Outside the hull: nowhere.
    v.walkTo(goal[0], 9);
    expect(v.moving).toBe(false);
  });
});

describe('the deck to walk on', () => {
  const walk = walkSpace(cfg);

  it('every station stands on it, and each can be walked to from every other', () => {
    const walk = boatWalk(cfg);
    // The main decks; the pump room is under them (tests/boatPlan.test.ts).
    const upper = stations.filter((s) => !s.deck);
    for (const s of upper) expect(canStand(walk, s.eye[0], s.eye[1]), s.id).toBe(true);
    for (const a of upper) {
      for (const b of upper) {
        if (a === b) continue;
        const path = walkPath(walk, [a.eye[0], a.eye[1]], [b.eye[0], b.eye[1]])!;
        expect(path, `${a.id} → ${b.id}`).not.toBeNull();
        expect(path[path.length - 1]).toEqual([b.eye[0], b.eye[1]]);
        // Every leg is free, and the way is not much longer than it has to be.
        let at: [number, number] = [a.eye[0], a.eye[1]];
        let length = 0;
        for (const c of path) {
          const n = Math.ceil(Math.hypot(c[0] - at[0], c[1] - at[1]) / 0.02);
          for (let i = 0; i <= n; i++) expect(canStand(walk, at[0] + ((c[0] - at[0]) * i) / n, at[1] + ((c[1] - at[1]) * i) / n, -0.01), `${a.id} → ${b.id}`).toBe(true);
          length += Math.hypot(c[0] - at[0], c[1] - at[1]);
          at = c;
        }
        expect(length, `${a.id} → ${b.id}`).toBeLessThan(2 * Math.hypot(b.eye[0] - a.eye[0], b.eye[1] - a.eye[1]) + 2);
      }
    }
  });

  it('is clear of the furniture, the bulkheads and the hull', () => {
    const items = interiorItems(cfg).filter((i) => i.space === 'control');
    const well = items.find((i) => i.shape.type === 'cylinder' && i.shape.axis === 'z' && i.at[0] === cfg.periscope.base[0])!;
    expect(canStand(walk, well.at[0], well.at[1])).toBe(false);
    expect(canStand(walk, well.at[0], well.at[1] + 0.28 + WALK.margin + 0.02)).toBe(true);
    expect(canStand(walk, room.xRange[0] + 0.1, 0.5)).toBe(false);
    expect(canStand(walk, room.xRange[1] - 0.1, 0.5)).toBe(false);
    expect(canStand(walk, room.xRange[0] + 3, cfg.hull.pressureHullRadius - 0.3)).toBe(false);
    // The plot table, the helm console and its seats.
    expect(canStand(walk, room.xRange[0] + 4.8, -0.7)).toBe(false);
    expect(canStand(walk, room.xRange[1] - 0.8, -1.4)).toBe(false);
    expect(canStand(walk, room.xRange[1] - 1.7, -0.95)).toBe(false);
  });

  it('a step into the furniture slides along it; a step into a corner stays', () => {
    // Forward and to port into the plot table's after side: only the free part of the step, along the table.
    const table = [room.xRange[0] + 4.8, -0.7] as const;
    const beside: [number, number] = [table[0] - 0.7 - WALK.margin - 0.01, -0.5];
    expect(canStand(walk, ...beside)).toBe(true);
    const [x, y] = walkStep(walk, beside, 0.05, -0.05);
    expect(x).toBe(beside[0]);
    expect(y).toBeCloseTo(beside[1] - 0.05, 9);
    // Straight into it: no step at all.
    expect(walkStep(walk, beside, 0.05, 0)).toEqual(beside);
    // A whole free step is taken as it is.
    expect(walkStep(walk, [room.xRange[0] + 3, 1.0], 0.05, 0.02)).toEqual([room.xRange[0] + 3.05, 1.02]);
  });
});

describe('what the room shows of a game', () => {
  it('white light by day; red at night, and with the periscope going up', () => {
    const day = free();
    const f = new ControlRoomFeed();
    f.sample(day, true);
    expect(f.frame(day.sim.t).lighting).toBe('white');
    day.ctrl.submit({ kind: 'periscope', up: true }, 'keyboard');
    for (let i = 0; i < 200; i++) day.step();
    f.sample(day, false);
    expect(f.frame(day.sim.t).lighting).toBe('red');
    const night = free('night');
    f.sample(night, false);
    expect(f.frame(night.sim.t).lighting).toBe('red');
  });

  it('a grounding shakes the room and it dies away; an alarm line turns the lamp for a while; the screens once per sample', () => {
    const s = free();
    const f = new ControlRoomFeed();
    f.sample(s, true);
    const first = f.frame(10);
    expect(first.screens?.helm.depth).toBeCloseTo(s.sim.telemetry().depth);
    expect(first.screens?.ballast.tanks.length).toBe(cfg.tanks.length);
    expect(f.frame(10).screens).toBeNull();
    expect(first.shake).toBe(0);
    f.onLog('Grundstötning!', 10);
    expect(f.frame(10).shake).toBeCloseTo(shakeFor('Grundstötning!'));
    expect(f.frame(12).shake).toBeLessThan(0.1);
    f.onLog('Läckage i Manöverrum.', 10);
    expect(f.frame(10 + ALARM_TIME - 1).alarm).toBe(true);
    expect(f.frame(10 + ALARM_TIME + 1).alarm).toBe(false);
    f.reset();
    expect(f.frame(10).shake).toBe(0);
  });

  it('water in the room is its fraction of the room, and a leak keeps the alarm lamp on', () => {
    const spec = freePlaySpec('westCoast', 'periscope', 'day', 'calm', '')!;
    const s = new GameSession({ ...spec, initial: { ...spec.initial, leaks: { control: 0.02 } } });
    for (let i = 0; i < 1000; i++) s.step();
    const f = new ControlRoomFeed();
    f.sample(s, false);
    const fr = f.frame(s.sim.t);
    const i = cfg.compartments.indexOf(room);
    expect(fr.water[i]).toBeGreaterThan(0);
    expect(fr.water[i]).toBeLessThan(0.5);
    expect(fr.alarm).toBe(true);
  });
});

describe('the room in 3D', () => {
  it('builds, takes a frame with water and an alarm, and a ray from a station hits its screen', () => {
    const r = createControlRoom(cfg);
    r.update({ lighting: 'red', alarm: true, shake: 0.5, water: [0, 0.2], diesels: true, doors: [1, 0], screens: null }, [0, 0, -1], 3);
    expect(r.scene.children.length).toBeGreaterThan(10);
    const water = r.scene.children.find((o) => o instanceof THREE.Mesh && (o.material as THREE.MeshBasicMaterial).opacity === 0.6 && o.visible);
    expect(water).toBeDefined();
    for (const s of r.stations) {
      if (!s.panel) continue;
      const f = screenFaces(cfg).find((x) => x.panel === s.panel)!;
      const from = bodyToLocal(s.eye);
      const dir = bodyToLocal(f.center).sub(from).normalize();
      expect(r.pick(new THREE.Raycaster(from, dir)), s.id).toBe(s.panel);
    }
    // Looking away from every screen hits none.
    const p = r.stations[0]!;
    expect(r.pick(new THREE.Raycaster(bodyToLocal(p.eye), new THREE.Vector3(0, -1, 0)))).toBeNull();
  });
});

describe('the field of view', () => {
  it('68° on a wide screen; wider on a phone held upright, at most 100°', async () => {
    const { controlFov } = await import('../src/render/scene');
    expect(controlFov(16 / 9)).toBe(68);
    expect(controlFov(375 / 812)).toBe(100);
    expect(controlFov(0.8)).toBeGreaterThan(68);
  });
});
