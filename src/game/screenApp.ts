/**
 * The shared screen (`?delad`; docs/multiplayer.md, "Delad skärm"): two players at one big screen, each steering
 * their own boat from a phone. The screen shows both boats side by side, each half with its own scene, a line with
 * the name, depth, course and speed, the plan line and the newest log lines, and the view the player chose on the
 * phone. When both have the external view and are close enough to be seen from one camera, the halves glide into
 * one picture (`shareCamera`), whose camera the players steer together from the phones. While split, an arrow in
 * each half points to the other boat, and with both in the external view the line between the halves leans across
 * the direction to it (the two views overlap in the middle, and each is cut along the line). The sea's sound of
 * each boat comes from its side. The screen sends no orders: it
 * shows what the server sends the players themselves, and nothing more.
 */
import { AudioDirector } from '../audio/director';
import { AREA_INFO } from '../control/areas';
import { courseBuoys } from '../control/courses';
import { shown, tr } from '../i18n/lang';
import type { RemoteSession } from '../net/mirror';
import type { Slot, ViewInfo } from '../net/protocol';
import { underwaterSight } from '../render/environment';
import { createScene, type CameraView, type SceneView } from '../render/scene';
import { SUBMARINE } from '../sim/config/submarine';
import type { Vec3 } from '../sim/math/vec3';
import { quatToMat3 } from '../sim/math/quat';
import { getQuat } from '../sim/rigidBody';
import { h } from '../ui/dom';
import { qrSvg } from '../ui/qr';
import { loadSettings } from '../ui/settings';
import { createViewOverlay } from '../ui/viewOverlay';
import { ViewState } from '../ui/views';
import { ControlRoomFeed } from './controlRoomFeed';
import { serverUrl } from './remoteGame';
import { RemoteScreen } from './remoteScreen';
import { phoneUrl, startUrl } from './screenLinks';
import { ease, edgePoint, glideCamera, MAX_TILT, orbitPose, screenDirection, shareCamera, trackSteer, type Orbit, type Pose, type ShareState, type SteerTrack } from './shareCamera';
import { audioInput, cutawaySample, effectsInput, followView, hudLine, orbitHome, overlayState, type CutawaySample } from './wiring';

const SERVER = serverUrl(location.search, import.meta.env.VITE_UBATSSIM_SERVER as string | undefined);
/** The external view's field of view [deg] (scene.ts). */
const FOV = 55;
/** How long a log line stays in a half [s, world time]. */
const LOG_LIFE = 8;
/** Each half's sound, left and right. */
const PAN = 0.7;
/** The arrow to the other boat stands this far inside its half's edge [px]. */
const POINTER_PAD = 84;

interface Half {
  readonly slot: Slot;
  readonly root: HTMLElement;
  readonly sceneEl: HTMLElement;
  readonly overlayEl: HTMLCanvasElement;
  readonly wait: HTMLElement;
  readonly hud: HTMLElement;
  readonly hudName: HTMLElement;
  readonly hudPlan: HTMLElement;
  readonly hudLog: HTMLElement;
  readonly label: HTMLElement;
  /** The arrow to the other boat while the screen is split, with the distance. */
  readonly pointer: HTMLElement;
  readonly pointerArrow: HTMLElement;
  readonly pointerText: HTMLElement;
  pointerShown: string;
  /** The player's steering of the common camera since the halves went together, and what the phone last said. */
  track: SteerTrack | null;
  lastView: ViewInfo | null;
  clip: string;
  readonly view: SceneView;
  readonly draw: ReturnType<typeof createViewOverlay>;
  readonly feed: ControlRoomFeed;
  readonly audio: AudioDirector;
  views: ViewState;
  session: RemoteSession | null;
  shownConditions: string;
  shownVessels: number;
  cut: CutawaySample | null;
  tick: number;
}

/** A distance for the arrow: tens of metres, then kilometres with a decimal. */
const distanceText = (m: number): string => (m < 995 ? `${Math.round(m / 10) * 10} m` : `${shown((m / 1000).toFixed(1).replace('.', ','))} km`);
const orbitOf = (v: ViewState): Orbit => ({ yaw: v.orbitYaw, pitch: v.orbitPitch, dist: v.orbitDist });
const position = (s: RemoteSession): Vec3 => [s.sim.y[0]!, s.sim.y[1]!, s.sim.y[2]!];

export function startScreen(): void {
  document.body.classList.add('shared-screen');
  for (const id of ['hud', 'menu', 'view-overlay', 'app']) document.getElementById(id)?.setAttribute('hidden', '');
  const settings = loadSettings();

  const status = h('span', { class: 'sc-status' }, tr`Ansluter …`);
  const full = h('button', { type: 'button', class: 'sc-btn' }, tr`Helskärm`);
  full.addEventListener('click', () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.();
  });
  const back = h('a', { class: 'sc-btn', href: startUrl(location) }, tr`← Startsidan`);
  const top = h('div', { class: 'sc-top' }, back, full, status);
  const root = h('div', { id: 'screen' });
  document.body.append(root);

  const makeHalf = (slot: Slot): Half => {
    const sceneEl = h('div', { class: 'sc-scene' });
    const overlayEl = h('canvas', { class: 'sc-overlay' });
    overlayEl.hidden = true;
    const wait = h('div', { class: 'sc-wait' });
    const half = h('div', { class: 'sc-half', 'data-slot': slot }, sceneEl, overlayEl, wait);
    const hudName = h('div', { class: 'sc-name' });
    const hudPlan = h('div', { class: 'sc-plan' });
    const hudLog = h('div', { class: 'sc-log' });
    const hud = h('div', { class: 'sc-hud', 'data-slot': slot }, hudName, hudPlan, hudLog);
    const label = h('div', { class: 'sc-label', 'data-slot': slot });
    label.hidden = true;
    const pointerArrow = h('div', { class: 'sc-arrow' });
    const pointerText = h('div', { class: 'sc-dist' });
    const pointer = h('div', { class: 'sc-pointer', 'data-slot': slot }, pointerArrow, pointerText);
    pointer.hidden = true;
    root.append(half);
    root.append(hud, label, pointer);
    const view = createScene(sceneEl, SUBMARINE);
    view.setParticles(settings.particles);
    view.setLightRays(settings.lightRays);
    const draw = createViewOverlay(overlayEl, () => ({ w: sceneEl.clientWidth || 1, h: sceneEl.clientHeight || 1 }));
    const audio = new AudioDirector();
    // The sea of each boat; the voice and the log's sounds play in the phones.
    audio.apply({ volume: settings.volume, effects: settings.soundEffects, ambience: settings.soundAmbience, voice: false, music: false, musicVolume: 0 });
    audio.engine.setPan(slot === 0 ? -PAN : PAN);
    return { slot, root: half, sceneEl, overlayEl, wait, hud, hudName, hudPlan, hudLog, label, pointer, pointerArrow, pointerText, pointerShown: '', track: null, lastView: null, clip: '', view, draw, feed: new ControlRoomFeed(), audio, views: new ViewState(), session: null, shownConditions: '', shownVessels: 0, cut: null, tick: 0 };
  };
  const halves: [Half, Half] = [makeHalf(0), makeHalf(1)];
  const divider = h('div', { class: 'sc-divider' });
  root.append(divider, top);
  /** The lean the line between the halves is drawn with now [rad] (NaN: straight, the halves not cut). */
  let shownTilt = NaN;
  // The screen's size, kept as it changes (never read in the drawing).
  let W = root.clientWidth || 1;
  let H = root.clientHeight || 1;
  /** How far each half reaches over the middle while the line between them may lean [px]. */
  let over = 0;
  const measure = () => {
    W = root.clientWidth || 1;
    H = root.clientHeight || 1;
    over = Math.ceil((Math.tan(MAX_TILT) * H) / 2) + 2;
    // The line and the cuts are drawn again for the new size.
    shownTilt = Infinity;
    root.style.setProperty('--sc-over', `${over}px`);
    for (const x of halves) x.view.resize();
  };
  measure();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(root);
  else window.addEventListener('resize', measure);
  for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, () => halves.forEach((x) => x.audio.unlock()), { capture: true });

  let failed: string | null = null;

  /** What a half without a boat shows: the code for the phones, or who is in the place. */
  const showWait = (half: Half) => {
    const place = screen.places[half.slot];
    half.wait.hidden = half.session !== null;
    half.hud.hidden = half.session === null;
    if (half.session) return;
    // Each free half shows its own code: the phone that scans it gets that half.
    const code = screen.codes[half.slot];
    const player = tr`Spelare ${half.slot + 1}`;
    if (failed !== null) {
      const again = h('button', { type: 'button', class: 'sc-btn' }, tr`Försök igen`);
      again.addEventListener('click', () => location.reload());
      half.wait.replaceChildren(h('h2', null, tr`Ingen förbindelse`), h('p', null, shown(failed)), again);
    } else if (place.name) half.wait.replaceChildren(h('h2', null, place.name), h('p', null, tr`Ubåten är inte till sjöss just nu. Den visas här när spelaren går till sjöss igen.`));
    else if (code) {
      const url = phoneUrl(code, location);
      const qr = h('div', { class: 'sc-qr', 'aria-label': `${tr`QR-kod till`} ${url}` });
      qr.append(qrSvg(url));
      half.wait.replaceChildren(
        h('h2', null, `${player}${tr`: skanna med telefonen`}`),
        qr,
        h('p', { class: 'sc-code' }, code),
        h('p', { class: 'sc-url' }, url),
        h('p', null, tr`Gå till sjöss på telefonen: den blir ditt kontrollbord, och bilden visas här.`),
      );
    } else if (!screen.answered) half.wait.replaceChildren(h('h2', null, `${player}`), h('p', null, tr`Ansluter …`));
    else half.wait.replaceChildren(h('h2', null, `${player}`), h('p', null, tr`Väntar.`));
  };

  /** Shows a place's boat in its half (null: none). */
  const attach = (half: Half, s: RemoteSession | null) => {
    half.session = s;
    half.views = new ViewState();
    // The external camera too comes from the phone.
    half.views.orbitShared = true;
    half.cut = null;
    half.track = null;
    half.lastView = null;
    showWait(half);
    if (!s) {
      half.audio.setRunning(false);
      half.view.setView({ mode: 'external' });
      return;
    }
    const { sim, ctrl } = s;
    half.view.resetCamera();
    half.view.setWaypoint(s.waypoint);
    half.view.setVessels(ctrl.world.vessels.map((v) => v.def));
    half.shownVessels = ctrl.world.vessels.length;
    half.view.setLife(
      ctrl.world.creatures.map((c) => c.def),
      AREA_INFO[sim.areaId].lighthouses.map((l) => l.position),
    );
    const info = AREA_INFO[sim.areaId];
    half.view.setArea(sim.areaId, { lighthouses: info.lighthouses, buoys: [...(info.buoys ?? []), ...courseBuoys(sim.areaId)] }, s.conditions, sim.waves);
    half.shownConditions = s.conditions;
    half.feed.reset();
    ctrl.onLog((e) => half.feed.onLog(e.text, sim.t, e.energy));
    half.audio.reset(sim.y[2]!, sim.actuators.periscope);
    half.audio.setRunning(true);
  };

  const screen: RemoteScreen = new RemoteScreen(SERVER, {
    code(codes) {
      status.textContent = codes.some((c) => c) ? '' : tr`Två ubåtar`;
      halves.forEach(showWait);
    },
    place(slot) {
      const s = screen.places[slot].session;
      if (s !== halves[slot].session) attach(halves[slot], s);
      halves.forEach(showWait);
    },
    view() {},
    failed(text) {
      failed = text;
      status.textContent = tr`Ingen förbindelse`;
      halves.forEach((x) => attach(x, null));
    },
    reconnecting(on) {
      status.textContent = on ? tr`Förbindelsen bröts. Ansluter igen …` : tr`Förbindelsen är tillbaka. Skanna den nya koden.`;
    },
  });
  halves.forEach(showWait);

  let share: ShareState | null = null;
  let merged = false;
  /** Both in the external view and not yet one picture: the halves overlap in the middle, each cut along the leaning line. */
  let slant = false;
  /**
   * One player alone (the other place has no one, or the other player has gone): that boat fills the whole screen,
   * and the free place's code waits small in its corner. The screen is split again when a second boat comes.
   */
  let solo: Half | null = null;
  const setSolo = (half: Half | null) => {
    if (half === solo) return;
    solo = half;
    root.classList.toggle('solo', half !== null);
    for (const x of halves) {
      x.root.classList.toggle('full', x === half);
      x.root.classList.toggle('corner', half !== null && x !== half);
      // Alone, its sea is heard from the middle.
      x.audio.engine.setPan(half ? 0 : x.slot === 0 ? -PAN : PAN);
    }
    halves[0].view.resize();
    halves[1].view.resize();
  };

  /**
   * Into one picture, two overlapping halves under a leaning line, or two plain halves: the first half's scene
   * takes the whole screen or gives half back.
   */
  const setLayout = (one: boolean, leaning: boolean) => {
    if (one === merged && leaning === slant) return;
    merged = one;
    slant = leaning;
    root.classList.toggle('merged', one);
    root.classList.toggle('slant', leaning);
    halves[0].view.resize();
    halves[1].view.resize();
  };

  /** The line between the halves at `tilt` [rad], and each half cut along it. */
  const setTilt = (tilt: number) => {
    const t = slant ? Math.round(tilt * 2000) / 2000 : NaN;
    if (Object.is(t, shownTilt)) return;
    shownTilt = t;
    if (Number.isNaN(t)) {
      divider.style.transform = '';
      for (const x of halves) x.root.style.clipPath = '';
      return;
    }
    // Through the middle of the screen; a positive lean has its top to the left.
    const dx = (Math.tan(t) * H) / 2;
    const wide = W / 2 + over;
    divider.style.transform = `rotate(${(-t).toFixed(4)}rad)`;
    halves[0].root.style.clipPath = `polygon(0 0, ${(W / 2 - dx).toFixed(1)}px 0, ${(W / 2 + dx).toFixed(1)}px 100%, 0 100%)`;
    halves[1].root.style.clipPath = `polygon(${(over - dx).toFixed(1)}px 0, ${wide.toFixed(1)}px 0, ${wide.toFixed(1)}px 100%, ${(over + dx).toFixed(1)}px 100%)`;
  };

  let last = performance.now();
  let lastUi = 0;

  const frame = (now: number) => {
    requestAnimationFrame(frame);
    try {
      draw(now);
    } catch (err) {
      console.error(err);
    }
  };

  const draw = (now: number) => {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    screen.frame();
    for (const half of halves) {
      const v = screen.places[half.slot].view;
      if (v && half.session) followView(half.views, v, dt);
    }
    const [a, b] = halves;
    const external = a.views.mode === 'external' && b.views.mode === 'external';
    /** Each player's own external camera, where the phone has it. */
    let own: [Pose, Pose] | null = null;
    if (a.session && b.session) {
      const s = a.session;
      const headings: [number, number] = [a.session.sim.kinematics().heading, b.session.sim.kinematics().heading];
      // The players steer the common camera: what each phone's camera has turned since the halves went together.
      for (const half of halves) {
        const said = screen.places[half.slot].view;
        if (!share || share.mode === 'split' || !said) half.track = null;
        else {
          const home = said !== half.lastView && orbitHome(said, half.lastView, headings[half.slot]);
          half.track = trackSteer(half.track, orbitOf(half.views), home ? { yaw: said.orbitYaw, pitch: said.orbitPitch, dist: said.orbitDist } : null);
        }
        half.lastView = said;
      }
      own = [orbitPose(position(a.session), orbitOf(a.views)), orbitPose(position(b.session), orbitOf(b.views))];
      share = shareCamera(
        {
          a: position(a.session),
          b: position(b.session),
          headings,
          external,
          t: now / 1000,
          dt,
          fov: FOV,
          aspect: W / H,
          waterSight: (d) => underwaterSight(s.conditions, s.sim.areaId, d),
          steer: halves.flatMap((x) => (x.track ? [x.track.sum] : [])),
          cams: own,
        },
        share,
      );
    } else {
      share = null;
      for (const half of halves) half.track = null;
    }
    const one = share?.mode === 'merged';
    setLayout(one, share !== null && external && !one);
    setTilt(share?.tilt ?? 0);
    // Alone: a boat on the screen, and no player in the other place.
    const alone = halves.filter((x) => x.session);
    setSolo(alone.length === 1 && screen.places[1 - alone[0]!.slot as 0 | 1].name === null ? alone[0]! : null);

    for (const half of halves) {
      const s = half.session;
      if (!s || (merged && half.slot === 1)) continue;
      const sim = s.sim;
      let cam: CameraView;
      if (share && merged) cam = { mode: 'free', eye: share.eye, target: share.target };
      else if (share && own && slant) {
        // From the player's own camera (split) to the common one, each half a part of one picture as they go together.
        const f = ease(share.f);
        cam = { mode: 'free', ...glideCamera(own[half.slot], share, share.f), split: { side: half.slot, f, overlap: over } };
      } else cam = half.views.camera(sim.kinematics().u, sim.cfg.periscope.vibrationSpeed);
      half.view.setView(cam);
      // One picture: the other boat is drawn by this scene, where its own snapshots have it (also beyond what this player may see).
      const other = merged ? halves[1].session : null;
      const otherName = screen.places[1].name;
      const others = other
        ? [
            ...s.others.filter((o) => o.name !== otherName),
            {
              id: 'skarm-2',
              name: otherName ?? '',
              bot: false,
              position: position(other),
              rotation: quatToMat3(getQuat(other.sim.y)),
              rudder: other.sim.actuators.rudder,
              sternPlanes: other.sim.actuators.sternPlanes,
              propellerAngle: other.propellerAngle,
              periscope: other.sim.actuators.periscope,
              snorkel: other.sim.actuators.snorkel,
              radar: other.sim.actuators.radar,
            },
          ]
        : s.others;
      const mode = half.views.mode;
      if (mode === 'cutaway' && !half.cut) half.cut = cutawaySample(s);
      half.view.render({
        t: sim.t,
        position: position(s),
        rotation: quatToMat3(getQuat(sim.y)),
        rudder: sim.actuators.rudder,
        sternPlanes: sim.actuators.sternPlanes,
        propellerAngle: s.propellerAngle,
        periscope: sim.actuators.periscope,
        snorkel: sim.actuators.snorkel,
        radar: sim.actuators.radar,
        effects: mode === 'cutaway' || (mode === 'control' && !half.views.glassHull) ? null : effectsInput(s),
        vessels: s.ctrl.world.vessels.map((v) => v.state),
        creatures: s.ctrl.world.creatures.map((c) => c.state),
        others,
        cutaway: mode === 'cutaway' && half.cut ? { ...half.cut, plan: half.views.cutPlan, propellerAngle: s.propellerAngle, selected: null, t: sim.t } : undefined,
        control: mode === 'control' ? half.feed.frame(sim.t) : undefined,
        focus: merged && share ? share.centre : undefined,
      });
      const onboard = (mode === 'bridge' || mode === 'periscope') && !(share && share.mode !== 'split');
      if (onboard) {
        const c = half.views.camera(0, Infinity);
        const o = overlayState(s, { mode, relative: mode === 'bridge' ? half.views.bridgeYaw : half.views.periscopeBearing, zoom: half.views.zoom, fov: c.mode === 'periscope' ? c.fov : 70 });
        half.draw({ ...o, clearBottom: half.sceneEl.clientHeight, clearRight: half.sceneEl.clientWidth });
      } else half.draw(null);
    }

    // The names over the boats in the one picture, and each boat's sound from where it is.
    for (const half of halves) {
      const s = half.session;
      const p = merged && s ? halves[0].view.project([s.sim.y[0]!, s.sim.y[1]!, s.sim.y[2]! - 12]) : null;
      half.label.hidden = !p;
      if (p) half.label.style.transform = `translate(${p.x.toFixed(0)}px, ${p.y.toFixed(0)}px) translate(-50%, -100%)`;
      if (s) half.audio.engine.setPan(p ? Math.max(-1, Math.min(1, ((p.x / W) * 2 - 1) * 0.9)) : half.slot === 0 ? -PAN : PAN);
    }

    // Split: an arrow at the edge of each half towards the other boat, with the distance (the views that look out on the sea).
    for (const half of halves) {
      const s = half.session;
      const other = halves[1 - half.slot]!.session;
      const mode = half.views.mode;
      const on = !!s && !!other && !merged && (mode === 'external' || mode === 'bridge' || mode === 'periscope');
      half.pointer.hidden = !on;
      if (!on) continue;
      const from = position(s);
      const to = position(other);
      const cam = slant && own && share ? glideCamera(own[half.slot], share, share.f) : half.view.cameraPose();
      const d = screenDirection(cam, [to[0] - cam.eye[0], to[1] - cam.eye[1], to[2] - cam.eye[2]]);
      const at = edgePoint(d.x, d.y, W / 2, H, POINTER_PAD);
      half.pointer.style.transform = `translate(${(half.slot * (W / 2) + at.x).toFixed(0)}px, ${at.y.toFixed(0)}px) translate(-50%, -50%)`;
      half.pointerArrow.style.transform = `rotate(${at.angle.toFixed(3)}rad)`;
      const text = distanceText(Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]));
      if (text !== half.pointerShown) {
        half.pointerShown = text;
        half.pointerText.textContent = text;
      }
    }

    if (now - lastUi > 100) {
      lastUi = now;
      for (const half of halves) updateHalf(half);
    }
  };

  /** Ten times a second: a half's line, plan and log, its light and ships as they change, and its sound. */
  const updateHalf = (half: Half) => {
    const s = half.session;
    if (!s) return;
    const name = screen.places[half.slot].name ?? '';
    half.hudName.textContent = hudLine(name, s);
    half.label.textContent = name;
    half.hudPlan.textContent = shown(s.ctrl.conn.plan().text);
    const lines = s.ctrl.log.filter((e) => e.t > s.sim.t - LOG_LIFE).slice(-2);
    half.hudLog.replaceChildren(...lines.map((e) => h('div', { class: `sc-line ${e.kind}` }, shown(e.text))));
    if (s.conditions !== half.shownConditions) {
      half.shownConditions = s.conditions;
      const info = AREA_INFO[s.sim.areaId];
      half.view.setArea(s.sim.areaId, { lighthouses: info.lighthouses, buoys: [...(info.buoys ?? []), ...courseBuoys(s.sim.areaId)] }, s.conditions, s.sim.waves);
    }
    if (s.ctrl.world.vessels.length !== half.shownVessels) {
      half.shownVessels = s.ctrl.world.vessels.length;
      half.view.setVessels(s.ctrl.world.vessels.map((v) => v.def));
    }
    const mode = half.views.mode;
    if (mode === 'cutaway') half.cut = cutawaySample(s);
    if (mode === 'control') half.feed.sample(s, half.tick++ % 2 === 0);
    // The screen hears what the camera of its half hears.
    const viewer = merged ? halves[0].view : half.view;
    half.audio.update(audioInput(s, mode, viewer.cameraDepth() > 0, half.views.roomId()));
  };

  requestAnimationFrame(frame);
}
