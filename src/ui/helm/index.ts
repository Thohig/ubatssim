/**
 * The screen controls, always shown in a game. Every control submits
 * ordinary orders with source 'touch'; the keyboard gives
 * the same orders. What a control does follows who handles the system
 * (crew.ts): the crew holds targets, the player moves rudder and planes.
 *
 * Two levels. The base, always shown, is what the player wants; the crew
 * (conn.ts) chooses how:
 *  - Depth (left thumb): Yta, Periskop and Djup, and a vertical scale with
 *    the present depth, the target, periscope depth, the sea bed and the
 *    safety net's limit. Tap or drag the scale to choose a target (5 m
 *    steps); the order is sent on release. Djup goes back to the last deep
 *    target.
 *  - Course (right thumb): a compass band ±60° around the heading. Tap or
 *    drag to choose a course (5° steps), sent on release; "Mot bojen" steers
 *    for the scenario's buoy.
 *  - Speed (centre): an engine-order telegraph, full astern to full ahead.
 *    On phones it is a lever: tap or drag along it, sent on release. While
 *    the crew runs a speed of its own the readout over it says so.
 *  - The plan line over the telegraph: what the boat does now ("Går ned
 *    till 100 m."). A tap opens the details: Manöver (why, and the planes,
 *    rudder and shaft) and the panels Ballast, Trim, Fart and El.
 *  - The view buttons (views.ts) in a column at the right edge, in
 *    `viewDock`, on computers.
 *
 * Upright phones (compact.ts, `isPortrait`) show less at a time: a tab bar across the bottom (Styr, Karta,
 * Sonar, Vyer), over it three chips (Djup, Kurs, Fart: the reading and where it goes) and the plan line. A
 * tap on a chip opens that control as a sheet over the chips: the depth scale, tall, with Yta, Periskop and
 * Djup; the compass band; the telegraph as a grid, ahead over Stopp and astern. One sheet at a time, and a
 * tap on the chip again, on the picture, or Esc closes it (a drag on the picture turns the camera and leaves
 * it open). A drag on the tall depth scale is fine near where it began and ends, when it is long, at the depth
 * under the finger (`fineDepth`); a finger let go outside the telegraph's grid gives no order. Karta and Sonar
 * open the chart and the sonar in the same place, and Vyer the view buttons (the dock). The same elements as
 * elsewhere: style.css lays them out.
 *
 * Expert mode (`Controller.options.expert`, ☰ → Besättning) adds the hand
 * controls: an Auto/Hand switch per axis (a chip on phones), the stern-plane
 * and rudder gauges on Hand, and in the panels the buttons that take a
 * system over and "Ta över". Both phone and computer variants are in the
 * DOM everywhere; style.css picks.
 *
 * Next to a control the pointer lets go without an order, and Esc undoes a drag (drag.ts).
 *
 * The parts: mappings.ts (screen position ↔ depth, bearing, angle; pure,
 * exported for the tests), canvas.ts (drawing on 2D canvases), drag.ts
 * (tap or drag), panels.ts (the five panels) and this file, which builds the
 * controls and updates them.
 */
import type { BoatView } from '../../control/boatView';
import { CREW_NAME, CREW_NOUN, CREW_ROLE, HELM_MAX_DEPTH, LOCK_TEXT, MANOEUVRE_SYSTEMS, MAX_DIVE_DEPTH, PERISCOPE_DEPTH, TELEGRAPH } from '../../control/crew';
import { MANOEUVRE_NAME } from '../../control/conn';
import { LIMITS } from '../../control/parser';
import type { Telemetry } from '../../sim/simulation';
import { getLang, shown, tr } from '../../i18n/lang';
import { h } from '../dom';
import { submitPeriscopeDepth, submitSurface } from '../keyboard';
import { haptic, makeButton, type ScreenButton } from '../button';
import { PORTRAIT_QUERY, isCompact, isPortrait } from '../compact';
import { colors, drawCompassBand, drawDepthScale, drawGauge, observer, sizeOf, type Colors } from './canvas';
import { DepthForecast } from '../forecast';
import { bindDrag } from './drag';
import { DEG, angleText, bandBearing, bearing3, bearingTo, fineDepth, fmt, fractionToDepth, gaugeAngle, setText, setTitle, telegraphCell, telegraphGrid, telegraphIndex, timeText } from './mappings';
import { PANELS, PANEL_SYSTEM, PANEL_TITLE, createPanels, type Panel } from './panels';

export { BAND_HALF_WIDTH, FINE_BLEND, FINE_DEPTH, FINE_RANGE, bandBearing, bandFraction, depthToFraction, fineDepth, fractionToDepth, gaugeAngle, telegraphCell, telegraphGrid, telegraphIndex } from './mappings';

/** Periscope depth counts as the depth target up to this deep [m] (the Periskop button lit). */
const PERISCOPE_BAND = PERISCOPE_DEPTH + 3;
/** The Djup button's first target, before any deep target has been given [m]. */
const FIRST_DEEP = 50;
const KN = 3600 / 1852;
/** The gap between the telegraph grid's cells [px], as style.css has it. */
const GRID_GAP = 6;
/** A touch on the picture that moves at most this far [px] is a tap (it closes the sheet); further is a drag of the camera. */
const TAP_SLOP = 8;

/** What an upright phone shows over the chips: one axis's control, or the view buttons. */
export type Sheet = 'depth' | 'course' | 'speed' | 'views';
/** The tab bar's tabs (upright phones). */
type Tab = 'steer' | 'chart' | 'sonar' | 'views';
/** The chart and the sonar (navPanel.ts), which the tab bar opens. */
export interface HelmNav {
  mode(): 'chart' | 'sonar' | null;
  toggle(mode: 'chart' | 'sonar'): void;
}

export interface HelmContext {
  ctrl: BoatView;
  /** The scenario's buoy [north, east], if any. */
  waypoint: [number, number] | null;
}

/**
 * Builds the screen controls in `root`. `getCtx` returns null while no game
 * is running (presses are then ignored). Returns the update function, to
 * call with fresh telemetry ~10 times a second.
 */
/** Updates the screen controls (~10 times a second); `open` shows a panel (a tap on a screen in the control room). */
export type HelmUpdate = ((t: Telemetry, ctx: HelmContext) => void) & {
  open(p: Panel): void;
  close(): boolean;
  /** Upright phones: the sheet shown over the chips, or null; `setSheet` opens one or closes it. */
  sheet(): Sheet | null;
  setSheet(s: Sheet | null): void;
};

export function createHelm(
  root: HTMLElement,
  getCtx: () => HelmContext | null,
  viewDock: HTMLElement = h('div', { class: 'helm-views' }),
  nav?: HelmNav,
): HelmUpdate {
  const submit = (fn: (c: BoatView) => void) => {
    const ctx = getCtx();
    if (ctx) fn(ctx.ctrl);
  };
  const fire = (b: ScreenButton) => {
    const ctx = getCtx();
    if (ctx && b.order) ctx.ctrl.submit(b.order, 'touch');
    if (ctx && b.run) b.run(ctx.ctrl);
    b.action?.();
  };
  const button = (b: ScreenButton) => makeButton(b, fire);
  /** A button that acts once on press (no repeat), for panels and switches. */
  const tapButton = (label: string, title: string, run: (c: BoatView) => void, className = '') =>
    makeButton({ label, title, run, className: `helm-small ${className}` }, fire);
  let last: { t: Telemetry; ctx: HelmContext } | null = null;
  // The theme colours, read once: getComputedStyle forces a style recalculation.
  let palette: Colors | null = null;
  const pal = () => (palette ??= colors(root));
  const redraw = () => {
    if (last) update(last.t, last.ctx);
  };

  /**
   * The Auto/Hand switch of an axis: hands the axis to the crew or takes it
   * over. `chip` is the phone version: one button that shows the state and toggles it.
   */
  const axisSwitch = (axis: 'depth' | 'heading') => {
    const auto = tapButton('Auto', tr`${CREW_NAME[axis]}: besättningen håller målet`, (c) => c.submit({ kind: 'crew', system: axis, crew: true }, 'touch'), 'helm-seg');
    const hand = tapButton('Hand', tr`${CREW_NAME[axis]}: du styr ${axis === 'depth' ? tr`djuprodret` : tr`rodret`}`, (c) => c.submit({ kind: 'crew', system: axis, crew: false }, 'touch'), 'helm-seg');
    const el = h('div', { class: 'helm-switch', role: 'group', 'aria-label': tr`${CREW_NAME[axis]}: Auto eller Hand` }, auto, hand);
    const chip = tapButton('Auto', tr`${CREW_NAME[axis]}: växla mellan Auto och Hand`, (c) => c.submit({ kind: 'crew', system: axis, crew: !c.duty(axis) }, 'touch'), 'helm-chip');
    return {
      el,
      chip,
      update(c: BoatView) {
        const crew = c.duty(axis);
        const lock = c.options.locks[axis];
        auto.classList.toggle('on', crew);
        hand.classList.toggle('on', !crew);
        auto.disabled = lock === false;
        hand.disabled = lock === true;
        const note = lock === undefined ? '' : shown(LOCK_TEXT[axis][lock ? 0 : 1]);
        if (el.title !== note) el.title = note;
        setText(chip, crew ? 'Auto' : 'Hand');
        chip.classList.toggle('hand', !crew);
        chip.disabled = lock !== undefined;
      },
    };
  };

  // ---- Depth: target scale (Auto) or stern planes (Hand).
  const depthReadout = h('div', { class: 'helm-readout' });
  // The time left of a steady change of depth, over the scale's lower end (it takes no room of its own).
  const depthTime = h('div', { class: 'helm-depth-time' });
  const depthSwitch = axisSwitch('depth');
  const depthCanvas = h('canvas', { class: 'helm-depth-scale', 'aria-label': tr`Djupskala: tryck eller dra för att välja djup` });
  let depthPreview: number | null = null;
  /** Where on the scale the finger went down (a fraction), on upright phones: the drag from there is fine (`fineDepth`). */
  let depthFrom: number | null = null;
  const forecast = new DepthForecast();
  bindDrag(
    depthCanvas,
    // Not deeper than the safety net lets the order go: the preview showed 300 m, the crew went to 250.
    (_fx, fy) => {
      depthFrom ??= fy;
      const d = isPortrait() ? fineDepth(depthFrom, fy, sizeOf(depthCanvas).h) : fractionToDepth(fy);
      return Math.min(d, getCtx()?.ctrl.options.crew.safetyNet ? MAX_DIVE_DEPTH : HELM_MAX_DEPTH);
    },
    (v) => {
      depthPreview = v;
      redraw();
    },
    (depth) => submit((c) => c.submit({ kind: 'setDepth', depth }, 'touch')),
    { along: 'y', onStart: () => (depthFrom = null) },
  );
  // The deepest target the player gave last: Djup goes back there.
  let lastDeep: number | null = null;
  let deepOf: unknown = null;
  const surfaceBtn = button({ label: tr`Yta`, title: tr`Yta: besättningen går upp och blåser huvudballasten nära ytan`, className: 'helm-mode', run: (c) => submitSurface(c, 'touch') });
  const periscopeBtn = button({ label: tr`Periskop`, title: tr`Periskopdjup, ${PERISCOPE_DEPTH} m: i ytläge dyker besättningen dit`, className: 'helm-mode', run: (c) => submitPeriscopeDepth(c, 'touch') });
  const deepBtn = button({
    label: getLang() === 'en' ? 'Deep' : tr`Djup`, // "Depth" is the scale beside it
    title: tr`Djup: tillbaka till det senaste djupa djupmålet (välj ett annat på skalan)`,
    className: 'helm-mode',
    run: (c) => c.submit({ kind: 'setDepth', depth: lastDeep ?? Math.max(FIRST_DEEP, Math.round(c.sim.kinematics().depth / 5) * 5) }, 'touch'),
  });
  const modeBtns = [surfaceBtn, periscopeBtn, deepBtn] as const;
  const depthAutoBtns = h('div', { class: 'helm-depth-btns helm-modes', role: 'group', 'aria-label': tr`Djupläge` }, ...modeBtns);
  // A few pixels on a phone's scale are 5 m: these give exactly that, faster and faster while held.
  const stepBtns = h(
    'div',
    { class: 'helm-depth-steps', role: 'group', 'aria-label': tr`Ändra djupmålet` },
    button({ label: '▲ 5', title: tr`Djupmålet 5 m grundare`, order: { kind: 'adjustDepth', deltaMetres: -5 }, repeat: true, className: 'helm-step' }),
    button({ label: '▼ 5', title: tr`Djupmålet 5 m djupare`, order: { kind: 'adjustDepth', deltaMetres: 5 }, repeat: true, className: 'helm-step' }),
  );
  const planesGauge = h('canvas', { class: 'helm-depth-scale helm-planes', 'aria-label': tr`Djuproder: tryck eller dra för att lägga rodret` });
  let planesPreview: number | null = null;
  bindDrag(
    planesGauge,
    (_fx, fy) => gaugeAngle(fy, LIMITS.maxPlanes),
    (v) => {
      planesPreview = v;
      redraw();
    },
    (angle) => submit((c) => c.submit({ kind: 'planes', angle }, 'touch')),
    { along: 'y' },
  );
  const depthHandBtns = h(
    'div',
    { class: 'helm-depth-btns' },
    button({ label: tr`▲ Upp`, title: tr`Djuproder 5° upp`, order: { kind: 'planes', angle: -5, relative: true }, repeat: true }),
    button({ label: tr`▼ Ned`, title: tr`Djuproder 5° ned`, order: { kind: 'planes', angle: 5, relative: true }, repeat: true }),
    button({ label: tr`Noll`, title: tr`Djuproder noll`, order: { kind: 'planes', angle: 0 }, className: 'helm-small' }),
  );
  // The scale or the plane gauge, and beside it the depth modes (expert mode: the Auto/Hand switch over them).
  depthSwitch.el.classList.add('vertical');
  const depthGroup = h(
    'div',
    { class: 'helm-group helm-depth' },
    h('div', { class: 'helm-head' }, h('span', { class: 'touch-label' }, tr`Djup`), depthReadout, depthSwitch.chip),
    h('div', { class: 'helm-depth-row' }, h('div', { class: 'helm-depth-box' }, depthCanvas, depthTime), planesGauge, h('div', { class: 'helm-depth-side' }, depthSwitch.el, depthAutoBtns, stepBtns, depthHandBtns)),
  );

  // ---- Course: compass band (Auto) or rudder (Hand).
  const courseReadout = h('div', { class: 'helm-readout' });
  const courseSwitch = axisSwitch('heading');
  const band = h('canvas', { class: 'helm-band', 'aria-label': tr`Kompass: tryck eller dra för att välja kurs` });
  let bandCentre = 0;
  let coursePreview: number | null = null;
  bindDrag(
    band,
    (fx) => bandBearing(fx, bandCentre),
    (v) => {
      coursePreview = v;
      redraw();
    },
    (heading) => submit((c) => c.submit({ kind: 'setHeading', heading }, 'touch')),
    // Freeze the band while the finger is down, so the target does not slide as the boat turns.
    {
      onStart: () => {
        if (last) bandCentre = last.t.heading * DEG;
      },
    },
  );
  const buoyBtn = button({
    label: tr`Mot bojen`,
    title: tr`Styr mot den gula bojen`,
    className: 'helm-small helm-buoy',
    run: (c) => {
      const ctx = getCtx();
      if (!ctx?.waypoint) return;
      c.submit({ kind: 'setHeading', heading: Math.round(bearingTo(c.sim.telemetry(), ctx.waypoint)) % 360 }, 'touch');
    },
  });
  const courseAuto = h('div', { class: 'touch-row helm-band-row' }, band);
  const rudderGauge = h('canvas', { class: 'helm-band helm-rudder', 'aria-label': tr`Roder: tryck eller dra för att lägga rodret` });
  let rudderPreview: number | null = null;
  bindDrag(
    rudderGauge,
    (fx) => gaugeAngle(fx, LIMITS.maxRudder),
    (v) => {
      rudderPreview = v;
      redraw();
    },
    (angle) => submit((c) => c.submit({ kind: 'rudder', angle }, 'touch')),
  );
  const courseHand = h(
    'div',
    { class: 'touch-row helm-band-row' },
    button({ label: tr`◀ BB`, title: tr`Roder 5° babord`, order: { kind: 'rudder', angle: -5, relative: true }, repeat: true }),
    rudderGauge,
    button({ label: tr`SB ▶`, title: tr`Roder 5° styrbord`, order: { kind: 'rudder', angle: 5, relative: true }, repeat: true }),
  );
  const midBtn = button({ label: tr`Mitt`, title: tr`Roder midskepps`, order: { kind: 'rudder', angle: 0 }, className: 'helm-small' });
  const courseBtns = h('div', { class: 'touch-row helm-course-btns' }, buoyBtn, midBtn);
  const courseGroup = h(
    'div',
    { class: 'helm-group helm-course' },
    h('div', { class: 'helm-head' }, h('span', { class: 'touch-label' }, tr`Kurs`), courseReadout, courseSwitch.chip, courseSwitch.el),
    courseAuto,
    courseHand,
    courseBtns,
  );

  // ---- Telegraph.
  const speedReadout = h('div', { class: 'helm-readout' });
  const bells = TELEGRAPH.map((b) => {
    const el = button({ label: shown(b.label), title: shown(b.name), order: { kind: 'setSpeed', knots: b.knots }, className: `helm-bell${b.knots < 0 ? ' astern' : b.knots === 0 ? ' stop' : ''}` });
    return { bell: b, el };
  });
  // Upright phones: a grid, ahead over Stopp and astern (style.css places each bell by --row and --col), with the speed under the name.
  const grid = telegraphGrid();
  bells.forEach((b, i) => {
    const cell = grid.cells[i]!;
    b.el.style.setProperty('--row', String(cell.row + 1));
    b.el.style.setProperty('--col', String(cell.col + 1));
    if (b.bell.knots !== 0) b.el.append(h('small', { class: 'helm-bell-kn' }, b.bell.knots < 0 ? tr`back ${fmt(-b.bell.knots)} kn` : `${fmt(b.bell.knots)} kn`));
  });
  const bellRow = h('div', { class: 'touch-row helm-bells', 'aria-label': tr`Maskintelegraf: tryck eller dra för att välja fart` }, ...bells.map((b) => b.el));
  bellRow.style.setProperty('--cols', String(grid.cols));
  // Phones: the row is a lever. The bells do not take the pointer there (style.css), so tap or drag the row.
  let bellPreview: number | null = null;
  /** The grid's position under the finger last (upright phones): the gaps between the cells belong to none, and keep it. */
  let bellAt: number | null = null;
  const pickCell = (fx: number, fy: number): number | null => {
    // Let go outside the grid, the finger gives no order: Full back lies next to the chips.
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return (bellAt = null);
    const { w, h: hgt } = sizeOf(bellRow);
    const i = telegraphCell(fx, fy, w > 0 ? GRID_GAP / w : 0, hgt > 0 ? GRID_GAP / hgt : 0);
    if (i !== null) bellAt = i;
    return bellAt;
  };
  bindDrag(
    bellRow,
    (fx, fy) => (isPortrait() ? pickCell(fx, fy) : telegraphIndex(fx)),
    (i) => {
      if (i !== null && i !== bellPreview) haptic();
      bellPreview = i;
      bells.forEach((b, k) => b.el.classList.toggle('preview', k === i));
    },
    (i) => submit((c) => c.submit({ kind: 'setSpeed', knots: TELEGRAPH[i]!.knots }, 'touch')),
    { enabled: isCompact, onStart: () => (bellAt = null) },
  );
  // While the crew runs its own speed for a while (rising, giving the planes way) the bells dim but still take
  // orders, the readout says why, and the telegraph is back at the ordered bell when it ends.
  const telegraph = h(
    'div',
    { class: 'helm-group helm-telegraph' },
    // The ordered speed, only on phones between two bells or while the crew runs its own (style.css): the instruments show it otherwise.
    h('div', { class: 'helm-telegraph-head' }, speedReadout),
    h('div', { class: 'helm-telegraph-row' }, bellRow),
  );

  // ---- The plan line: what the boat does now; a tap opens the details.
  let open: Panel | null = null;
  /** The panel the plan line opens: the one last shown. */
  let lastPanel: Panel = 'manoeuvre';
  const planName = h('span', { class: 'helm-plan-name' });
  const planText = h('span', { class: 'helm-plan-text' });
  const planMore = h('span', { class: 'helm-plan-more', 'aria-hidden': 'true' }, '▸');
  const planBtn = h('button', { type: 'button', class: 'helm-plan', 'aria-expanded': 'false', title: tr`Vad besättningen gör: tryck för detaljer, ballast, trim, fart och el` }, planName, planText, planMore);
  planBtn.addEventListener('click', () => toggle(open ? null : lastPanel));
  const actions = h('div', { class: 'helm-actions' }, planBtn);

  // ---- Panels.
  const tabs = PANELS.map((p) => {
    const el = h('button', { type: 'button', class: 'helm-tab', role: 'tab', 'aria-selected': 'false' }, shown(PANEL_TITLE[p]));
    el.addEventListener('click', () => {
      if (open !== p) toggle(p);
    });
    return { p, el };
  });
  const panelOwner = h('b', { class: 'helm-panel-owner' });
  const panelRoleText = h('span');
  const panelRole = h('span', { class: 'helm-panel-role' }, panelOwner, ' ', panelRoleText);
  const panelToggle = tapButton('', '', (c) => {
    const sys = open ? PANEL_SYSTEM[open] : null;
    if (sys) c.submit({ kind: 'crew', system: sys, crew: !c.duty(sys) }, 'touch');
  });
  const closeBtn = h('button', { type: 'button', class: 'helm-panel-close', 'aria-label': tr`Stäng` }, '✕');
  closeBtn.addEventListener('click', () => toggle(null));
  const panels = createPanels(tapButton);
  const panelCrew = h('div', { class: 'helm-panel-crew' }, panelRole, panelToggle);
  const panelEl = h(
    'div',
    { class: 'helm-panel panel', hidden: true },
    h('div', { class: 'helm-panel-head' }, h('div', { class: 'helm-tabs', role: 'tablist' }, ...tabs.map((x) => x.el)), closeBtn),
    panelCrew,
    ...Object.values(panels).map((x) => x.el),
  );

  function toggle(p: Panel | null): void {
    open = open === p ? null : p;
    if (open) lastPanel = open;
    // One thing at a time over the controls on an upright phone: the panel takes the sheet's and the chart's place.
    if (open && sheet !== null) setSheet(null);
    if (open && isPortrait() && nav?.mode()) nav.toggle(nav.mode()!);
    panelEl.hidden = open === null;
    for (const x of tabs) {
      x.el.classList.toggle('on', x.p === open);
      x.el.setAttribute('aria-selected', String(x.p === open));
    }
    planBtn.classList.toggle('open', open !== null);
    planBtn.setAttribute('aria-expanded', String(open !== null));
    setText(planMore, open ? '▾' : '▸');
    for (const [k, x] of Object.entries(panels)) x.el.hidden = k !== open;
    redraw();
  }

  // ---- Upright phones: the chips, the sheet over them and the tab bar.
  let sheet: Sheet | null = null;
  const chip = (axis: 'depth' | 'course' | 'speed', label: string, title: string) => {
    const note = h('span', { class: 'helm-axis-note' });
    const value = h('span', { class: 'helm-axis-value' });
    const target = h('span', { class: 'helm-axis-target' });
    const el = h('button', { type: 'button', class: 'helm-axis', 'data-axis': axis, 'aria-expanded': 'false', title, 'aria-label': title }, h('span', { class: 'helm-axis-head' }, h('span', { class: 'helm-axis-label' }, label), note), value, target);
    el.addEventListener('click', () => setSheet(sheet === axis ? null : axis));
    return { axis, el, note, value, target };
  };
  const chips = {
    depth: chip('depth', tr`Djup`, tr`Djup: visa eller dölj djupskalan`),
    course: chip('course', tr`Kurs`, tr`Kurs: visa eller dölj kompassen`),
    speed: chip('speed', tr`Fart`, tr`Fart: visa eller dölj maskintelegrafen`),
  };
  const axes = h('div', { class: 'helm-axes', role: 'group', 'aria-label': tr`Djup, kurs och fart` }, chips.depth.el, chips.course.el, chips.speed.el);
  depthGroup.dataset.axis = 'depth';
  courseGroup.dataset.axis = 'course';
  telegraph.dataset.axis = 'speed';
  for (const g of [depthGroup, courseGroup, telegraph]) g.classList.add('helm-sheet');
  const tab = (id: Tab, label: string) => {
    const el = h('button', { type: 'button', class: 'tabbar-tab', role: 'tab', 'data-tab': id, 'aria-selected': 'false' }, label);
    el.addEventListener('click', () => pickTab(id));
    return { id, el };
  };
  const tabBtns = [tab('steer', tr`Styr`), tab('chart', tr`Karta`), tab('sonar', tr`Sonar`), tab('views', tr`Vyer`)];
  const tabBar = h('div', { class: 'tabbar', role: 'tablist', 'aria-label': tr`Styrning, sjökort, sonar och vyer` }, ...tabBtns.map((x) => x.el));
  let tabShown: Tab | null = null;
  /** The lit tab: the chart or the sonar while it is open, Vyer with its sheet, else Styr. */
  function syncTabs(): void {
    const now: Tab = nav?.mode() ?? (sheet === 'views' ? 'views' : 'steer');
    if (now === tabShown) return;
    tabShown = now;
    for (const x of tabBtns) {
      x.el.classList.toggle('on', x.id === now);
      x.el.setAttribute('aria-selected', String(x.id === now));
    }
  }
  function setSheet(s: Sheet | null): void {
    if (s !== null) {
      if (open) toggle(null);
      if (nav?.mode()) nav.toggle(nav.mode()!);
    }
    sheet = s;
    root.dataset.sheet = s ?? '';
    for (const x of Object.values(chips)) {
      x.el.classList.toggle('open', x.axis === s);
      x.el.setAttribute('aria-expanded', String(x.axis === s));
    }
    syncTabs();
    redraw();
  }
  function pickTab(id: Tab): void {
    if (id === 'steer') {
      // Back to the controls: the chart, the sonar and the view buttons fold.
      if (nav?.mode()) nav.toggle(nav.mode()!);
      if (sheet === 'views') setSheet(null);
    } else if (id === 'views') setSheet(sheet === 'views' ? null : 'views');
    else if (nav) {
      if (nav.mode() !== id) {
        setSheet(null);
        if (open) toggle(null);
      }
      nav.toggle(id);
    }
    syncTabs();
  }
  syncTabs();
  // A tap on the picture closes the sheet (the 3D view lies in #app, under the controls). A drag there does not:
  // it turns the camera or the periscope, and on the shared screen's desk the picture is the camera's control.
  let tapFrom: { x: number; y: number } | null = null;
  document.addEventListener('pointerdown', (e) => {
    tapFrom = sheet !== null && isPortrait() && e.target instanceof Element && e.target.closest('#app') ? { x: e.clientX, y: e.clientY } : null;
  });
  document.addEventListener('pointerup', (e) => {
    const from = tapFrom;
    tapFrom = null;
    if (from && sheet !== null && Math.hypot(e.clientX - from.x, e.clientY - from.y) <= TAP_SLOP) setSheet(null);
  });
  document.addEventListener('pointercancel', () => (tapFrom = null));
  // Turned on its side there are no sheets: nothing stays open unseen (Esc would close it first).
  try {
    window.matchMedia?.(PORTRAIT_QUERY).addEventListener?.('change', () => setSheet(null));
  } catch {
    // No media queries (tests).
  }

  const centre = h('div', { class: 'helm-centre' }, actions, telegraph);
  viewDock.classList.add('helm-views');
  root.replaceChildren(depthGroup, centre, viewDock, courseGroup, axes, tabBar, panelEl);
  for (const c of [depthCanvas, band, planesGauge, rudderGauge, bellRow]) observer?.observe(c);

  function update(t: Telemetry, ctx: HelmContext): void {
    last = { t, ctx };
    const c = ctx.ctrl;
    const depth = t.depth;
    const heading = t.heading * DEG;
    const depthAutoOn = c.ap.depth;
    const headingAutoOn = c.ap.heading;
    const expert = c.options.expert;

    // Auto/Hand (expert mode only): which body each group shows.
    depthSwitch.update(c);
    courseSwitch.update(c);
    depthSwitch.el.hidden = !expert;
    courseSwitch.el.hidden = !expert;
    depthSwitch.chip.hidden = !expert;
    courseSwitch.chip.hidden = !expert;
    root.classList.toggle('expert', expert);
    // A new boat (after a lost one, or a new environment) starts from "first 50 m" again.
    if (c !== deepOf) {
      deepOf = c;
      lastDeep = null;
    }
    if (depthAutoOn && c.setpoints.depth > PERISCOPE_BAND) lastDeep = c.setpoints.depth;
    const sp = c.setpoints.depth;
    const lit = !depthAutoOn ? -1 : sp < 5 ? 0 : sp <= PERISCOPE_BAND ? 1 : 2;
    modeBtns.forEach((b, i) => {
      b.classList.toggle('on', i === lit);
      b.setAttribute('aria-pressed', String(i === lit));
    });
    depthCanvas.hidden = !depthAutoOn;
    depthAutoBtns.hidden = !depthAutoOn;
    stepBtns.hidden = !depthAutoOn;
    planesGauge.hidden = depthAutoOn;
    depthHandBtns.hidden = depthAutoOn;
    courseAuto.hidden = !headingAutoOn;
    courseHand.hidden = headingAutoOn;
    midBtn.hidden = headingAutoOn;
    buoyBtn.hidden = !headingAutoOn || ctx.waypoint === null;
    courseBtns.hidden = buoyBtn.hidden && midBtn.hidden;

    // Readouts.
    const depthTarget = depthPreview ?? (depthAutoOn ? (c.surfaceHold ? 0 : c.setpoints.depth) : null);
    forecast.add(t.t, t.depthRate);
    // Where the crew takes the boat now: on the way up from the deep first to 35 m, where it listens.
    const goal = depthAutoOn ? (c.surfaceHold ? null : c.depthGoal) : null;
    const left = depthPreview === null && goal !== null && Math.abs(goal - c.setpoints.depth) < 1 ? forecast.timeLeft(depth, goal) : null;
    setText(depthTime, left === null ? '' : timeText(left));
    setTitle(depthTime, left === null ? '' : tr`Ungefärlig tid kvar till djupmålet`);
    const planesCmd = planesPreview ?? Math.round(t.sternPlanesCmd * DEG);
    setText(
      depthReadout,
      depthAutoOn
        ? `${Math.round(depth)} m${depthTarget !== null ? ` → ${depthTarget === 0 && depthPreview === null ? tr`yta` : `${depthTarget} m`}` : ''}${c.hovering ? tr` · svävar` : ''}`
        : `${Math.round(depth)} m · ${angleText(planesCmd, tr`ned`, tr`upp`)}`,
    );
    const courseTarget = coursePreview ?? (headingAutoOn ? c.setpoints.heading : null);
    const rudderCmd = rudderPreview ?? Math.round(t.rudderCmd * DEG);
    setText(
      courseReadout,
      headingAutoOn
        ? `${bearing3(heading)}°${courseTarget !== null ? ` → ${bearing3(courseTarget)}°` : ''}`
        : `${bearing3(heading)}° · ${angleText(rudderCmd, tr`SB`, tr`BB`)}`,
    );
    const order = c.ap.speed ? c.setpoints.speed : null;
    const bell = order === null ? null : TELEGRAPH.find((b) => Math.abs(b.knots - order) < 0.01);
    const crew = c.crewSpeed();
    setText(
      speedReadout,
      crew
        ? `${fmt(crew.knots)} kn · ${shown(crew.reason)}`
        : order === null
          ? tr`Varv ${Math.round(t.rpsCmd * 60)}`
          : bell
            ? shown(bell.name)
            : order < 0
              ? `${tr`Back`} ${fmt(-order)} kn`
              : `${fmt(order)} kn`,
    );
    telegraph.classList.toggle('crew', !!crew);

    // The chips (upright phones): the reading, large, and under it where it goes. While the finger is down, its value.
    setText(chips.depth.value, `${Math.round(depth)} m`);
    setText(chips.depth.target, depthAutoOn ? (depthTarget === null ? '' : `→ ${depthTarget === 0 && depthPreview === null ? tr`yta` : `${depthTarget} m`}`) : `Hand ${angleText(planesCmd, tr`ned`, tr`upp`)}`);
    setText(chips.depth.note, left === null ? '' : timeText(left));
    chips.depth.el.classList.toggle('hand', !depthAutoOn);
    chips.depth.el.classList.toggle('preview', depthPreview !== null || planesPreview !== null);
    setText(chips.course.value, `${bearing3(heading)}°`);
    setText(chips.course.target, headingAutoOn ? (courseTarget === null ? '' : `→ ${bearing3(courseTarget)}°`) : `Hand ${angleText(rudderCmd, tr`SB`, tr`BB`)}`);
    chips.course.el.classList.toggle('hand', !headingAutoOn);
    chips.course.el.classList.toggle('preview', coursePreview !== null || rudderPreview !== null);
    const kn = t.u * KN;
    setText(chips.speed.value, `${kn < -0.05 ? '−' : ''}${fmt(Math.abs(kn) < 0.05 ? 0 : Math.abs(kn))} kn`);
    const lever = bellPreview === null ? null : TELEGRAPH[bellPreview]!;
    setText(
      chips.speed.target,
      lever
        ? `→ ${shown(lever.name)}`
        : crew
          ? shown(crew.reason)
          : order === null
            ? tr`Varv ${Math.round(t.rpsCmd * 60)}`
            : `→ ${bell ? shown(bell.name) : order < 0 ? `${tr`Back`} ${fmt(-order)} kn` : `${fmt(order)} kn`}`,
    );
    setText(chips.speed.note, crew && !lever ? `${fmt(crew.knots)} kn` : '');
    chips.speed.el.classList.toggle('crew', !!crew && !lever);
    chips.speed.el.classList.toggle('hand', order === null);
    chips.speed.el.classList.toggle('preview', lever !== null);
    setTitle(chips.speed.target, crew ? tr`Besättningen kör ${fmt(crew.knots)} knop (${crew.reason}). Telegrafen går tillbaka när den är klar, och en ny order gäller direkt.` : '');
    // The chart or the sonar opened from elsewhere (K, H, a screen in the control room) takes the sheet's and the panel's place.
    if (nav?.mode() && isPortrait()) {
      if (sheet !== null) setSheet(null);
      if (open) toggle(null);
    }
    syncTabs();
    setTitle(speedReadout, crew ? tr`Besättningen kör ${fmt(crew.knots)} knop (${crew.reason}). Telegrafen går tillbaka när den är klar, och en ny order gäller direkt.` : '');

    // Telegraph: the ordered bell lit; a speed between two bells marks both neighbours.
    const above = order === null || bell ? undefined : TELEGRAPH.find((x) => x.knots > order)?.knots;
    const below = order === null || bell ? undefined : [...TELEGRAPH].reverse().find((x) => x.knots < order)?.knots;
    telegraph.classList.toggle('exact', !!bell);
    for (const b of bells) {
      const on = order !== null && Math.abs(b.bell.knots - order) < 0.01;
      b.el.classList.toggle('on', on);
      b.el.classList.toggle('near', b.bell.knots === above || b.bell.knots === below);
      b.el.setAttribute('aria-pressed', String(on));
    }

    // The plan line.
    const plan = c.conn.plan();
    setText(planName, shown(MANOEUVRE_NAME[plan.mode]));
    setText(planText, shown(plan.text));
    planBtn.classList.toggle('hand', plan.mode === 'hand');

    // Panel buttons are marked while the player handles that system.
    const self = (p: Panel) => {
      const sys = PANEL_SYSTEM[p];
      return sys ? !c.duty(sys) : (['depth', 'heading', 'speed'] as const).some((a) => !c.ap[a]);
    };
    for (const x of tabs) x.el.classList.toggle('self', self(x.p));
    planBtn.classList.toggle('self', PANELS.some(self));
    panelEl.classList.toggle('expert', expert);
    if (open) {
      const sys = PANEL_SYSTEM[open];
      panelCrew.hidden = sys === null;
      if (sys) {
        const crew = c.duty(sys);
        const lock = c.options.locks[sys];
        // Who handles it first, then what that means (a locked system: why it cannot change).
        setText(panelOwner, crew ? tr`Besättningen sköter ${CREW_NOUN[sys]}.` : tr`Du sköter ${CREW_NOUN[sys]}.`);
        setText(panelRoleText, shown(lock === undefined ? CREW_ROLE[sys][crew ? 0 : 1] : LOCK_TEXT[sys][lock ? 0 : 1]));
        setText(panelToggle, crew ? tr`Ta över` : tr`Lämna till besättningen`);
        setTitle(panelToggle, crew ? tr`Du tar över: ${shown(CREW_NAME[sys]).toLowerCase()}` : tr`Besättningen tar över: ${shown(CREW_NAME[sys]).toLowerCase()}`);
        // Outside expert mode the manoeuvre is the crew's: no Ta över (it would be refused).
        panelToggle.hidden = lock !== undefined || (!expert && crew && MANOEUVRE_SYSTEMS.includes(sys));
      }
      panels[open].update(t, c);
    }

    if (coursePreview === null) bandCentre = heading;
    const col = pal();
    if (depthAutoOn) {
      const limit = c.options.crew.safetyNet ? c.assist.depthLimit() : HELM_MAX_DEPTH;
      drawDepthScale(depthCanvas, t, depthTarget, depthPreview !== null, limit, forecast.ahead(depth, goal), col);
    } else drawGauge(planesGauge, true, planesCmd, t.sternPlanes * DEG, LIMITS.maxPlanes, planesPreview !== null, col);
    if (headingAutoOn) drawCompassBand(band, t, heading, bandCentre, courseTarget, coursePreview !== null, ctx.waypoint, col);
    else drawGauge(rudderGauge, false, rudderCmd, t.rudder * DEG, LIMITS.maxRudder, rudderPreview !== null, col);
  }

  return Object.assign(update, {
    open(p: Panel) {
      if (open !== p) toggle(p);
    },
    /** Closes the open sheet or panel (Esc); false when none was open. */
    close(): boolean {
      if (sheet !== null && isPortrait()) {
        setSheet(null);
        return true;
      }
      if (open === null) return false;
      toggle(null);
      return true;
    },
    sheet: () => sheet,
    setSheet,
  });
}
