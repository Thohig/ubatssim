/**
 * Other vessels: simple low-poly ships (hull, superstructure, funnel or
 * wheelhouse) with navigation lights: masthead (white), port (red),
 * starboard (green) and stern (white). The lights glow at night and in fog.
 *
 * The ships are primitives until public/models/fartyg.glb has loaded (built in Blender,
 * assets/blender/fartyg.blend): then each kind is its modelled hull and superstructure, scaled to the ship's
 * length, beam and draught (`shipParts`).
 */
import * as THREE from 'three';
import { SNAG } from '../sim/config/hazards';
import { trawlPose, type TrawlDef, type VesselDef, type VesselKind, type VesselState } from '../sim/vessel';
import { nedToThree } from './coords';
import { disposeTree } from './dispose';
import { loadModel } from './hullParts';

interface ShipModel {
  root: THREE.Group;
  lights: THREE.Sprite[];
  /** The trawl of a ship that tows one: drawn in the world, where the net is, not fixed to the ship. */
  trawl?: TrawlModel;
}

/** A trawl as it is drawn: the net behind its mouth and the two warps from the ship's stern to the mouth's corners. */
interface TrawlModel {
  def: TrawlDef;
  /** Everything of the trawl, in the world's frame (named `trawl:<vessel id>`). */
  group: THREE.Group;
  /** At the mouth's middle on the surface, turned with the tow (−Z towards the ship). */
  net: THREE.Group;
  /** Unit cylinders along +Y, port then starboard. */
  warps: [THREE.Mesh, THREE.Mesh];
  /** Where the warps leave the ship, in its own frame. */
  stern: [THREE.Vector3, THREE.Vector3];
}

/** How far the net reaches behind the mouth's middle [m] (the cod end). */
const NET_TAIL = 40;
const UP = new THREE.Vector3(0, 1, 0);
const from = new THREE.Vector3();
const to = new THREE.Vector3();

const HULL = { freighter: 0x5a2420, ferry: 0xf0f0ea, fishing: 0x1f4f7a, sail: 0xf4f4f0 } as const;
const TOP = { freighter: 0xe8e4da, ferry: 0x1f5fa8, fishing: 0xf2f2ee, sail: 0xd9d2c0 } as const;

/** The navigation lights, in the order of `ShipParts.lights`: the file has an empty `<kind>Light<name>` for each. */
export const SHIP_LIGHTS = ['Mast', 'Port', 'Starboard', 'Stern'] as const;

/**
 * A kind of ship in fartyg.glb, in the hull's own frame (origin amidships on the waterline, bow −Z, +Y up). The
 * hull follows the collision's prism (sim/vesselHull.ts) at the size it was built: parallel sides and a wedge bow.
 */
export interface ShipParts {
  hull: THREE.BufferGeometry;
  /** Everything above the deck, with its origin on the centre line at deck height. */
  top: THREE.BufferGeometry;
  /** The size the kind was built at [m]. */
  length: number;
  beam: number;
  draft: number;
  /** The deck's height over the waterline [m]. */
  deck: number;
  lights: THREE.Vector3[];
}

/** The parts of a kind of ship in the scene of fartyg.glb, or null if one is missing. */
export function shipParts(scene: THREE.Object3D, kind: VesselKind): ShipParts | null {
  const hull = scene.getObjectByName(`${kind}Hull`);
  const top = scene.getObjectByName(`${kind}Top`);
  if (!(hull instanceof THREE.Mesh) || !(top instanceof THREE.Mesh)) return null;
  const lights: THREE.Vector3[] = [];
  for (const name of SHIP_LIGHTS) {
    const l = scene.getObjectByName(`${kind}Light${name}`);
    if (!l) return null;
    lights.push(l.position.clone().sub(hull.position));
  }
  const geo = hull.geometry as THREE.BufferGeometry;
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  return {
    hull: geo,
    top: top.geometry as THREE.BufferGeometry,
    length: box.max.z - box.min.z,
    beam: box.max.x - box.min.x,
    draft: -box.min.y,
    deck: top.position.y - hull.position.y,
    lights,
  };
}

/**
 * Where the modelled parts go for a ship of another size: the hull is scaled by beam, draught and length, and the
 * superstructure stands on the scaled deck and keeps its proportions along the length (`up` = the length's scale).
 */
export function shipFit(p: ShipParts, d: Pick<VesselDef, 'length' | 'beam' | 'draft'>): { hull: THREE.Vector3; top: THREE.Vector3; deck: number; at: (v: THREE.Vector3) => [number, number, number] } {
  const sx = d.beam / p.beam;
  const sy = d.draft / p.draft;
  const sz = d.length / p.length;
  const deck = p.deck * sy;
  return {
    hull: new THREE.Vector3(sx, sy, sz),
    top: new THREE.Vector3(sx, sz, sz),
    deck,
    at: (v) => [v.x * sx, deck + (v.y - p.deck) * sz, v.z * sz],
  };
}

function glowTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

/**
 * Turns a ship model to its heading, with trim and heel about its own axes
 * (Euler order YXZ: heading first). Model bow is −Z; heading is clockwise
 * from north (−Z) towards east (+X). Sinking (`sunk` 0–1), the ship
 * settles by the stern.
 */
export function shipAttitude(root: THREE.Object3D, heading: number, sunk: number, heel: number): void {
  root.rotation.order = 'YXZ';
  root.rotation.y = -heading;
  // Positive about the beam axis lifts the bow (−Z) and puts the stern down.
  root.rotation.x = sunk > 0 ? 0.35 * sunk : 0;
  root.rotation.z = heel;
}

export class VesselView {
  private ships: ShipModel[] = [];
  private readonly group = new THREE.Group();
  private readonly glow = glowTexture();
  private lightsOn = false;
  private defs: readonly VesselDef[] = [];
  /** The scene of fartyg.glb once it has loaded. */
  private models: THREE.Object3D | null = null;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    void loadModel('fartyg').then((m) => {
      if (!m) return;
      this.models = m;
      this.rebuild();
    });
  }

  setVessels(defs: readonly VesselDef[]): void {
    this.defs = defs;
    this.rebuild();
  }

  private rebuild(): void {
    disposeTree(this.group);
    this.ships = this.defs.map((d) => this.build(d));
    for (const s of this.ships) {
      this.group.add(s.root);
      if (s.trawl) this.group.add(s.trawl.group);
    }
  }

  setLights(on: boolean): void {
    this.lightsOn = on;
  }

  /**
   * `heave` gives the water surface elevation at a Three.js (x, z) point. Under the water the lights are not
   * seen: they are drawn without fog and at a fixed size, and shone through any depth and distance.
   */
  update(states: readonly VesselState[], heave: (x: number, z: number) => number, underwater: boolean): void {
    states.forEach((st, i) => {
      const s = this.ships[i];
      if (!s) return;
      nedToThree([st.north, st.east, 0], s.root.position);
      s.root.position.y = heave(s.root.position.x, s.root.position.z);
      s.root.visible = st.sunk < 1;
      if (st.sunk > 0) s.root.position.y -= st.sunk * st.sunk * 40;
      shipAttitude(s.root, st.heading, st.sunk, (s.root.userData.heel as number | undefined) ?? 0);
      for (const l of s.lights) l.visible = this.lightsOn && !underwater;
      if (s.trawl) this.placeTrawl(s.trawl, s.root, st);
    });
  }

  /**
   * The trawl where the world has it: the net at the mouth that catches the boat (`VesselState.mouth`, towed along
   * the ship's track), opening along the tow, and the warps from the ship's stern to the mouth's corners. Before, it
   * was drawn rigidly astern, and after a turn the net that was seen was not the one that caught.
   */
  private placeTrawl(t: TrawlModel, root: THREE.Group, st: VesselState): void {
    t.group.visible = root.visible && !st.sinking;
    const pose = trawlPose(st, t.def);
    nedToThree([pose.mouth[0], pose.mouth[1], 0], t.net.position);
    t.net.rotation.y = -pose.bearing;
    t.net.updateMatrixWorld(true);
    root.updateMatrixWorld(true);
    t.warps.forEach((warp, k) => {
      from.copy(t.stern[k]!).applyMatrix4(root.matrixWorld);
      to.set(((k === 0 ? -1 : 1) * t.def.width) / 2, -t.def.top, 0).applyMatrix4(t.net.matrixWorld);
      warp.position.copy(from).add(to).multiplyScalar(0.5);
      const len = from.distanceTo(to);
      warp.scale.set(1, len, 1);
      if (len > 1e-6) warp.quaternion.setFromUnitVectors(UP, to.sub(from).divideScalar(len));
    });
  }

  private build(d: VesselDef): ShipModel {
    const root = new THREE.Group();
    const L = d.length;
    const B = d.beam;
    const parts = this.models && shipParts(this.models, d.kind);
    let lights: THREE.Sprite[];
    if (parts) {
      // The modelled ship: the colours are vertex colours on one white material.
      const fit = shipFit(parts, d);
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, vertexColors: true });
      const hull = new THREE.Mesh(parts.hull, mat);
      hull.scale.copy(fit.hull);
      const top = new THREE.Mesh(parts.top, mat);
      top.scale.copy(fit.top);
      top.position.y = fit.deck;
      root.add(hull, top);
      const colours = [0xffffff, 0xff3020, 0x30ff60, 0xffffff];
      lights = parts.lights.map((p, n) => this.light(colours[n]!, fit.at(p)));
    } else {
      const freeboard = Math.max(1.5, L * 0.06);
      const hullMat = new THREE.MeshStandardMaterial({ color: HULL[d.kind], roughness: 0.8 });
      const topMat = new THREE.MeshStandardMaterial({ color: TOP[d.kind], roughness: 0.7 });
      // Hull: a box with a tapered bow.
      const hullGeo = new THREE.BoxGeometry(B, d.draft + freeboard, L, 1, 1, 4);
      const pos = hullGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        if (pos.getZ(i) < -L * 0.3) pos.setX(i, pos.getX(i) * Math.max(0.15, (pos.getZ(i) + L / 2) / (L * 0.2)));
      }
      hullGeo.computeVertexNormals();
      const hull = new THREE.Mesh(hullGeo, hullMat);
      hull.position.y = (freeboard - d.draft) / 2;
      root.add(hull);
      // Superstructure aft (freighter), midships (ferry) or forward (fishing boat).
      const where = d.kind === 'freighter' ? L * 0.35 : d.kind === 'ferry' ? 0 : -L * 0.15;
      const hTop = d.kind === 'ferry' ? L * 0.12 : L * 0.08;
      const lTop = d.kind === 'ferry' ? L * 0.7 : L * 0.18;
      const top = new THREE.Mesh(new THREE.BoxGeometry(B * 0.85, hTop, lTop), topMat);
      top.position.set(0, freeboard + hTop / 2, where);
      root.add(top);
      if (d.kind === 'freighter') {
        // Cargo hatches forward.
        const hatchMat = new THREE.MeshStandardMaterial({ color: 0x3d4a3a, roughness: 0.9 });
        for (let k = 0; k < 3; k++) {
          const h = new THREE.Mesh(new THREE.BoxGeometry(B * 0.7, 1.2, L * 0.14), hatchMat);
          h.position.set(0, freeboard + 0.6, -L * 0.35 + k * L * 0.17);
          root.add(h);
        }
      }
      if (d.kind === 'sail') {
        // A yacht: no superstructure to speak of, a tall mast, mainsail and jib.
        top.scale.set(0.6, 0.5, 0.6);
        const mastH = L * 1.35;
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, mastH, 6), new THREE.MeshStandardMaterial({ color: 0xc8c8c8, roughness: 0.4 }));
        mast.position.set(0, freeboard + mastH / 2, -L * 0.05);
        root.add(mast);
        const sailMat = new THREE.MeshStandardMaterial({ color: 0xf6f3ea, roughness: 0.8, side: THREE.DoubleSide });
        const tri = (a: [number, number], b: [number, number], c: [number, number]) => {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, a[1], a[0], 0, b[1], b[0], 0, c[1], c[0]]), 3));
          g.computeVertexNormals();
          return new THREE.Mesh(g, sailMat);
        };
        const base = freeboard + 1.2;
        const main = tri([-L * 0.05, base], [-L * 0.05, base + mastH * 0.92], [L * 0.4, base]);
        const jib = tri([-L * 0.08, base + mastH * 0.8], [-L * 0.48, base - 0.4], [-L * 0.1, base - 0.2]);
        // Sheeted out a little to one side.
        main.rotation.y = 0.25;
        jib.rotation.y = 0.15;
        root.add(main, jib);
      }
      const mastTop = freeboard + hTop + Math.max(3, L * 0.06);
      lights = [
        this.light(0xffffff, [0, mastTop, where - lTop / 4]),
        this.light(0xff3020, [-B / 2, freeboard + hTop * 0.6, where - lTop / 2]),
        this.light(0x30ff60, [B / 2, freeboard + hTop * 0.6, where - lTop / 2]),
        this.light(0xffffff, [0, freeboard + 1, L / 2]),
      ];
    }
    // A yacht heels in the wind.
    if (d.kind === 'sail') root.userData.heel = 0.12;
    let trawl: TrawlModel | undefined;
    if (d.trawl) {
      // The trawl: two warps from the stern down to the net, a dark funnel from its mouth to the cod end. Its place
      // is set every frame (`placeTrawl`).
      const tr = d.trawl;
      const warpMat = new THREE.MeshBasicMaterial({ color: 0x1b1b1b });
      const warp = () => new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1, 4), warpMat);
      const warps: [THREE.Mesh, THREE.Mesh] = [warp(), warp()];
      const mid = (tr.top + tr.bottom) / 2;
      // The wide end is the front of the mouth the boat is caught in (`SNAG.mouthLength` along the tow about its
      // middle), `tr.width` across; the net narrows astern of it.
      const length = SNAG.mouthLength / 2 + NET_TAIL;
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(tr.width / 2, 1.5, length, 12, 1, true),
        new THREE.MeshStandardMaterial({ color: 0x3a4a3c, transparent: true, opacity: 0.35, side: THREE.DoubleSide, wireframe: true }),
      );
      // The cylinder's top (+Y, the wide end) towards the ship (−Z), flattened to the trawl's height.
      mesh.rotation.x = -Math.PI / 2;
      mesh.scale.set(1, 1, (tr.bottom - tr.top) / tr.width);
      mesh.position.set(0, -mid, NET_TAIL - length / 2);
      const net = new THREE.Group();
      net.rotation.order = 'YXZ';
      net.add(mesh);
      const group = new THREE.Group();
      group.name = `trawl:${d.id}`;
      group.add(net, ...warps);
      trawl = { def: tr, group, net, warps, stern: [new THREE.Vector3(-B * 0.3, 0, L / 2), new THREE.Vector3(B * 0.3, 0, L / 2)] };
    }
    for (const l of lights) root.add(l);
    return { root, lights, trawl };
  }

  private light(color: number, at: [number, number, number]): THREE.Sprite {
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.glow, color, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: false, fog: false }),
    );
    s.scale.setScalar(0.02);
    s.position.set(...at);
    s.visible = false;
    return s;
  }
}
