// The trawl is drawn where it catches: the mouth follows the trawler's track (`VesselState.mouth`), the snapshot
// carries it to the page, the mirror keeps it, and the graphics put the net there (src/render/vessels.ts).
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SharedWorld } from '../src/control/sharedWorld';
import { RemoteSession } from '../src/net/mirror';
import { snapshotFor, worldInfo } from '../src/net/snapshot';
import { threeToNed } from '../src/render/coords';
import { Vessel, trawlPose, type VesselDef, type VesselState } from '../src/sim/vessel';

/** A trawler going north and then east round a corner, 30 km from the boats. */
const trawler: VesselDef = {
  id: 'tr', name: 'trålaren', kind: 'fishing', length: 30, beam: 8, draft: 4, speed: 3, turnRate: 0.05, route: [[30000, 0], [30300, 0], [30300, 900]], repeat: 'shuttle', propellerRps: 2, blades: 4,
  trawl: { distance: 350, width: 35, top: 20, bottom: 45 },
};

/** Where the old drawing had the mouth: rigidly astern along the heading. */
const rigid = (s: VesselState): [number, number] => [s.north - 350 * Math.cos(s.heading), s.east - 350 * Math.sin(s.heading)];

/** A trawler stepped alone until it is `seconds` past the start. */
function towed(seconds: number): Vessel {
  const v = new Vessel(trawler);
  for (let i = 0; i < seconds * 100; i++) v.step(0.01);
  return v;
}

/** The view of one ship with the 2D canvas of the lights stood in for. */
async function withView<T>(run: (view: import('../src/render/vessels').VesselView, scene: THREE.Scene) => T): Promise<T> {
  const ctx2d = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, fillStyle: '' };
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d }) });
  try {
    const { VesselView } = await import('../src/render/vessels');
    const scene = new THREE.Scene();
    const view = new VesselView(scene);
    view.setVessels([trawler]);
    return run(view, scene);
  } finally {
    vi.unstubAllGlobals();
  }
}

describe("the trawl's mouth", () => {
  it('is in the state of a trawler only, and a step leaves an earlier copy of the state as it was', () => {
    const v = new Vessel(trawler);
    expect(v.state.mouth).toEqual([30000 - 350, 0]);
    const copy = { ...v.state };
    for (let i = 0; i < 1000; i++) v.step(0.01);
    expect(copy.mouth).toEqual([30000 - 350, 0]);
    expect(v.state.mouth![0]).toBeCloseTo(30000 - 350 + 30, 6);
    const plain = { ...trawler };
    delete plain.trawl;
    expect('mouth' in new Vessel(plain).state).toBe(false);
  });

  it('after a corner it is far from the place straight astern, and `trawlPose` gives the real one', () => {
    // 100 s to the corner, the turn, and a minute along the new leg: the net still comes up the old one.
    const v = towed(190);
    const pose = trawlPose(v.state, trawler.trawl!);
    expect(pose.mouth).toEqual(v.state.mouth);
    const astern = rigid(v.state);
    expect(Math.hypot(pose.mouth[0] - astern[0], pose.mouth[1] - astern[1])).toBeGreaterThan(100);
    // The tow points from the mouth to the ship, not along the heading.
    expect(Math.abs(pose.bearing - v.state.heading)).toBeGreaterThan(0.3);
    // A state without a mouth (from a server that does not send it): straight astern.
    const bare = { ...v.state };
    delete bare.mouth;
    expect(trawlPose(bare, trawler.trawl!)).toEqual({ mouth: astern, bearing: v.state.heading });
  });
});

describe('the trawl on the page', () => {
  it('the snapshot carries the mouth, and the mirror has it between the snapshots', () => {
    const w = new SharedWorld({ area: 'atlantic', sea: 'calm', conditions: 'day' });
    w.world.add([trawler]);
    const p = w.join('a', 'U Sälen')!;
    const k = w.world.vessels.findIndex((v) => v.def.id === 'tr');
    for (let i = 0; i < 150 * 100; i++) w.step();
    const a = snapshotFor(w, p);
    for (let i = 0; i < 10; i++) w.step();
    const b = snapshotFor(w, p);
    const real = w.world.vessels[k]!;
    expect(b.vessels[k]!.mouth).toEqual(real.mouth);
    expect(a.vessels[k]!.mouth).not.toEqual(b.vessels[k]!.mouth);
    // The other ships' states have no such field.
    expect(b.vessels.filter((v) => 'mouth' in v)).toHaveLength(1);
    // Through JSON, as over the network, into the page's mirror.
    const wire = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
    const s = new RemoteSession(wire(worldInfo(w, p)), () => {}, () => {});
    s.receive(wire(a), 0);
    s.receive(wire(b), 0.1);
    s.frame(0.25);
    const drawn = s.world.vessels[k]!.state;
    expect(drawn.mouth![0]).toBeCloseTo(real.mouth![0], 6);
    expect(drawn.mouth![1]).toBeCloseTo(real.mouth![1], 6);
    // Half way between the two snapshots.
    s.frame(0.2);
    expect(drawn === s.world.vessels[k]!.state).toBe(true);
    expect(s.world.vessels[k]!.state.mouth![1]).toBeCloseTo((a.vessels[k]!.mouth![1] + b.vessels[k]!.mouth![1]) / 2, 6);
    const astern = rigid(s.world.vessels[k]!.state);
    expect(Math.hypot(s.world.vessels[k]!.state.mouth![0] - astern[0], s.world.vessels[k]!.state.mouth![1] - astern[1])).toBeGreaterThan(100);
  });

  it('the net is drawn at the real mouth, opening along the tow, with the warps from the stern to its corners', async () => {
    const v = towed(190);
    await withView((view, scene) => {
      view.update([v.state], () => 0, false);
      scene.updateMatrixWorld(true);
      const group = scene.getObjectByName('trawl:tr')!;
      expect(group.visible).toBe(true);
      const [net, port, starboard] = group.children as [THREE.Group, THREE.Mesh, THREE.Mesh];
      const at = threeToNed(net.getWorldPosition(new THREE.Vector3()));
      expect(at[0]).toBeCloseTo(v.mouth![0], 6);
      expect(at[1]).toBeCloseTo(v.mouth![1], 6);
      // Not where it was drawn before.
      const astern = rigid(v.state);
      expect(Math.hypot(at[0] - astern[0], at[1] - astern[1])).toBeGreaterThan(100);
      // The net's own −Z (its open end) points along the tow, towards the ship.
      const open = threeToNed(new THREE.Vector3(0, 0, -1).applyQuaternion(net.getWorldQuaternion(new THREE.Quaternion())));
      const tow = v.towBearing;
      expect(open[0]).toBeCloseTo(Math.cos(tow), 6);
      expect(open[1]).toBeCloseTo(Math.sin(tow), 6);
      // The funnel reaches from the front of the mouth that catches (20 m ahead of its middle) to the cod end.
      const mesh = net.children[0]!;
      const along = [30, -30].map((y) => {
        const c = threeToNed(new THREE.Vector3(0, y, 0).applyMatrix4(mesh.matrixWorld));
        return (c[0] - v.mouth![0]) * Math.cos(tow) + (c[1] - v.mouth![1]) * Math.sin(tow);
      });
      // The wide end (the cylinder's top) 20 m ahead of the mouth's middle, the cod end 40 m astern of it.
      expect(along[0]).toBeCloseTo(20, 4);
      expect(along[1]).toBeCloseTo(-40, 4);
      // Each warp ends at the ship's stern and at a corner of the mouth, at the trawl's top.
      for (const [warp, side] of [[port, -1], [starboard, 1]] as const) {
        const ends = [0.5, -0.5].map((y) => threeToNed(new THREE.Vector3(0, y, 0).applyMatrix4(warp.matrixWorld)));
        const atNet = ends.find((e) => Math.abs(e[2] - trawler.trawl!.top) < 0.01)!;
        const atShip = ends.find((e) => Math.abs(e[2]) < 0.01)!;
        expect(atNet).toBeDefined();
        expect(atNet[0]).toBeCloseTo(v.mouth![0] - (side * 17.5) * Math.sin(tow), 4);
        expect(atNet[1]).toBeCloseTo(v.mouth![1] + (side * 17.5) * Math.cos(tow), 4);
        expect(Math.hypot(atShip[0] - v.state.north, atShip[1] - v.state.east)).toBeLessThan(trawler.length / 2 + 1);
      }
    });
  });

  it('a state without a mouth is drawn straight astern, and a sinking trawler has no trawl', async () => {
    const v = towed(190);
    const bare = { ...v.state };
    delete bare.mouth;
    await withView((view, scene) => {
      view.update([bare], () => 0, false);
      scene.updateMatrixWorld(true);
      const group = scene.getObjectByName('trawl:tr')!;
      const at = threeToNed(group.children[0]!.getWorldPosition(new THREE.Vector3()));
      const astern = rigid(v.state);
      expect(at[0]).toBeCloseTo(astern[0], 6);
      expect(at[1]).toBeCloseTo(astern[1], 6);
      view.update([{ ...v.state, sinking: true, sunk: 0.2 }], () => 0, false);
      expect(group.visible).toBe(false);
    });
  });
});
