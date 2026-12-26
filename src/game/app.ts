/**
 * The browser side of the game: the 3D view, the HUD, the menus, input,
 * sound and the frame loop, connected to the current session. Game logic
 * lives in session.ts, flow.ts and loop.ts; this file wires them to the DOM.
 */
import { AudioDirector } from '../audio/director';
import { AREA_INFO, CONDITIONS, SEA_CHOICES } from '../control/areas';
import { areaCourses, courseBuoys, courseById, courseTime } from '../control/courses';
import type { SessionView } from '../control/boatView';
import type { Environment } from '../control/sharedWorld';
import { getLang, resolveLang, shown, tr } from '../i18n/lang';
import { T } from '../i18n/mark';
import { createScene } from '../render/scene';
import type { CutawayState } from '../render/cutaway';
import { quatToMat3 } from '../sim/math/quat';
import { getQuat } from '../sim/rigidBody';
import { cutawayInfo, spaceCentre } from '../ui/cutawayInfo';
import { h } from '../ui/dom';
import { SUBMARINE } from '../sim/config/submarine';
import { createHelm } from '../ui/helm';
import { bindModeIndicator } from '../ui/inputMode';
import { createInstruments, layoutKey } from '../ui/instruments';
import { bindKeyboard, submitRadarToggle } from '../ui/keyboard';
import { bindLog, bindLogToggle } from '../ui/log';
import { Menu } from '../ui/menu';
import { createPerfMeter } from '../ui/perfMeter';
import { Tips } from './tips';
import { createStatusBar } from '../ui/statusBar';
import { createNavPanel } from '../ui/navPanel';
import { loadSettings, saveSettings, type Settings } from '../ui/settings';
import { isTouchDevice } from '../ui/button';
import { createViewOverlay } from '../ui/viewOverlay';
import { ViewState, availableViews, bindViewButtons, bindViewPointer } from '../ui/views';
import { GameFlow, type GameState } from './flow';
import { FixedStepLoop } from './loop';
import { GameSession, demoSession } from './session';
import { RemoteGame, serverUrl } from './remoteGame';
import type { RemoteSession } from '../net/mirror';
import { audioInput, cutawaySample, effectsInput, overlayState, viewInfo, type CutawaySample } from './wiring';
import { phoneCode, screenUrl } from './screenLinks';
import { ControlRoomFeed } from './controlRoomFeed';
import { STATION_ORDER, controlStations } from '../render/controlRoom.data';

/** What the page shows: the demo behind the start page (stepped here), or the boat in the shared world. */
type Shown = SessionView & {
  setExpert(on: boolean): void;
  readonly demo: boolean;
  /** The other boats in sight (the shared world). */
  readonly others?: RemoteSession['others'];
};

/** The server of the shared world, built into the page (B5) or the local one. */
const SERVER = serverUrl(location.search, import.meta.env.VITE_UBATSSIM_SERVER as string | undefined);
/** The shared screen's code the phone came with (`?skarm=`, the screen's QR code), or null. */
const SCREEN_CODE = phoneCode(location.search);

const el = <T extends HTMLElement>(id: string) => {
  const n = document.getElementById(id);
  if (!n) throw new Error(`Missing #${id}`);
  return n as T;
};

export function startApp(): void {
  const perf = createPerfMeter(new URLSearchParams(location.search).has('perf'));
  const audio = new AudioDirector();
  // Browsers start sound only after a user gesture.
  for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, () => audio.unlock(), { capture: true });
  // The page never zooms: zoomed in on a phone, the controls could not be reached to zoom out again. Safari leaves
  // `user-scalable=no` and `touch-action` to the page, so its pinch gesture is stopped here.
  for (const ev of ['gesturestart', 'gesturechange'] as const) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });

  let settings: Settings = loadSettings();
  // Under the log: the course the boat is on.
  const courseEl = el('top-center').appendChild(Object.assign(document.createElement('div'), { id: 'course', className: 'panel', hidden: true }));
  let courseChip = '';
  const flow = new GameFlow();
  const loop = new FixedStepLoop();
  const view = createScene(el('app'), SUBMARINE);
  perf.memory(() => ({ ...view.renderer.info.memory, programs: view.renderer.info.programs?.length ?? 0 }));
  const hud = el('hud');
  const logEl = el('log');
  const instrumentsEl = el('instruments');
  // Phones: the status bar replaces the instrument panel; a tap shows the whole panel (style.css, body.inst-open).
  const statusEl = el<HTMLButtonElement>('status');
  const setInstrumentsOpen = (open: boolean) => {
    document.body.classList.toggle('inst-open', open);
    statusEl.setAttribute('aria-expanded', String(open));
  };
  const statusBar = createStatusBar(statusEl, () => setInstrumentsOpen(!document.body.classList.contains('inst-open')));

  let touch = false;
  const views = new ViewState();
  // On-board views: the HUD makes room for the view on small screens (style.css).
  views.onChange((m) => {
    document.body.classList.toggle('onboard', m === 'bridge' || m === 'periscope');
    document.body.classList.toggle('cutaway', m === 'cutaway');
    // The cutaway shows warnings only and takes no taps on them: an open history would wait there unseen for Esc.
    // On a phone it gets the screen: the instrument panel left open lay over it.
    if (m === 'cutaway') {
      el('log').classList.remove('expanded');
      setInstrumentsOpen(false);
    }
    document.body.classList.toggle('control', m === 'control');
    // On the way to a station or a tapped place in the control room (the tests wait for it to end).
    document.body.classList.toggle('walking', m === 'control' && views.moving);
    document.body.classList.toggle('periscope', m === 'periscope');
    // Into the control room: its screens at once, not at the next tenth of a second.
    if (m === 'control' && session) controlFeed.sample(session, true);
  });
  /** The control room's light, alarm, shaking, water and screens (render/controlRoom.ts). */
  const controlFeed = new ControlRoomFeed();
  let controlTick = 0;
  let lastPeriscope = 0;
  let session: Shown;
  /** The demo, while it is shown: the only session stepped in the page. */
  let demo: GameSession | null = null;
  /** The connection to the shared world, while there is one. */
  let remote: RemoteGame | null = null;
  /** A boat that became ready while the graphics were lost: started by "Fortsätt" on the graphics screen. */
  let pendingStart: Shown | null = null;
  let updateInstruments: ReturnType<typeof createInstruments>;
  /** What the 3D view shows of the patrol, redrawn when it changes: the light, the ships, the buoy. */
  let shownConditions = '';
  let shownVessels = 0;
  let shownWaypoint = '';
  /** The crew's tips (none behind the start page). */
  let tips = new Tips([], false);
  let tipsDemo = true;
  /** The instrument layout follows who handles what: rebuilt when that changes. */
  let instrumentsKey = '';

  /** The first log lines of a game: the crew handles everything, and where to take over. */
  const HELP_HINT =
    T`Besättningen sköter ubåten. Välj fart, kurs och djup med kontrollerna längst ner, så väljer besättningen hur. Planraden säger vad den gör. ☰ → Hjälp förklarar.`;

  /** Shows a session: log, instruments, sound, camera, buoy, ships and the area. */
  const attach = <S extends Shown>(s: S): S => {
    const { sim, ctrl } = s;
    demo = s instanceof GameSession ? s : null;
    s.setExpert(settings.expert);
    bindLog(logEl, ctrl);
    setInstrumentsOpen(false);
    updateInstruments = createInstruments(instrumentsEl, ctrl);
    instrumentsKey = layoutKey(ctrl.duties(), false, ctrl.options.expert);
    ctrl.onLog((e) => audio.onLog(e.text, e.kind, e.source));
    controlFeed.reset();
    ctrl.onLog((e) => controlFeed.onLog(e.text, sim.t, e.energy));
    audio.reset(sim.y[2]!, sim.actuators.periscope);
    view.resetCamera();
    view.setWaypoint(s.waypoint);
    shownWaypoint = String(s.waypoint);
    view.setVessels(ctrl.world.vessels.map((v) => v.def));
    shownVessels = ctrl.world.vessels.length;
    shownConditions = s.conditions;
    tipsDemo = s.demo;
    tips = new Tips(settings.tipsSeen, settings.tips && !s.demo);
    view.setLife(
      ctrl.world.creatures.map((c) => c.def),
      AREA_INFO[sim.areaId].lighthouses.map((l) => l.position),
    );
    const info = AREA_INFO[sim.areaId];
    view.setArea(sim.areaId, { lighthouses: info.lighthouses, buoys: [...(info.buoys ?? []), ...courseBuoys(sim.areaId)] }, s.conditions, sim.waves);
    views.set('external');
    lastPeriscope = sim.actuators.periscope;
    return s;
  };

  // ------------------------------------------------------------------- menu

  const menu = new Menu(
    el('menu'),
    {
      toSea,
      propose(area, conditions, sea) {
        remote?.propose({ area, conditions, sea });
        menu.show('pause');
      },
      vote(yes) {
        remote?.answer(yes);
      },
      resume() {
        flow.go('playing');
      },
      restart() {
        failed = false;
        // A lost boat: a new one in the world. After an error: the start page, from where the game can be joined again.
        if (flow.state === 'ended' && remote) {
          remote.join();
          return;
        }
        toMainMenu();
      },
      toMainMenu,
      settingsChanged(s) {
        const language = s.language !== settings.language;
        // Tips off, on or shown again count for the boat one has, not first for the next.
        if (s.tips !== settings.tips || s.tipsSeen.length < settings.tipsSeen.length) tips = new Tips(s.tipsSeen, s.tips && !tipsDemo);
        settings = s;
        saveSettings(s);
        // Every text is written when it is drawn: a new language starts the page again (leaving the world).
        if (language && resolveLang(s.language, navigator.languages ?? [navigator.language]) !== getLang()) {
          location.reload();
          return;
        }
        applySettings();
      },
      expertChange(on) {
        settings = { ...settings, expert: on };
        saveSettings(settings);
        menu.setSettings(settings);
        session.setExpert(on);
        remote?.setExpert(on);
        menu.setPauseInfo(pauseInfo());
        menu.show('crew');
      },
      crewChange(system, crew) {
        // An order like any other: carried out when the game continues (the menu shows it already).
        session.ctrl.submit({ kind: 'crew', system, crew }, 'touch');
        menu.setPauseInfo(pauseInfo());
        menu.show('crew');
      },
      introDone: finishIntro,
      reload: () => location.reload(),
      sharedScreen() {
        location.assign(screenUrl(location));
      },
      unpair() {
        remote?.unpair();
        // Also when the server never paired it: the phone draws the world itself from now on.
        setController(null);
      },
      graphicsOk() {
        // A boat that became ready while the graphics were gone starts now.
        const s = pendingStart;
        pendingStart = null;
        if (s && s === session && (flow.state === 'connecting' || flow.state === 'ended')) startGame(s, true);
        else if (flow.state === 'menu') menu.show('main');
        else if (flow.state === 'ended') menu.show('lost');
        else if (flow.state === 'connecting') menu.show('connecting');
        else showPause();
      },
    },
    settings,
  );

  /**
   * The phone as a control desk for the shared screen: the 3D view is drawn on the big screen, not here (the
   * canvas stays, invisible, for dragging the periscope round), and the sea's sound comes from there. The voice
   * and the log's sounds stay with the player. A phone that came with a screen's code (`?skarm=`) is a desk from
   * the start, also on the start page and before the boat is on the screen, until the player takes the picture
   * back (☰ → Koppla från skärmen) or the screen goes.
   */
  let desk = SCREEN_CODE !== null;
  let paired: 0 | 1 | null = null;
  let controller = false;
  let viewSent = '';
  /** What the desk says where the picture would be. */
  let deskText: string = T`Gå till sjöss: bilden visas på den delade skärmen.`;
  function showDesk(): void {
    const on = desk || paired !== null;
    el('app').dataset.desk = shown(paired !== null ? T`Bilden visas på den delade skärmen, ${paired === 0 ? T`vänster` : T`höger`} halva.` : deskText);
    menu.setScreen({ code: desk ? SCREEN_CODE : null, paired: on });
    if (on === controller) return;
    controller = on;
    views.orbitShared = on;
    document.body.classList.toggle('controller', on);
    viewSent = '';
    applySettings();
    if (on) drawOverlay(null);
  }
  function setController(slot: 0 | 1 | null): void {
    const was = paired;
    paired = slot;
    // Off the screen (the player asked, or the screen went): the phone shows the world itself.
    if (slot === null) desk = false;
    showDesk();
    if (slot !== was && remote && session && !demo) session.ctrl.addLog(slot !== null ? T`Bilden visas på den delade skärmen, ${slot === 0 ? T`vänster` : T`höger`} halva.` : T`Ubåten visas inte längre på den delade skärmen.`, 'info');
  }

  /** Into the shared world: connect, and join with a new boat near another. */
  function toSea(): void {
    remote?.leave();
    flow.go('connecting');
    menu.show('connecting');
    const game: RemoteGame = new RemoteGame(
      SERVER,
      {
        ready(s) {
          if (remote !== game) return;
          s.ctrl.addLog(T`Du är ${game.name}.`, 'info');
          if (flow.state === 'connecting') s.ctrl.addLog(HELP_HINT, 'info');
          if (flow.state === 'connecting' || flow.state === 'ended') startGame(s);
          else {
            // A new environment for everyone: the same game state, a new boat.
            const playing = flow.state === 'playing';
            session = attach(s);
            if (playing) views.set('external');
          }
          updateWorld();
        },
        full() {
          if (remote !== game) return;
          remote.leave();
          remote = null;
          session = attach(demoSession());
          flow.go('menu');
          menu.show('full');
        },
        lost(text) {
          if (remote !== game) return;
          audio.onLost();
          // The boat lost now, not whatever is shown when the timer fires (a new boat after a change of environment).
          const s = session;
          window.setTimeout(() => {
            if (remote === game) endGame(s, text);
          }, 1500);
        },
        changed() {
          if (remote === game) updateWorld();
        },
        failed(text) {
          if (remote !== game) return;
          remote = null;
          // Still the desk of the screen it came for: a new try goes there too.
          paired = null;
          showDesk();
          session = attach(demoSession());
          flow.go('menu');
          menu.showOffline(text);
        },
        reconnecting(on) {
          if (remote === game && !demo) session.ctrl.addLog(on ? T`Förbindelsen bröts. Ansluter igen …` : T`Förbindelsen är tillbaka.`, on ? 'error' : 'info');
        },
        paired(slot) {
          if (remote === game) setController(slot);
        },
        pairFailed(text) {
          if (remote !== game || !desk) return;
          deskText = T`${text} Skanna koden i en ledig halva igen, eller ta tillbaka bilden med ☰ → Koppla från skärmen.`;
          showDesk();
        },
      },
      undefined,
      undefined,
      settings.expert,
    );
    remote = game;
    if (SCREEN_CODE && desk) {
      deskText = T`Kopplar ubåten till den delade skärmen …`;
      showDesk();
      game.pair(SCREEN_CODE);
    }
  }

  /** Out of the world, back to the start page and its demo. */
  function toMainMenu(): void {
    failed = false;
    pendingStart = null;
    remote?.leave();
    remote = null;
    setController(null);
    session = attach(demoSession());
    flow.go('menu');
  }

  /** "Fjorden, natt, grov sjö" in the page's language (as `environmentText`, each part turned on its own). */
  function environmentShown(e: Environment): string {
    const light = CONDITIONS.find((c) => c.id === e.conditions)?.title ?? e.conditions;
    const sea = SEA_CHOICES.find((c) => c.id === e.sea)?.title ?? e.sea;
    return `${shown(AREA_INFO[e.area].title)}, ${shown(light).toLowerCase()}, ${shown(sea).toLowerCase()}`;
  }

  /** The world in the menu: the players, the environment and the vote. */
  function updateWorld(): void {
    const g = remote;
    const info = g?.info;
    if (!g || !info) {
      menu.setWorld(null);
      return;
    }
    const players = [...info.players].sort((a, b) => Number(b.you) - Number(a.you));
    const v = g.vote;
    menu.setWorld({
      players,
      env: environmentShown(info.env),
      courses: areaCourses(info.env.area).map((c) => {
        const b = info.best?.find((x) => x.id === c.id);
        return { title: shown(c.title), description: shown(c.description), best: b ? `${courseTime(b.time)} (${b.name})` : null };
      }),
      vote: v ? { by: v.by, what: environmentShown(v.env), yes: v.yes, no: v.no, decided: v.changeAt !== null, youAnswered: v.youAnswered } : null,
    });
  }

  /** Shows the boat: the introduction the first time, then the game (`graphicsOk`: from the graphics screen). */
  function startGame(s: Shown, graphicsOk = false): void {
    session = attach(s);
    // Lost graphics: the graphics screen stays until they are back and the player goes on (graphicsOk).
    if (!graphicsOk && menu.visible && menu.current === 'graphics') {
      pendingStart = s;
      return;
    }
    if (!settings.crewIntroSeen) {
      flow.go('paused');
      menu.show('intro');
      updateMusic();
      return;
    }
    flow.go('playing');
  }

  function finishIntro(): void {
    settings = { ...settings, crewIntroSeen: true };
    saveSettings(settings);
    menu.setSettings(settings);
    flow.go('playing');
  }

  const pauseInfo = () => ({ duties: session.ctrl.pendingDuties(), expert: session.ctrl.options.expert });

  function showPause(): void {
    menu.setPauseInfo(pauseInfo());
    menu.setLog(session.ctrl.log.slice(-100));
    menu.show('pause');
  }

  /** The game ends only when the boat is lost (the hull collapsed, or it took in too much water). */
  function endGame(s: Shown, message: string): void {
    if (session !== s || (flow.state !== 'playing' && flow.state !== 'paused')) return;
    flow.go('ended');
    menu.showLost(message);
  }

  /** The start page's music plays on the start page and under the introduction. */
  function updateMusic(): void {
    const intro = flow.state === 'paused' && menu.visible && menu.current === 'intro';
    audio.setMenu(flow.state === 'menu' || intro);
  }

  flow.onChange((s: GameState) => {
    audio.setRunning(s === 'playing');
    hud.hidden = !flow.inGame;
    if (s === 'playing') menu.hide();
    if (s === 'menu') menu.show('main');
    if (s === 'paused') showPause();
    updateMusic();
  });


  const pause = () => {
    if (flow.state === 'playing') flow.go('paused');
  };

  // ------------------------------------------------- errors and lost graphics

  /** An unexpected error has been shown; later ones only go to the console until a new start. */
  let failed = false;
  /** Errors after the first (an error in the drawing comes back every frame): only a few to the console. */
  let repeated = 0;
  /** Pauses and shows the error with a report to copy (no personal information in it). */
  function reportError(err: unknown): void {
    if (failed) {
      if (++repeated <= 5) console.error(err);
      return;
    }
    console.error(err);
    failed = true;
    repeated = 0;
    const e = err instanceof Error ? err : new Error(String(err));
    const where = flow.state === 'menu' ? tr`menyn` : tr`världen`;
    const report = [
      `${tr`Fel:`} ${e.message}`,
      `${tr`Läge:`} ${flow.state}, ${where}, ${tr`simuleringstid`} ${session ? session.sim.t.toFixed(2) : '–'} s`,
      `${tr`Webbläsare:`} ${navigator.userAgent}`,
      `${tr`Adress:`} ${location.pathname}${location.search}`,
      '',
      e.stack ?? '',
    ].join('\n');
    pause();
    menu.showError(report);
  }
  window.addEventListener('error', (ev) => {
    // Harmless browser notice, and errors from extensions and other scripts.
    if (/ResizeObserver loop/.test(ev.message)) return;
    if (ev.filename && !ev.filename.startsWith(location.origin)) return;
    reportError(ev.error ?? ev.message);
  });
  window.addEventListener('unhandledrejection', (ev) => reportError(ev.reason));

  // The browser may take the graphics card back (a tab in the background on a phone).
  // Three.js rebuilds what it needs when it comes back; until then the game waits.
  view.renderer.domElement.addEventListener('webglcontextlost', () => {
    pause();
    menu.showGraphics(false);
  });
  view.renderer.domElement.addEventListener('webglcontextrestored', () => {
    if (menu.current === 'graphics') menu.showGraphics(true);
  });

  // ------------------------------------------------------------------ input

  const activeCtrl = () => (flow.state === 'playing' ? session.ctrl : null);
  // A tap on the log shows its history; another tap, or Esc, folds it.
  bindLogToggle(logEl);
  bindKeyboard(activeCtrl, views);
  // Cutaway: a tap selects the space under it (interior.ts) and centres the view on it.
  // Control room: a tap on a screen opens its panel (the helm's, or the chart or the sonar) and goes to its station;
  // a tap on the deck walks there.
  const STATIONS = controlStations(SUBMARINE);
  bindViewPointer(view.renderer.domElement, views, (x, y) => {
    if (views.mode === 'control') {
      const panel = view.pickControl(x, y);
      if (!panel) {
        // The deck: walk there.
        const deck = view.pickControlDeck(x, y);
        if (deck) views.walkTo(deck[0], deck[1], deck[2]);
        return;
      }
      if (flow.state !== 'playing') return;
      const st = STATIONS.find((s) => s.panel === panel);
      if (st && STATION_ORDER[views.station] !== st.id) views.goToStation(st.id);
      if (panel === 'chart' || panel === 'sonar') {
        if (nav.mode !== panel) nav.toggle(panel);
      } else updateHelm.open(panel);
      return;
    }
    const id = view.pickSpace(x, y);
    views.select(id, id ? spaceCentre(SUBMARINE, id) : undefined);
  }, () => session.sim.kinematics().heading);
  // The cutaway frames the boat between the panels: measured when they change size, not every frame.
  const measureSafeArea = () => {
    const c = view.renderer.domElement.getBoundingClientRect();
    /** A panel's box, or null while it is hidden (small screens hide some in the cutaway). */
    const box = (id: string) => {
      const r = el(id).getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    const inst = box('instruments');
    const status = box('status');
    const btns = box('view-btns');
    const helm = box('helm');
    const info = box('cutaway-info');
    const narrow = c.width < 760;
    view.setSafeArea({
      // On a narrow screen the instruments sit above the boat, not beside it.
      left: !narrow && inst ? Math.max(0, inst.right - c.left) : 0,
      top: Math.max(56, narrow && inst ? inst.bottom - c.top : 0, status ? status.bottom - c.top : 0),
      right: btns ? Math.max(0, c.right - btns.left) : 0,
      bottom: Math.max(helm ? c.bottom - helm.top : 0, info && narrow ? c.bottom - info.top : 0),
    });
  };
  const safeAreaObserver = new ResizeObserver(measureSafeArea);
  for (const id of ['instruments', 'status', 'view-btns', 'helm', 'cutaway-info']) safeAreaObserver.observe(el(id));
  window.addEventListener('resize', measureSafeArea);
  const cutawayInfoEl = el('cutaway-info');
  let cutawayInfoKey = '';
  /** The information box for the selected space (10 times a second, only on change). */
  const updateCutawayInfo = (s: Shown) => {
    const info = views.mode === 'cutaway' && views.selected ? cutawayInfo(SUBMARINE, views.selected, s.sim.telemetry(), { bridgeManned: s.ctrl.bridgeManned }) : null;
    const key = info ? `${info.title}|${info.lines.join('|')}` : views.mode === 'cutaway' ? 'hint' : '';
    if (key === cutawayInfoKey) return;
    cutawayInfoKey = key;
    cutawayInfoEl.hidden = views.mode !== 'cutaway';
    if (info) cutawayInfoEl.replaceChildren(h('h3', null, info.title), h('p', null, info.description), h('ul', null, ...info.lines.map((l) => h('li', null, l))));
    else cutawayInfoEl.replaceChildren(h('p', null, tr`Tryck på ett rum, en tank eller tornet för att se vad som finns där.`));
  };
  const nav = createNavPanel(el('nav'), {
    ping: () => activeCtrl()?.submit({ kind: 'ping' }, 'touch'),
    radar: () => {
      const c = activeCtrl();
      if (c) submitRadarToggle(c, 'touch');
    },
    course: (heading) => activeCtrl()?.submit({ kind: 'setHeading', heading }, 'touch'),
  });
  const navSwitch = { mode: () => nav.mode, toggle: (m: 'chart' | 'sonar') => nav.toggle(m) };
  // On computers Vy, Per, Snork, Karta and Sonar sit in the screen controls, between the telegraph and the course.
  const viewDock = h('div', { class: 'helm-views' });
  const updateViewButtons = bindViewButtons(el('view-btns'), activeCtrl, views, navSwitch, viewDock);
  const helmEl = el('helm');
  const updateHelm = createHelm(helmEl, () => (flow.state === 'playing' ? { ctrl: session.ctrl, waypoint: session.waypoint } : null), viewDock, navSwitch);
  // The log and the instrument panel stay above the screen controls (style.css, --helm-h).
  new ResizeObserver(() => document.body.style.setProperty('--helm-h', `${helmEl.offsetHeight}px`)).observe(helmEl);
  const drawOverlay = createViewOverlay(el<HTMLCanvasElement>('view-overlay'));
  // A phone with a shared screen's code is its control desk from the start page on.
  showDesk();
  el('menu-btn').addEventListener('click', pause);
  el('menu-btn').title = tr`Paus och meny (Esc)`;
  el('menu-btn').setAttribute('aria-label', tr`Paus och meny`);

  window.addEventListener('keydown', (e) => {
    // A held key acts once: Esc held folded every panel, paused and went on again, over and over.
    if (e.repeat) return;
    const state = flow.state;
    // M on the start page silences its music too (not while typing in a field).
    if ((e.key === 'm' || e.key === 'M') && state === 'menu' && !(e.target instanceof HTMLInputElement) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      audio.engine.toggleMute();
      return;
    }
    if ((e.key === 'm' || e.key === 'M') && state === 'playing' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const muted = audio.engine.toggleMute();
      session.ctrl.addLog(muted ? T`Ljudet är avstängt (M).` : T`Ljudet är på (M).`, 'info');
      return;
    }
    if ((e.key === 'k' || e.key === 'K' || e.key === 'h' || e.key === 'H') && state === 'playing' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      nav.toggle(e.key.toLowerCase() === 'k' ? 'chart' : 'sonar');
      return;
    }
    if (e.key !== 'Escape') return;
    // Lost graphics: wait for them (or reload); Esc does nothing.
    if (menu.visible && menu.current === 'graphics') return;
    // Esc folds the log's history first.
    if (logEl.classList.contains('expanded') && !menu.visible) {
      e.preventDefault();
      logEl.classList.remove('expanded');
      return;
    }
    // Then the open panel under the plan line, then the chart or the sonar, then the view.
    if (state === 'playing' && updateHelm.close()) {
      e.preventDefault();
      return;
    }
    if (state === 'playing' && nav.mode !== null) {
      e.preventDefault();
      nav.close();
      return;
    }
    if (state === 'playing' && views.mode !== 'external') {
      e.preventDefault();
      views.set('external');
    } else if (state === 'playing') {
      e.preventDefault();
      pause();
    } else if (state === 'paused' && menu.current === 'intro') {
      e.preventDefault();
      finishIntro();
    } else if (state === 'paused' && (menu.current === 'pause' || !menu.visible)) {
      e.preventDefault();
      flow.go('playing');
    } else if (state === 'connecting') {
      // As "Avbryt": the connection goes too, or the game would start on its own when the boat is ready.
      e.preventDefault();
      toMainMenu();
    } else if (menu.visible && menu.current !== 'main' && menu.current !== 'pause' && menu.current !== 'lost' && menu.current !== 'error') {
      e.preventDefault();
      menu.back();
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });

  function applySettings(): void {
    touch = isTouchDevice();
    document.body.classList.toggle('touch', touch);
    bindModeIndicator(el('mode'), touch, views);
    view.setParticles(settings.particles);
    view.setLightRays(settings.lightRays);
    audio.apply({
      volume: settings.volume,
      effects: settings.soundEffects,
      // On the shared screen's control desk the sea is heard from the big screen.
      ambience: settings.soundAmbience && !controller,
      voice: settings.voice,
      music: settings.music,
      musicVolume: settings.musicVolume,
    });
  }

  // ------------------------------------------------------------------ views

  /** Opens the periscope view when the mast is up, and leaves views that are no longer available. */
  function updateViews(dt: number): void {
    const { sim, ctrl } = session;
    const ext = sim.actuators.periscope;
    if (flow.state === 'playing' && lastPeriscope < 0.99 && ext >= 0.99) views.set('periscope');
    lastPeriscope = ext;
    // Orders still in the queue may make a view available (e.g. "bemanna bryggan").
    if (ctrl.queue.length === 0 && !availableViews(ctrl)[views.mode]) {
      if (views.mode === 'bridge') ctrl.addLog(T`Bryggan är utrymd. Yttre vy.`, 'info');
      views.set('external');
    }
    views.update(dt);
    // Behind the start page the camera waits in the water and the boat glides past.
    view.setView(flow.inGame ? views.camera(sim.kinematics().u, sim.cfg.periscope.vibrationSpeed) : { mode: 'flyby' });
  }

  function overlay() {
    if (!flow.inGame || (views.mode !== 'bridge' && views.mode !== 'periscope')) return null;
    const cam = views.camera(0, Infinity);
    const state = overlayState(session, {
      mode: views.mode,
      relative: views.mode === 'bridge' ? views.bridgeYaw : views.periscopeBearing,
      zoom: views.zoom,
      fov: cam.mode === 'periscope' ? cam.fov : 70,
    });
    // The periscope's bearing band goes above the screen controls.
    const clearBottom = helmEl.getBoundingClientRect().top;
    return { ...state, clearBottom, clearRight: window.innerWidth };
  }

  /**
   * What the cutaway shows. The telemetry part is taken 10 times a second
   * (with the instruments); the shaft and the animations move every frame.
   */
  let cutawayFromTelemetry: CutawaySample | null = null;
  function sampleCutaway(s: Shown) {
    cutawayFromTelemetry = cutawaySample(s);
  }
  function cutawayState(s: Shown): CutawayState {
    if (!cutawayFromTelemetry) sampleCutaway(s);
    return { ...cutawayFromTelemetry!, plan: views.cutPlan, propellerAngle: s.propellerAngle, selected: views.selected, t: s.sim.t };
  }

  // ------------------------------------------------------------------- loop

  applySettings();
  session = attach(demoSession());
  flow.go('menu'); // shows the main menu, hides the HUD, turns the camera slowly

  let last = performance.now();
  let lastOwnPings = 0;
  let lastUi = 0;

  /** One frame, first asking for the next: an error does not stop the loop (it pauses the game). */
  function frame(now: number): void {
    requestAnimationFrame(frame);
    try {
      drawFrame(now);
    } catch (err) {
      reportError(err);
    }
  }

  function drawFrame(now: number): void {
    perf.begin();
    const elapsed = Math.min(0.25, (now - last) / 1000);
    last = now;
    const s = session;
    // The demo is stepped here; the shared world comes in snapshots, drawn between them.
    const d = demo;
    perf.steps(d ? loop.advance(elapsed, 1, flow.simRunning, () => d.step()) : 0);
    remote?.frame();
    perf.mark('sim');

    const sim = s.sim;
    updateViews(elapsed);
    // The control desk of a shared screen draws nothing: the big screen shows the view.
    if (!controller) view.render({
      t: sim.t,
      position: [sim.y[0]!, sim.y[1]!, sim.y[2]!],
      rotation: quatToMat3(getQuat(sim.y)),
      rudder: sim.actuators.rudder,
      sternPlanes: sim.actuators.sternPlanes,
      propellerAngle: s.propellerAngle,
      periscope: sim.actuators.periscope,
      snorkel: sim.actuators.snorkel,
      radar: sim.actuators.radar,
      effects: views.mode === 'cutaway' || (views.mode === 'control' && !views.glassHull) ? null : effectsInput(s),
      vessels: s.ctrl.world.vessels.map((v) => v.state),
      creatures: s.ctrl.world.creatures.map((c) => c.state),
      others: s.others,
      cutaway: views.mode === 'cutaway' ? cutawayState(s) : undefined,
      control: views.mode === 'control' ? controlFeed.frame(sim.t) : undefined,
    });
    if (!controller) drawOverlay(overlay());
    perf.mark('render');

    if (now - lastUi > 100 && !hud.hidden) {
      const tel = sim.telemetry();
      // The world changes as it goes: the light with the clock, new ships.
      if (s.conditions !== shownConditions) {
        shownConditions = s.conditions;
        const info = AREA_INFO[sim.areaId];
        view.setArea(sim.areaId, { lighthouses: info.lighthouses, buoys: [...(info.buoys ?? []), ...courseBuoys(sim.areaId)] }, s.conditions, sim.waves);
      }
      if (s.ctrl.world.vessels.length !== shownVessels) {
        shownVessels = s.ctrl.world.vessels.length;
        view.setVessels(s.ctrl.world.vessels.map((v) => v.def));
      }
      if (String(s.waypoint) !== shownWaypoint) {
        shownWaypoint = String(s.waypoint);
        view.setWaypoint(s.waypoint);
      }
      if (flow.state === 'playing') {
        const shown = tips.update(s);
        if (shown) {
          settings = { ...settings, tipsSeen: [...settings.tipsSeen, shown] };
          saveSettings(settings);
          menu.setSettings(settings);
        }
      }
      const flooded = tel.compartments.some((x) => x.water > 0.05 || x.holeArea > 0);
      const key = layoutKey(s.ctrl.duties(), flooded, s.ctrl.options.expert);
      if (key !== instrumentsKey) {
        instrumentsKey = key;
        updateInstruments = createInstruments(instrumentsEl, s.ctrl, flooded);
      }
      updateInstruments(tel);
      statusBar.update(tel);
      updateViewButtons(s.ctrl);
      updateHelm(tel, { ctrl: s.ctrl, waypoint: s.waypoint });
      // The course the boat is on: its name, the gate it makes for and the time so far.
      const run = s.course ?? null;
      const course = run ? courseById(run.id) : null;
      const chip = course && run ? `${shown(course.title)} · ${course.gates.length > 1 ? tr`grind ${run.gate + 1} av ${course.gates.length}` + ' · ' : ''}${courseTime(sim.t - run.t0)}` : '';
      if (chip !== courseChip) {
        courseChip = chip;
        courseEl.textContent = chip;
        courseEl.hidden = chip === '';
      }
      updateCutawayInfo(s);
      // The boat's own ping.
      if (s.ctrl.sonar.pings !== lastOwnPings) {
        if (flow.state === 'playing' && s.ctrl.sonar.pings > lastOwnPings) audio.engine.cue('ownPing');
        lastOwnPings = s.ctrl.sonar.pings;
      }
      nav.update({ ctrl: s.ctrl, waypoint: s.waypoint, course: s.course ?? null, lighthouses: AREA_INFO[s.sim.areaId].lighthouses, others: s.others });
      // The view to the shared screen, when it changed (ten times a second at most).
      if (controller && remote) {
        const v = viewInfo(views);
        const key = JSON.stringify(v);
        if (key !== viewSent) {
          viewSent = key;
          remote.sendView(v);
        }
      }
      if (views.mode === 'cutaway') sampleCutaway(s);
      // The control room ten times a second, its screens five.
      views.setDoors(s.sim.telemetry().doors);
      if (views.mode === 'control') controlFeed.sample(s, controlTick++ % 2 === 0);
      audio.update(audioInput(s, views.mode, view.cameraDepth() > 0, views.roomId()));
      lastUi = now;
    }
    perf.mark('ui');
    perf.end();
  }
  requestAnimationFrame(frame);
}
