// The first touch of a collision (WorldEvent 'struck', the log line "Smäll mot skrovet!"): told in the step the hulls
// meet, with the sound and a first shake; the line with the blow's energy follows when the blow is counted. One
// spoken line and one full shake per blow.
import { describe, expect, it } from 'vitest';
import { cueFor } from '../src/audio/director';
import { speechFor } from '../src/audio/voice';
import { Controller, STRUCK, type LogEntry } from '../src/control/controller';
import { ControlRoomFeed } from '../src/game/controlRoomFeed';
import { FIRST_TOUCH_SHAKE, alarmFor, collisionShake } from '../src/render/controlRoom.data';
import { COLLISION } from '../src/sim/config/collision';
import { Simulation } from '../src/sim/simulation';
import type { VesselDef } from '../src/sim/vessel';
import { World } from '../src/sim/world';
import { SharedWorld } from '../src/control/sharedWorld';
import { RemoteSession } from '../src/net/mirror';
import { snapshotFor, worldInfo } from '../src/net/snapshot';

const KN = 1852 / 3600;
const still = { speed: 0, toward: 0, decay: 50 };
/** A freighter going east along north = 0, its bow 40 m west of the boat; it keeps no lookout. */
const freighter = (knots: number): VesselDef => ({
  id: 'f', name: 'M/S Ett', kind: 'freighter', length: 120, beam: 18, draft: 7, speed: knots * KN, turnRate: 0.02, route: [[0, -100], [0, 6000]], repeat: 'loop', propellerRps: 1, blades: 4, lookout: false,
});

/** The boat lying across the freighter's course on the surface; runs to the first touch and gives the log then. */
function struck(knots: number): { c: Controller; touch: number; atTouch: LogEntry[] } {
  const c = new Controller(new Simulation({ area: 'atlantic', current: still, heading: 0 }));
  c.world.add([freighter(knots)]);
  for (let i = 0; i < 6000 && !c.world.collision; i++) c.step();
  expect(c.world.collision).not.toBeNull();
  return { c, touch: c.sim.t, atTouch: c.log.filter((e) => e.t === c.sim.t) };
}
const run = (c: Controller, s: number) => {
  for (let i = 0; i < Math.round(s * 100); i++) c.step();
};
const blowLines = (c: Controller) => c.log.filter((e) => /^Kollision med/.test(e.text));
const firstLines = (c: Controller) => c.log.filter((e) => e.text === STRUCK);

describe('the first touch of a collision', () => {
  it('is logged in the step the hulls meet, before the blow is counted', () => {
    const { c, touch, atTouch } = struck(10);
    expect(atTouch.map((e) => e.text)).toContain(STRUCK);
    expect(blowLines(c)).toHaveLength(0); // the energy is not known yet
    run(c, COLLISION.blowTime + 0.05);
    expect(firstLines(c)).toHaveLength(1);
    expect(blowLines(c)).toHaveLength(1);
    const blow = blowLines(c)[0]!;
    expect(blow.t).toBeGreaterThan(touch + 0.05);
    expect(blow.t).toBeLessThanOrEqual(touch + COLLISION.blowTime + 1e-6);
  });

  it('gives the sound at once and is not read out; the blow\'s line is read out, once', () => {
    const { c } = struck(10);
    run(c, 3);
    const lines = [...firstLines(c), ...blowLines(c)];
    expect(cueFor(STRUCK)).toBe('collision');
    expect(lines.filter((e) => cueFor(e.text) === 'collision')).toHaveLength(1);
    expect(lines.filter((e) => speechFor(e.text, e.kind, e.source) !== null).map((e) => e.text)).toEqual(['Kollision med M/S Ett!']);
    // Not an alarm line of its own, and nothing else that knows a collision's line takes it for one.
    expect(alarmFor(STRUCK)).toBe(false);
    expect(/^Kollision/.test(STRUCK)).toBe(false);
  });

  it('shakes the room at once, less than the blow does: one shake that grows, not two at full strength', () => {
    const { c, touch } = struck(10);
    run(c, 3);
    const first = firstLines(c)[0]!;
    const blow = blowLines(c)[0]!;
    const feed = new ControlRoomFeed();
    feed.onLog(first.text, first.t, first.energy);
    const atOnce = feed.frame(touch).shake;
    expect(atOnce).toBeGreaterThan(0.2);
    expect(atOnce).toBeLessThanOrEqual(FIRST_TOUCH_SHAKE);
    feed.onLog(blow.text, blow.t, blow.energy);
    const full = feed.frame(blow.t).shake;
    expect(full).toBeCloseTo(collisionShake(blow.energy!), 9);
    expect(full).toBeGreaterThan(1.5 * atOnce);
    // The first touch's energy is what the closing motion holds, without the added mass: the same size as what the blow took.
    expect(first.energy!).toBeGreaterThan(0.3 * blow.energy!);
    expect(first.energy!).toBeLessThan(1.5 * blow.energy!);
  });

  it('a light touch shakes a little at once, and no more than the blow', () => {
    const c = new Controller(new Simulation({ depth: 4, heading: 0, speed: 0.2, neutral: true, current: { speed: 0, toward: 0, decay: 1 } }));
    c.sim.commands.rps = 0;
    c.world.add([{ ...freighter(0), route: [[40, 0], [40, 3000]] }]);
    run(c, 90);
    expect(firstLines(c)).toHaveLength(1);
    expect(blowLines(c)).toHaveLength(1);
    const first = firstLines(c)[0]!;
    const feed = new ControlRoomFeed();
    feed.onLog(first.text, first.t, first.energy);
    expect(feed.frame(first.t).shake).toBeLessThan(0.1);
    expect(feed.frame(first.t).shake).toBeLessThanOrEqual(collisionShake(blowLines(c)[0]!.energy!));
  });

  it('a keel scraping along the sail is one blow at a time: one first touch per blow', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', depth: 10, neutral: true, current: still }));
    c.sim.commands.rps = 0;
    c.world.add([{ ...freighter(10), route: [[-300, 0], [2000, 0]] }]);
    run(c, 60);
    expect(blowLines(c).length).toBeGreaterThan(0);
    expect(firstLines(c)).toHaveLength(blowLines(c).length);
    // Each first touch comes before its blow's line.
    firstLines(c).forEach((f, i) => expect(f.t).toBeLessThan(blowLines(c)[i]!.t));
  });

  it('two boats: each is told at the first touch, once', () => {
    const a = new Simulation({ area: 'atlantic', depth: 40, neutral: true, speed: 6 * KN, heading: 0, current: still });
    const b = new Simulation({ area: 'atlantic', north: 75, depth: 40, neutral: true, heading: Math.PI / 2, current: still });
    const world = new World(a);
    world.addSub(b, 'U Tumlaren');
    const ca = new Controller(a, world);
    const cb = new Controller(b, world);
    let touch: number | null = null;
    for (let i = 0; i < 2000; i++) {
      ca.beforeStep();
      cb.beforeStep();
      world.step();
      ca.afterStep();
      cb.afterStep();
      if (touch === null && world.touchingSub(a)) {
        touch = world.t;
        expect(firstLines(ca).map((e) => e.t)).toEqual([touch]);
        expect(blowLines(ca)).toHaveLength(0);
      }
    }
    expect(touch).not.toBeNull();
    for (const c of [ca, cb]) {
      expect(firstLines(c)).toHaveLength(1);
      expect(blowLines(c)).toHaveLength(1);
      expect(firstLines(c)[0]!.t).toBeLessThan(blowLines(c)[0]!.t);
    }
  });
});

describe('the first touch on the page (through the server\'s log lines)', () => {
  it('the line reaches the mirror with its energy before the blow\'s line: one sound, one spoken line, a shake that grows', () => {
    const w = new SharedWorld({ area: 'atlantic', sea: 'calm', conditions: 'day' });
    const p = w.join('a', 'U Sälen')!;
    const [n, e] = [p.ctrl.sim.y[0]!, p.ctrl.sim.y[1]!];
    w.world.add([{ ...freighter(10), route: [[n, e - 110], [n, e + 6000]] }]);
    // As the server: the lines gather and go out with every tenth step, through JSON.
    const wire = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
    const page = new RemoteSession(wire(worldInfo(w, p)), () => {}, () => {});
    page.receive(wire(snapshotFor(w, p)), 0);
    const got: LogEntry[] = [];
    page.ctrl.onLog((x) => got.push(x));
    let pending: LogEntry[] = [];
    p.ctrl.onLog((x) => pending.push({ ...x }));
    let touch: number | null = null;
    /** The batch (its number) each line came to the page in. */
    const batchOf = new Map<LogEntry, number>();
    let touchBatch = -1;
    for (let i = 1; i <= 3000; i++) {
      w.step();
      if (touch === null && w.world.collisionOf(p.ctrl.sim)) {
        touch = w.t;
        touchBatch = Math.ceil(i / 10);
      }
      if (i % 10 === 0) {
        const before = got.length;
        page.ctrl.receiveLog(wire(pending));
        pending = [];
        for (const x of got.slice(before)) batchOf.set(x, i / 10);
      }
    }
    expect(touch).not.toBeNull();
    const first = got.filter((x) => x.text === STRUCK);
    const blow = got.filter((x) => /^Kollision med/.test(x.text));
    expect(first).toHaveLength(1);
    expect(blow).toHaveLength(1);
    expect(first[0]!.t).toBe(touch);
    // It goes out with the first batch after the touch, the blow's line with a later one.
    expect(batchOf.get(first[0]!)).toBe(touchBatch);
    expect(batchOf.get(blow[0]!)!).toBeGreaterThan(touchBatch);
    expect(first[0]!.energy).toBeGreaterThan(1e6);
    expect(got.filter((x) => cueFor(x.text) === 'collision')).toHaveLength(1);
    expect(got.filter((x) => /Smäll|Kollision/.test(x.text) && speechFor(x.text, x.kind, x.source) !== null)).toHaveLength(1);
    const feed = new ControlRoomFeed();
    feed.onLog(first[0]!.text, first[0]!.t, first[0]!.energy);
    const atOnce = feed.frame(first[0]!.t).shake;
    feed.onLog(blow[0]!.text, blow[0]!.t, blow[0]!.energy);
    expect(atOnce).toBeGreaterThan(0.2);
    expect(feed.frame(blow[0]!.t).shake).toBeGreaterThan(1.5 * atOnce);
  });
});
