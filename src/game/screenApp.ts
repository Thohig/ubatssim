/**
 * The shared screen (`?delad`; docs/multiplayer.md, "Delad skärm"): two players at one big screen, each steering
 * their own boat from a phone. The screen shows both boats side by side, each half with its own scene, a line with
 * the name, depth, course and speed, the plan line and the newest log lines, and the view the player chose on the
 * phone. When both have the external view and are close enough to be seen from one camera, the halves glide into
 * one picture (`shareCamera`). The sea's sound of each boat comes from its side. The screen sends no orders: it
 * shows what the server sends the players themselves, and nothing more.
 */
import { AudioDirector } from '../audio/director';
import { AREA_INFO } from '../control/areas';
import { shown, tr } from '../i18n/lang';
import type { RemoteSession } from '../net/mirror';
import type { Slot } from '../net/protocol';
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
import { shareCamera, type ShareState } from './shareCamera';
import { audioInput, cutawaySample, effectsInput, followView, hudLine, overlayState, type CutawaySample } from './wiring';

const SERVER = serverUrl(location.search, import.meta.env.VITE_UBATSSIM_SERVER as string | undefined);
/** The external view's field of view [deg] (scene.ts). */
const FOV = 55;
/** How long a log line stays in a half [s, world time]. */
const LOG_LIFE = 8;
/** Each half's sound, left and right. */
const PAN = 0.7;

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

const smooth = (f: number) => f * f * (3 - 2 * f);
const lerp3 = (a: Vec3, b: Vec3, f: number): Vec3 => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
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
    root.append(half);
    root.append(hud, label);
    const view = createScene(sceneEl, SUBMARINE);
    view.setParticles(settings.particles);
    view.setLightRays(settings.lightRays);
    const draw = createViewOverlay(overlayEl, () => ({ w: sceneEl.clientWidth || 1, h: sceneEl.clientHeight || 1 }));
    const audio = new AudioDirector();
    // The sea of each boat; the voice and the log's sounds play in the phones.
    audio.apply({ volume: settings.volume, effects: settings.soundEffects, ambience: settings.soundAmbience, voice: false, music: false, musicVolume: 0 });
    audio.engine.setPan(slot === 0 ? -PAN : PAN);
    return { slot, root: half, sceneEl, overlayEl, wait, hud, hudName, hudPlan, hudLog, label, view, draw, feed: new ControlRoomFeed(), audio, views: new ViewState(), session: null, shownConditions: '', shownVessels: 0, cut: null, tick: 0 };
  };
  const halves: [Half, Half] = [makeHalf(0), makeHalf(1)];
  root.append(h('div', { class: 'sc-divider' }), top);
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
    half.view.setArea(sim.areaId, { lighthouses: info.lighthouses, buoys: info.buoys }, s.conditions, sim.waves);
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

  /** Into one picture or two halves: the first half's scene takes the whole screen or gives half back. */
  const setMerged = (on: boolean) => {
    if (on === merged) return;
    merged = on;
    root.classList.toggle('merged', on);
    halves[0].view.resize();
    halves[1].view.resize();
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
    if (a.session && b.session) {
      const s = a.session;
      share = shareCamera(
        {
          a: position(a.session),
          b: position(b.session),
          headings: [a.session.sim.kinematics().heading, b.session.sim.kinematics().heading],
          external: a.views.mode === 'external' && b.views.mode === 'external',
          t: now / 1000,
          dt,
          fov: FOV,
          aspect: (root.clientWidth || 1) / (root.clientHeight || 1),
          waterSight: (d) => underwaterSight(s.conditions, s.sim.areaId, d),
        },
        share,
      );
    } else share = null;
    setMerged(share?.mode === 'merged');
    // Alone: a boat on the screen, and no player in the other place.
    const alone = halves.filter((x) => x.session);
    setSolo(alone.length === 1 && screen.places[1 - alone[0]!.slot as 0 | 1].name === null ? alone[0]! : null);

    for (const half of halves) {
      const s = half.session;
      if (!s || (merged && half.slot === 1)) continue;
      const sim = s.sim;
      let cam: CameraView;
      if (share && share.mode !== 'split') {
        if (merged) cam = { mode: 'free', eye: share.eye, target: share.target };
        else {
          const own = half.view.externalPose();
          const f = smooth(share.f);
          cam = { mode: 'free', eye: lerp3(own.eye, share.eye, f), target: lerp3(own.target, share.target, f), split: { side: half.slot, f } };
        }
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
        effects: mode === 'cutaway' || mode === 'control' ? null : effectsInput(s),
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
      if (s) half.audio.engine.setPan(p ? Math.max(-1, Math.min(1, ((p.x / (root.clientWidth || 1)) * 2 - 1) * 0.9)) : half.slot === 0 ? -PAN : PAN);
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
      half.view.setArea(s.sim.areaId, { lighthouses: info.lighthouses, buoys: info.buoys }, s.conditions, s.sim.waves);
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
    half.audio.update(audioInput(s, mode, viewer.cameraDepth() > 0));
  };

  requestAnimationFrame(frame);
}
