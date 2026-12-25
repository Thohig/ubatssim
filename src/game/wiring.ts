/**
 * How a session feeds the sound and the view overlay. Plain functions of
 * the session and the view state, so they can be tested without a browser.
 */
import type { AudioInput } from '../audio/levels';
import type { EffectsInput } from '../render/effects';
import { quatToMat3 } from '../sim/math/quat';
import { getQuat } from '../sim/rigidBody';
import { IDX_SHAFT, type Simulation } from '../sim/simulation';
import type { World } from '../sim/world';
import { ORBIT, type ViewMode, type ViewState } from '../ui/views';
import type { SessionView } from '../control/boatView';
import { shown, tr } from '../i18n/lang';
import type { CutawayState } from '../render/cutaway';
import type { ViewInfo } from '../net/protocol';

/** The nearest other vessel to a submarine, for the sound. */
export function nearestShip(world: World, from: Simulation): { range: number; bladeRate: number } | undefined {
  const k = world.contacts(from)[0];
  return k ? { range: k.range, bladeRate: k.vessel.def.propellerRps * k.vessel.def.blades } : undefined;
}

export function audioInput(s: SessionView, view: ViewMode, cameraUnderwater: boolean, room?: string): AudioInput {
  const sim = s.sim;
  return {
    t: sim.telemetry(),
    maxPower: sim.cfg.propulsion.maxPower,
    lpBlower: sim.commands.lpBlower,
    // The cutaway camera stands outside the boat, as the external one; in the control room it is inside, as at the periscope (no wind).
    view: view === 'cutaway' ? 'external' : view === 'control' ? 'periscope' : view,
    cameraUnderwater,
    conditions: s.conditions,
    seaHs: sim.sea.hs,
    coastal: sim.areaId !== 'atlantic',
    ship: nearestShip(s.ctrl.world, sim),
    bio: nearestCall(s),
    room: view === 'control' ? room : undefined,
  };
}

/** The nearest whale or school making sound now, with its range. */
function nearestCall(s: SessionView): AudioInput['bio'] {
  const w = s.ctrl.world;
  let best: AudioInput['bio'];
  for (const c of w.creatures) {
    if (c.sourceLevel(s.sim.t, w.night) === null) continue;
    const range = Math.hypot(c.state.north - s.sim.y[0]!, c.state.east - s.sim.y[1]!);
    if (!best || range < best.range) best = { sound: c.def.sound, range };
  }
  return best;
}

/** What the particle effects need from the boat, every frame (cheap: no force evaluation). */
export function effectsInput(s: SessionView): EffectsInput {
  const sim = s.sim;
  const a = sim.actuators;
  return {
    t: sim.t,
    position: [sim.y[0]!, sim.y[1]!, sim.y[2]!],
    rotation: quatToMat3(getQuat(sim.y)),
    speed: sim.kinematics().u,
    rps: sim.y[IDX_SHAFT]!,
    propeller: sim.cfg.propulsion.position,
    tanks: sim.tankDefs.flatMap((d, i) => {
      if (d.kind !== 'mainBallast') return [];
      const st = sim.tanks[i]!;
      const radius = d.shape.type === 'cylinder' ? d.shape.radius : d.shape.size[2] / 2;
      return [{ position: d.position, radius, vent: st.ventOpen, blow: st.blowOpen, fill: st.water / d.volume }];
    }),
    periscopeHead: a.periscope > 0.5 ? sim.periscopeHead() : null,
    snorkelHead: a.snorkel > 0.5 ? sim.snorkelHead() : null,
    dieselRunning: sim.systems.electrics.dieselRunning,
    night: s.conditions === 'night' || s.conditions === 'dusk',
    halfLength: sim.cfg.hull.length / 2,
  };
}

export interface OverlayInput {
  mode: ViewMode;
  /** Look direction relative to the bow [rad]. */
  relative: number;
  zoom: number;
  fov: number;
}

/** The overlay's state: true bearing of the look, the buoy, magnification, periscope under water. */
export function overlayState(s: SessionView, v: OverlayInput) {
  const sim = s.sim;
  const k = sim.kinematics();
  const wp = s.waypoint;
  return {
    mode: v.mode,
    bearing: ((k.heading + v.relative) * 180) / Math.PI,
    waypointBearing: wp ? ((Math.atan2(wp[1] - sim.y[1]!, wp[0] - sim.y[0]!) * 180) / Math.PI + 360) % 360 : null,
    zoom: v.zoom,
    underwater: v.mode === 'periscope' && sim.bodyPointDepth(sim.periscopeHead()) > 0,
    fov: v.fov,
  };
}

/** What the cutaway shows from the telemetry (taken ten times a second; the shaft and the animations every frame). */
export type CutawaySample = Omit<CutawayState, 'plan' | 'propellerAngle' | 'selected' | 't'>;

export function cutawaySample(s: SessionView): CutawaySample {
  const t = s.sim.telemetry();
  const R = quatToMat3(getQuat(s.sim.y));
  // True up in the body frame: Rᵀ·(0, 0, −1), R body → NED (row-major).
  return {
    up: [-R[6]!, -R[7]!, -R[8]!],
    tanks: t.tanks.map((k) => ({ id: k.id, fill: k.fill, ventOpen: k.ventOpen, blowOpen: k.blowOpen })),
    trimRemaining: t.trimRemaining,
    compRemaining: t.compRemaining,
    air: t.airPressure / s.sim.cfg.air.bottlePressure,
    compartments: t.compartments.map((c) => ({ id: c.id, fill: (c.water / c.volume) * s.sim.cfg.damage.floodableFraction })),
    battery: t.battery,
    charging: t.batteryPower < -1000,
    dieselRunning: t.dieselRunning,
  };
}

/** The player's view as the phone tells its shared screen (player state: never the simulation's). */
export function viewInfo(v: ViewState): ViewInfo {
  const eye = v.eyeNow();
  return {
    mode: v.mode,
    bridgeYaw: v.bridgeYaw,
    bridgePitch: v.bridgePitch,
    periscopeBearing: v.periscopeBearing,
    zoom: v.zoom,
    station: v.station,
    controlYaw: v.controlYaw,
    controlPitch: v.controlPitch,
    controlX: eye[0],
    controlY: eye[1],
    controlZ: eye[2],
    // Inside the boat there is no cut: the same field says whether the hull is in glass.
    cutPlan: v.mode === 'control' ? (v.glassHull ? 'clear' : 'side') : v.cutPlan,
    cutYaw: v.cutYaw,
    cutPitch: v.cutPitch,
    cutZoom: v.cutZoom,
    cutPan: v.cutPan,
    orbitYaw: v.orbitYaw,
    orbitPitch: v.orbitPitch,
    orbitDist: v.orbitDist,
  };
}

const ANGLES = ['bridgeYaw', 'bridgePitch', 'periscopeBearing', 'controlYaw', 'controlPitch', 'cutYaw', 'cutPitch', 'orbitYaw', 'orbitPitch'] as const;

/**
 * The shared screen's copy of a player's view, `dt` s on towards what the phone last said: the mode and the
 * choices at once, the angles smoothly (the phone says them ten times a second at most), the short way round.
 */
export function followView(v: ViewState, to: ViewInfo, dt: number): void {
  const k = 1 - Math.exp(-dt / 0.08);
  v.mode = to.mode;
  v.zoom = to.zoom;
  // The control room's look is counted from the station's direction: with a new station the numbers change at once
  // (the look itself does not).
  if (v.station !== to.station) {
    v.controlYaw = to.controlYaw;
    v.controlPitch = to.controlPitch;
  }
  v.station = to.station;
  if (to.mode === 'control') v.glassHull = to.cutPlan === 'clear';
  else v.cutPlan = to.cutPlan;
  for (const a of ANGLES) {
    const d = Math.atan2(Math.sin(to[a] - v[a]), Math.cos(to[a] - v[a]));
    v[a] = Math.abs(d) < 1e-4 ? to[a] : v[a] + d * k;
  }
  // The eye in the control room: smoothly while it walks, at once when it is somewhere else (into the room).
  const eye = v.controlEye;
  const jump = !eye || Math.hypot(to.controlX - eye[0], to.controlY - eye[1]) > 1.5;
  v.controlEye = jump ? [to.controlX, to.controlY, to.controlZ] : [eye[0] + (to.controlX - eye[0]) * k, eye[1] + (to.controlY - eye[1]) * k, eye[2] + (to.controlZ - eye[2]) * k];
  v.cutZoom += (to.cutZoom - v.cutZoom) * k;
  v.cutPan += (to.cutPan - v.cutPan) * k;
  v.orbitDist += (to.orbitDist - v.orbitDist) * k;
}

/**
 * The phone has just put its external camera back behind the boat (a double tap, `ViewState.resetOrbit`): what it
 * says now is the usual place for the boat's heading [rad], and it was not there in what it said before. The
 * shared screen then lets go of that player's steering of the common camera.
 */
export function orbitHome(now: ViewInfo, before: ViewInfo | null, heading: number): boolean {
  if (!before || now.orbitPitch !== ORBIT.pitch || now.orbitDist !== ORBIT.dist) return false;
  if (now.orbitYaw === before.orbitYaw && now.orbitPitch === before.orbitPitch && now.orbitDist === before.orbitDist) return false;
  const off = now.orbitYaw - (ORBIT.yaw - heading);
  // The phone's heading is a moment older or newer than the screen's.
  return Math.abs(Math.atan2(Math.sin(off), Math.cos(off))) < 0.05;
}

const KN = 3600 / 1852;

/** A half of the shared screen: the boat's name, depth, course and speed in one line (pure, for the tests). */
export function hudLine(name: string, s: SessionView): string {
  const t = s.sim.telemetry();
  const kn = t.u * KN;
  const dec = (v: number) => shown(v.toFixed(1).replace('.', ','));
  const speed = kn < -0.05 ? `${tr`back`} ${dec(-kn)} kn` : `${dec(Math.max(0, kn))} kn`;
  const course = String(Math.round((t.heading * 180) / Math.PI) % 360).padStart(3, '0');
  return `${name} · ${Math.max(0, t.depth).toFixed(0)} m · ${course}° · ${speed}`;
}
