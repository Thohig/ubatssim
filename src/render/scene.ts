import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { SubmarineConfig } from '../sim/config/submarine';
import type { Mat3 } from '../sim/math/mat';
import type { Vec3 } from '../sim/math/vec3';
import { bodyToLocal, nedToThree, rollOf, rotationToThree, threeToNed } from './coords';
import { ambientLight, createEnvironment, glowTexture, type AreaDecor, type ConditionsId } from './environment';
import { LifeView } from './life';
import type { CreatureDef, CreatureState } from '../sim/life';
import type { AreaId } from '../sim/config/areas';
import type { WaveComponent } from '../sim/waves';
import type { VesselDef, VesselState } from '../sim/vessel';
import { VesselView } from './vessels';
import { OtherSubsView, type OtherSubState } from './otherSubs';
import { modelHull } from './hullParts';
import { buildSubmarineModel, updateSubmarineModel, type SubmarineModel } from './submarineModel';
import { createEffects, type EffectsInput } from './effects';
import { createCutaway, type CutawayState, type CutPlan } from './cutaway';
import { underDeck } from './controlRoom.data';
import { createControlRoom, type ControlRoomFrame } from './controlRoom';
import type { StationPanel } from './controlRoom.data';
import { spaceAlong, spaceAt } from './interior';

export interface RenderState {
  t: number;
  position: Vec3;
  rotation: Mat3;
  rudder: number;
  sternPlanes: number;
  /** Accumulated propeller angle [rad]. */
  propellerAngle: number;
  /** Periscope and snorkel extension 0…1. */
  periscope: number;
  snorkel?: number;
  /** Radar mast extension 0…1. */
  radar?: number;
  /** Bubbles, wake, spray and exhaust (effects.ts); none in the cutaway. */
  effects?: EffectsInput | null;
  /** Other vessels, in the order given to `setVessels`. */
  vessels: readonly VesselState[];
  /** Whales and fish schools, in the order given to `setLife`. */
  creatures?: readonly CreatureState[];
  /** The other submarines in a shared world (otherSubs.ts); none alone. */
  others?: readonly OtherSubState[];
  /** What the cutaway view shows (only in that view). */
  cutaway?: CutawayState;
  /** What the control room shows (only in that view). */
  control?: ControlRoomFrame;
  /** Where the terrain and the water are drawn round (NED); the boat when not given (the shared camera: between two). */
  focus?: Vec3;
}

/**
 * Where the camera is. Angles are relative to the bow, positive to
 * starboard and upwards.
 *   external  – orbiting camera that follows the boat (mouse/finger)
 *   bridge    – eye of the officer of the watch on the open bridge
 *   periscope – in the periscope head; `shake` [m] adds vibration
 *   cutaway   – outside the boat looking at the cut: from starboard (side)
 *               or from above (top), or at the clear boat from all round; `pan` [m] along the boat, `zoom` ≥ 1
 */
export type CameraView =
  /** With `orbit`, the camera is placed from outside (the shared screen's control desk, `ORBIT` in views.ts). */
  | { mode: 'external'; orbit?: { yaw: number; pitch: number; dist: number } }
  | { mode: 'bridge'; yaw: number; pitch: number }
  | { mode: 'periscope'; bearing: number; fov: number; shake: number }
  | { mode: 'cutaway'; plan: CutPlan; yaw: number; pitch: number; zoom: number; pan: number }
  /**
   * Inside the control room (controlRoom.data.ts), the look turned by yaw and pitch from the station's own. The
   * eye is at the station, or at `eye` (body frame [m]) while the player walks. With `glass` the sea is seen
   * through the pressure hull.
   */
  | { mode: 'control'; station: number; yaw: number; pitch: number; eye?: Vec3; glass?: boolean }
  /** Behind the start page: a camera standing still in the water while the boat glides past. */
  | { mode: 'flyby' }
  /**
   * A camera placed from outside (the shared screen's common camera, NED). With `split`, the view is one half of a
   * picture `1 + f` times as wide, `side` 0 its left part and 1 its right: at f = 1 two halves side by side make
   * the whole picture, so the screen can go from two halves to one without a jump. With `overlap` [px] the view is
   * that much wider than its half, towards the other one (the shared screen's leaning line between the halves is
   * cut out of the two): the camera is centred in the half itself at f = 0, and the two meet as before at f = 1.
   */
  | { mode: 'free'; eye: Vec3; target: Vec3; split?: { side: 0 | 1; f: number; overlap?: number } };

const CUTAWAY_FOV = 40;

const EXTERNAL_FOV = 55;
/**
 * The fly-by behind the start page [m]: the camera waits `FLYBY_AHEAD` ahead
 * of the boat and `FLYBY_SIDE` off its port side, `FLYBY_BELOW` deeper, and
 * moves ahead again once the boat is `FLYBY_PAST` beyond it.
 */
const FLYBY_AHEAD = 75;
const FLYBY_SIDE = 30;
const FLYBY_BELOW = 5;
const FLYBY_PAST = 70;
const BRIDGE_FOV = 70;
/** On the bridge the watch leans against this part of the boat's roll (up to ~20° in a rough beam sea): the horizon tilts less. */
const BRIDGE_UPRIGHT = 0.6;
const CONTROL_FOV = 68;
/**
 * The control room's vertical field of view [deg] for a view's aspect: 68°, wider on a
 * phone held upright, so that at least ~60° shows across (at most 100° up and down).
 */
export function controlFov(aspect: number): number {
  const across = (75 * Math.PI) / 180;
  const v = (2 * Math.atan(Math.tan(across / 2) / Math.max(0.1, aspect)) * 180) / Math.PI;
  return Math.min(100, Math.max(CONTROL_FOV, v));
}

export interface SceneView {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  model: SubmarineModel;
  render(state: RenderState): void;
  /** Place the camera at its default offset on the next render. */
  resetCamera(): void;
  /** Slow automatic orbit, used behind the menu. */
  setAutoRotate(on: boolean): void;
  setParticles(on: boolean): void;
  setLightRays(on: boolean): void;
  /** Show a yellow buoy at [north, east], or hide it with null. */
  setWaypoint(wp: [number, number] | null): void;
  setView(view: CameraView): void;
  /** Terrain, lighthouses, buoys and stations, and light/visibility of the sea area. */
  setArea(area: AreaId, decor: AreaDecor, conditions: ConditionsId, waves: readonly WaveComponent[]): void;
  /** The other vessels to draw (their states come with each render). */
  setVessels(defs: readonly VesselDef[]): void;
  /** Whales and schools (states with each render); gulls follow the fishing boats and circle these coastal points [north, east]. */
  setLife(creatures: readonly CreatureDef[], coast: readonly [number, number][]): void;
  /** Depth of the camera [m], negative above the water (after the last render). */
  cameraDepth(): number;
  /** Cutaway view: the space (interior.ts) under a screen point, on the cut or in the clear boat, or null. */
  pickSpace(clientX: number, clientY: number): string | null;
  /** Control room: the screen under a screen point (what a tap on it opens), or null. */
  pickControl(clientX: number, clientY: number): StationPanel | null;
  /** Control room: the place on the deck under a screen point (body x and y [m]), or null. */
  pickControlDeck(clientX: number, clientY: number): [number, number, number] | null;
  /** The container changed size (the window, or the shared screen's halves). */
  resize(): void;
  /** Where the camera is and what it looks at (NED, after the last render). */
  cameraPose(): { eye: Vec3; target: Vec3 };
  /** Where the external view's camera would be for the boat's last position (NED). */
  externalPose(): { eye: Vec3; target: Vec3 };
  /** Where a world point (NED) is drawn, in CSS pixels from the canvas's top left; null behind the camera. */
  project(p: Vec3): { x: number; y: number } | null;
  /**
   * The part of the view not covered by panels, in pixels from the canvas's
   * edges: the cutaway frames the boat there. Null = the whole view.
   */
  setSafeArea(insets: { left: number; top: number; right: number; bottom: number } | null): void;
}

export function createScene(container: HTMLElement, cfg: SubmarineConfig): SceneView {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.localClippingEnabled = true; // for the future cutaway view
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // Far plane beyond the day visibility (~15 km): a ship hull-down on the horizon still shows.
  // Depth precision depends on the near plane, not on this.
  const camera = new THREE.PerspectiveCamera(55, container.clientWidth / container.clientHeight, 0.5, 20000);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.minDistance = 15;
  controls.maxDistance = 600;

  const hemi = new THREE.HemisphereLight(0xbfe3ff, 0x1a2a33, 1.4);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(200, 400, 100);
  scene.add(sun);

  const model = buildSubmarineModel(cfg);
  modelHull(model);
  scene.add(model.root);
  const cutaway = createCutaway(model, cfg);
  let cutawayOn = false;
  // The control room is a scene of its own in the model's local frame: rendered instead of the world.
  const controlRoom = createControlRoom(cfg);
  let boatDepth = 0;
  let insets = { left: 0, top: 0, right: 0, bottom: 0 };
  const env = createEnvironment(scene, hemi, sun);
  const vesselView = new VesselView(scene);
  const otherSubs = new OtherSubsView(scene, cfg);
  const lifeView = new LifeView(scene, glowTexture());
  let vesselDefs: readonly VesselDef[] = [];
  let lampsLit = false;
  let darkness = false;

  // Waypoint buoy: yellow spar buoy with a top mark, visible above and below water.
  const buoy = new THREE.Group();
  const buoyMat = new THREE.MeshStandardMaterial({ color: 0xffcc22, emissive: 0x332200, roughness: 0.6 });
  const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 9, 16), buoyMat);
  spar.position.y = 1.5;
  const mark = new THREE.Mesh(new THREE.ConeGeometry(1.2, 2, 16), buoyMat);
  mark.position.y = 7;
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 40, 4), new THREE.MeshBasicMaterial({ color: 0x333333 }));
  chain.position.y = -23;
  buoy.add(spar, mark, chain);
  buoy.visible = false;
  scene.add(buoy);

  const subPos = new THREE.Vector3();
  const lastTarget = new THREE.Vector3();
  let initialised = false;
  let view: CameraView = { mode: 'external' };
  /** Orbit camera offset from the boat, kept while another view is active. */
  const orbitOffset = new THREE.Vector3(-55, 18, 45);
  let wasExternal = true;
  const eye = new THREE.Vector3();
  const look = new THREE.Quaternion();
  const qYaw = new THREE.Quaternion();
  const qPitch = new THREE.Quaternion();
  const qRoll = new THREE.Quaternion();
  const AX_Y = new THREE.Vector3(0, 1, 0);
  const AX_X = new THREE.Vector3(1, 0, 0);
  const AX_Z = new THREE.Vector3(0, 0, 1);
  const flybyPos = new THREE.Vector3();
  let flybyPlaced = false;
  const fwd = new THREE.Vector3();
  const port = new THREE.Vector3();

  const setFov = (fov: number) => {
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  };

  /** Places the camera at a body-frame point, looking along the bow turned by yaw and pitch. */
  /** `upright`: the part of the boat's roll the one looking leans against, 0 (a mast) … 1. */
  const placeOnBoard = (bodyPoint: [number, number, number], yaw: number, pitch: number, upright = 0) => {
    model.root.updateMatrixWorld();
    model.root.localToWorld(bodyToLocal(bodyPoint, eye));
    camera.position.copy(eye);
    // Local forward is −Z; turning to starboard (+X) is a negative rotation about +Y.
    qYaw.setFromAxisAngle(AX_Y, -yaw);
    qPitch.setFromAxisAngle(AX_X, pitch);
    look.copy(model.root.quaternion);
    if (upright > 0) look.multiply(qRoll.setFromAxisAngle(AX_Z, upright * rollOf(model.root.quaternion)));
    camera.quaternion.copy(look.multiply(qYaw).multiply(qPitch));
  };

  /**
   * Cutaway camera: outside the boat, at a distance that fits its length
   * (divided by the zoom), looking at the cut. Side: from starboard, turned
   * by yaw (towards the bow) and pitch (from above). Top: from above, bow
   * to the right.
   */
  const camUp = new THREE.Vector3();
  const target = new THREE.Vector3();
  const placeCutawayCamera = (v: Extract<CameraView, { mode: 'cutaway' }>) => {
    model.root.updateMatrixWorld();
    // Frame the boat in the free part of the view and shift the picture so
    // its centre is there (setViewOffset keeps the picking consistent).
    const W = renderer.domElement.clientWidth || 1;
    const H = renderer.domElement.clientHeight || 1;
    const safeW = Math.max(80, W - insets.left - insets.right);
    const safeH = Math.max(60, H - insets.top - insets.bottom);
    camera.setViewOffset(W, H, -((insets.left - insets.right) / 2), -((insets.top - insets.bottom) / 2), W, H);
    const t = Math.tan((CUTAWAY_FOV * Math.PI) / 360);
    const L = cfg.hull.length + 4;
    const tall = v.plan !== 'top' ? 15 : 9; // keel to the top of the sail, or the beam
    const fit = Math.max((L * H) / (2 * t * safeW), (tall * H) / (2 * t * safeH));
    const dist = fit / v.zoom;
    const tBody: Vec3 = [v.pan, 0, v.plan !== 'top' ? -1.2 : 0];
    let d: Vec3;
    let upBody: Vec3;
    if (v.plan !== 'top') {
      d = [Math.sin(v.yaw) * Math.cos(v.pitch), Math.cos(v.yaw) * Math.cos(v.pitch), -Math.sin(v.pitch)];
      upBody = [0, 0, -1];
    } else {
      d = [Math.sin(v.pitch) * 0.6, Math.sin(v.yaw) * 0.6, -1];
      const k = Math.hypot(d[0], d[1], d[2]);
      d = [d[0] / k, d[1] / k, d[2] / k];
      upBody = [0, -1, 0]; // port at the top of the screen, bow to the right
    }
    model.root.localToWorld(bodyToLocal(tBody, target));
    model.root.localToWorld(bodyToLocal([tBody[0] + d[0] * dist, tBody[1] + d[1] * dist, tBody[2] + d[2] * dist], eye));
    camera.position.copy(eye);
    bodyToLocal(upBody, camUp).applyQuaternion(model.root.quaternion);
    camera.up.copy(camUp);
    camera.lookAt(target);
    camera.up.set(0, 1, 0);
  };

  const resize = () => {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', resize);
  /** The free camera's wider picture is on (its aspect and view offset are put back when another view comes). */
  let freeOffset = false;
  const endFree = () => {
    if (!freeOffset) return;
    freeOffset = false;
    camera.clearViewOffset();
    camera.aspect = (container.clientWidth || 1) / (container.clientHeight || 1);
    camera.updateProjectionMatrix();
  };
  const freeEye = new THREE.Vector3();
  const freeTarget = new THREE.Vector3();
  const placeFree = (v: Extract<CameraView, { mode: 'free' }>) => {
    const W = container.clientWidth || 1;
    const H = container.clientHeight || 1;
    const f = Math.max(0, Math.min(1, v.split?.f ?? 0));
    const over = Math.max(0, Math.min(W / 2, v.split?.overlap ?? 0));
    // The half itself, without what it reaches over the other one.
    const half = W - over;
    const right = v.split?.side === 1;
    const full = W + (2 * half - W) * f;
    // Alone (f = 0) centred in the half; together (f = 1) the left view from the picture's left edge and the right one to its right edge.
    const x = (right ? -over / 2 : over / 2) * (1 - f) + (right ? half - over : 0) * f;
    camera.aspect = full / H;
    camera.setViewOffset(full, H, x, 0, W, H);
    freeOffset = true;
    camera.position.copy(nedToThree(v.eye, freeEye));
    camera.up.set(0, 1, 0);
    camera.lookAt(nedToThree(v.target, freeTarget));
  };

  const effects = createEffects(scene);
  let lastEffectsT: number | null = null;
  /**
   * Inside the boat: the camera at the eye, shaken by a grounding, and the rooms instead of the world. With the
   * hull in glass the world is drawn first, from the same eye and without the boat, and the rooms over it.
   */
  const R0 = new THREE.Quaternion();
  const controlFrame: ControlRoomFrame = { lighting: 'white', alarm: false, shake: 0, water: [], diesels: false, doors: [], screens: null };
  const roomEye = new THREE.Vector3();
  const roomLook = new THREE.Quaternion();
  const renderControlRoom = (v: Extract<CameraView, { mode: 'control' }>, state: RenderState) => {
    const f = state.control ?? controlFrame;
    const st = controlRoom.stations[v.station] ?? controlRoom.stations[0]!;
    const k = f.shake;
    setFov(controlFov(camera.aspect));
    bodyToLocal(v.eye ?? st.eye, eye);
    if (k > 0) eye.add(new THREE.Vector3(0.03 * k * Math.sin(state.t * 47), 0.03 * k * Math.sin(state.t * 59 + 2), 0.02 * k * Math.sin(state.t * 41 + 1)));
    camera.position.copy(eye);
    qYaw.setFromAxisAngle(AX_Y, -(st.yaw + v.yaw + 0.02 * k * Math.sin(state.t * 37)));
    qPitch.setFromAxisAngle(AX_X, st.pitch + v.pitch + 0.015 * k * Math.sin(state.t * 43 + 1));
    camera.quaternion.copy(R0).multiply(qYaw).multiply(qPitch);
    const Rm = state.rotation;
    controlRoom.update(f, [-Rm[6]!, -Rm[7]!, -Rm[8]!], state.t, state.propellerAngle);
    controlRoom.setGlass(!!v.glass);
    controlRoom.setHatch(underDeck(cfg, v.eye ?? st.eye));
    if (!v.glass) {
      renderer.render(controlRoom.scene, camera);
      // Effects run on simulation time: none pile up while only the rooms are shown.
      lastEffectsT = state.t;
      return;
    }
    // The rooms are in the boat's own frame, the world in its own: the camera goes from the one to the other and back.
    roomEye.copy(camera.position);
    roomLook.copy(camera.quaternion);
    model.root.updateMatrixWorld();
    model.root.localToWorld(camera.position);
    camera.quaternion.premultiply(model.root.quaternion);
    model.root.visible = false;
    renderWorld(state);
    model.root.visible = true;
    camera.position.copy(roomEye);
    camera.quaternion.copy(roomLook);
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(controlRoom.scene, camera);
    renderer.autoClear = true;
  };

  /** The world from where the camera is: the sea, the effects, the ships and the life, and the picture. */
  const renderWorld = (state: RenderState) => {
    env.update(state.focus ?? state.position, camera, state.t);
    // Effects run on simulation time: they stand still while the game is paused.
    effects.update(state.effects ?? null, lastEffectsT === null ? 0 : state.t - lastEffectsT, (x, z) => env.surfaceAt(x, z));
    lastEffectsT = state.t;
    vesselView.update(state.vessels, (x, z) => env.surfaceAt(x, z), camera.position.y < env.surfaceAt(camera.position.x, camera.position.z));
    // The periscope head or the bridge above the water startles the gulls.
    const showing = state.periscope > 0.9 && state.position[2] < 20 ? ([state.position[0], state.position[1]] as [number, number]) : null;
    lifeView.update(
      { t: state.t, creatures: state.creatures ?? [], vessels: state.vessels, showing, lamps: lampsLit, night: darkness, camera: camera.position },
      (x, z) => env.surfaceAt(x, z),
    );
    renderer.render(scene, camera);
  };

  return {
    scene,
    camera,
    renderer,
    controls,
    model,
    resetCamera() {
      initialised = false;
    },
    setAutoRotate(on) {
      controls.autoRotate = on;
      controls.autoRotateSpeed = 0.6;
    },
    setParticles(on) {
      env.setParticles(on);
    },
    setLightRays(on) {
      env.setLightRays(on);
    },
    setWaypoint(wp) {
      buoy.visible = wp !== null;
      if (wp) nedToThree([wp[0], wp[1], 0], buoy.position);
    },
    setView(v) {
      view = v;
    },
    setArea(area, decor, conditions, waves) {
      env.setArea(area, decor, conditions, waves);
      vesselView.setLights(conditions !== 'day');
      lampsLit = conditions !== 'day';
      darkness = conditions === 'night';
      effects.setLight(ambientLight(conditions));
    },
    setVessels(defs) {
      vesselDefs = defs;
      vesselView.setVessels(defs);
    },
    setLife(creatures, coast) {
      lifeView.set(creatures, vesselDefs, coast);
    },
    cameraDepth() {
      // Inside the boat: below the water as the boat is (no wind, the sea heard through the hull).
      if (view.mode === 'control') return Math.max(1, boatDepth);
      return env.surfaceAt(camera.position.x, camera.position.z) - camera.position.y;
    },
    setSafeArea(i) {
      insets = i ?? { left: 0, top: 0, right: 0, bottom: 0 };
    },
    resize,
    cameraPose() {
      const fwdV = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      return { eye: threeToNed(camera.position), target: threeToNed(camera.position.clone().addScaledVector(fwdV, 100)) };
    },
    externalPose() {
      const offset = initialised ? orbitOffset : new THREE.Vector3(-55, 18, 45);
      return { eye: threeToNed(subPos.clone().add(offset)), target: threeToNed(subPos) };
    },
    project(p) {
      const v = nedToThree(p, new THREE.Vector3()).project(camera);
      if (v.z > 1 || v.z < -1) return null;
      const w = renderer.domElement.clientWidth;
      const h = renderer.domElement.clientHeight;
      return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h };
    },
    pickControl(clientX, clientY) {
      if (view.mode !== 'control') return null;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      return controlRoom.pick(ray);
    },
    pickControlDeck(clientX, clientY) {
      if (view.mode !== 'control') return null;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      return controlRoom.deckAt(ray);
    },
    pickSpace(clientX, clientY) {
      if (!cutawayOn) return null;
      const r = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, camera);
      // Model-local → body (see coords.ts).
      const body = (v: THREE.Vector3): Vec3 => [-v.z, v.x, -v.y];
      const plane = cutaway.cutPlane();
      if (!plane) {
        const local = ray.ray.clone().applyMatrix4(model.root.matrixWorld.clone().invert());
        return spaceAlong(cfg, body(local.origin), body(local.direction));
      }
      const hit = ray.ray.intersectPlane(plane, new THREE.Vector3());
      return hit ? spaceAt(cfg, body(model.root.worldToLocal(hit))) : null;
    },
    render(state) {
      nedToThree(state.position, subPos);
      model.root.position.copy(subPos);
      rotationToThree(state.rotation, model.root.quaternion);
      updateSubmarineModel(model, state.rudder, state.sternPlanes, state.propellerAngle, state.periscope, cfg.periscope.extension, state.snorkel ?? 0, cfg.snorkel.extension, state.radar ?? 0, cfg.radar.extension);
      otherSubs.update(state.others ?? []);
      boatDepth = state.position[2];
      if (view.mode === 'control') {
        if (cutawayOn) {
          cutawayOn = false;
          cutaway.setActive(false);
          camera.clearViewOffset();
        }
        controls.enabled = false;
        wasExternal = false;
        flybyPlaced = false;
        endFree();
        renderControlRoom(view, state);
        return;
      }
      if (view.mode !== 'free') endFree();
      const wantCutaway = view.mode === 'cutaway';
      if (wantCutaway !== cutawayOn) {
        cutawayOn = wantCutaway;
        cutaway.setActive(wantCutaway);
        if (!wantCutaway) camera.clearViewOffset();
      }

      if (view.mode === 'external' && view.orbit) {
        // Steered from the control desk: no orbit controls here, the camera where the phone puts it.
        const o = view.orbit;
        controls.enabled = false;
        setFov(EXTERNAL_FOV);
        initialised = true;
        orbitOffset.set(o.dist * Math.cos(o.pitch) * Math.sin(o.yaw), o.dist * Math.sin(o.pitch), o.dist * Math.cos(o.pitch) * Math.cos(o.yaw));
        camera.position.copy(subPos).add(orbitOffset);
        controls.target.copy(subPos);
        camera.lookAt(subPos);
        lastTarget.copy(subPos);
        // Back to the orbit controls: from here, as after another view.
        wasExternal = false;
      } else if (view.mode === 'external') {
        controls.enabled = true;
        setFov(EXTERNAL_FOV);
        // OrbitControls target follows the submarine; the camera keeps its offset.
        if (!initialised) {
          orbitOffset.set(-55, 18, 45);
          wasExternal = false;
          initialised = true;
        }
        if (!wasExternal) {
          camera.position.copy(subPos).add(orbitOffset);
          controls.target.copy(subPos);
          lastTarget.copy(subPos);
        } else {
          const delta = subPos.clone().sub(lastTarget);
          camera.position.add(delta);
          controls.target.add(delta);
          lastTarget.copy(subPos);
        }
        controls.update();
        orbitOffset.copy(camera.position).sub(subPos);
        wasExternal = true;
      } else {
        controls.enabled = false;
        wasExternal = false;
        if (view.mode !== 'flyby') flybyPlaced = false;
        if (view.mode === 'flyby') {
          setFov(EXTERNAL_FOV);
          // Body forward is model −z and starboard model +x (see coords.ts); level both.
          fwd.set(0, 0, -1).applyQuaternion(model.root.quaternion).setY(0).normalize();
          port.set(-1, 0, 0).applyQuaternion(model.root.quaternion).setY(0).normalize();
          const along = eye.copy(flybyPos).sub(subPos).dot(fwd);
          if (!flybyPlaced || along < -FLYBY_PAST || along > FLYBY_AHEAD + 20) {
            flybyPos.copy(subPos).addScaledVector(fwd, FLYBY_AHEAD).addScaledVector(port, FLYBY_SIDE);
            flybyPos.y -= FLYBY_BELOW;
            flybyPlaced = true;
          }
          camera.position.copy(flybyPos);
          camera.lookAt(subPos);
        } else if (view.mode === 'free') {
          setFov(EXTERNAL_FOV);
          placeFree(view);
        } else if (view.mode === 'cutaway') {
          setFov(CUTAWAY_FOV);
          placeCutawayCamera(view);
          if (state.cutaway) cutaway.update(state.cutaway);
        } else if (view.mode === 'bridge') {
          setFov(BRIDGE_FOV);
          placeOnBoard(cfg.bridge.eye, view.yaw, view.pitch, BRIDGE_UPRIGHT);
        } else {
          setFov(view.fov);
          const p = cfg.periscope;
          const head: [number, number, number] = [p.base[0], p.base[1], p.base[2] - p.extension * state.periscope];
          // Vibration of a mast towed fast through the water.
          const k = view.shake;
          placeOnBoard(head, view.bearing + 0.002 * k * Math.sin(state.t * 41), 0.003 * k * Math.sin(state.t * 53 + 1));
          model.periscopeHead.visible = false;
        }
      }
      renderWorld(state);
    },
  };
}
