// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Controller, SPEED_DUTY } from '../src/control/controller';
import { LOCK_TEXT, PERISCOPE_DEPTH, TELEGRAPH, telegraphStep } from '../src/control/crew';
import { LIMITS } from '../src/control/parser';
import { Simulation, type InitialConditions } from '../src/sim/simulation';
import { BAND_HALF_WIDTH, FINE_BLEND, FINE_DEPTH, FINE_RANGE, bandBearing, bandFraction, createHelm, depthToFraction, fineDepth, fractionToDepth, gaugeAngle, telegraphCell, telegraphGrid, telegraphIndex, type HelmContext, type HelmNav } from '../src/ui/helm';
import { bindLog, bindLogToggle, lineLife, LIVE_LINES } from '../src/ui/log';
import { statusFields } from '../src/ui/statusBar';
import { bindKeyboard } from '../src/ui/keyboard';
import { repeatDelay, REPEAT_FASTEST, REPEAT_FIRST } from '../src/ui/button';
import { PERISCOPE_BUTTON_DEPTH, ViewState, bindViewButtons } from '../src/ui/views';

const KN = 1852 / 3600;

/** A game as it starts: the crew handles everything. */
function crewGame(initial: InitialConditions = { depth: 30, designTrim: true }) {
  const c = new Controller(new Simulation(initial));
  c.crewTakesAll();
  return c;
}

/** A helm bound to a controller, with its root, the update function and a way to refresh it. */
function helm(c: Controller, waypoint: [number, number] | null = null, nav?: HelmNav) {
  const root = document.createElement('div');
  document.body.append(root);
  const ctx: HelmContext = { ctrl: c, waypoint };
  const update = createHelm(root, () => ctx, undefined, nav);
  const refresh = () => update(c.sim.telemetry(), ctx);
  refresh();
  return { root, refresh, update };
}

/** Pointer events at a fraction of an element's box (the box is stubbed: happy-dom has no layout). */
function drag(el: Element, from: [number, number], ...path: [number, number][]) {
  const to = path[path.length - 1]!;
  el.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 200, right: 100, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });
  const ev = (type: string, [fx, fy]: [number, number]) => el.dispatchEvent(new MouseEvent(type, { clientX: fx * 100, clientY: fy * 200, bubbles: true }));
  ev('pointerdown', from);
  for (const p of path) ev('pointermove', p);
  ev('pointerup', to);
}

const press = (el: Element) => {
  el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
  el.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
};
const byTitle = (root: Element, title: string) => root.querySelector<HTMLButtonElement>(`button[title="${title}"]`)!;
const tabOf = (root: Element, name: string) => [...root.querySelectorAll<HTMLButtonElement>('.helm-tab')].find((t) => t.textContent === name)!;
/** Opens a panel as the player does: the plan line, then its tab. Returns the tab. */
const openPanel = (root: Element, name: string) => {
  if (root.querySelector<HTMLElement>('.helm-panel')!.hidden) root.querySelector<HTMLButtonElement>('.helm-plan')!.click();
  const tab = tabOf(root, name);
  if (!tab.classList.contains('on')) tab.click();
  return tab;
};

describe('telegraph', () => {
  it('runs from full astern to full ahead, within the speed limits', () => {
    const knots = TELEGRAPH.map((b) => b.knots);
    expect(knots).toEqual([...knots].sort((a, b) => a - b));
    expect(knots[0]).toBe(LIMITS.minSpeed);
    expect(knots).toContain(0);
    expect(Math.max(...knots)).toBeLessThanOrEqual(LIMITS.maxSpeed);
  });

  it('steps one position, also from a speed between two positions', () => {
    expect(telegraphStep(0, 1)).toBe(4);
    expect(telegraphStep(0, -1)).toBe(-2);
    expect(telegraphStep(3, -1)).toBe(0);
    expect(telegraphStep(3, 1)).toBe(4);
    expect(telegraphStep(19, 1)).toBe(19);
    expect(telegraphStep(12, 1)).toBe(19);
    expect(telegraphStep(-7, -1)).toBe(-7);
    expect(telegraphStep(20, -1)).toBe(19);
  });
});

describe('helm mappings', () => {
  it('the depth scale is a square root: shallow water gets room, and taps snap to 5 m or periscope depth', () => {
    expect(depthToFraction(0)).toBe(0);
    expect(depthToFraction(300)).toBe(1);
    expect(depthToFraction(25)).toBeGreaterThan(0.25);
    for (const d of [0, 5, 30, 50, 120, 300]) expect(fractionToDepth(depthToFraction(d))).toBe(d);
    expect(fractionToDepth(depthToFraction(12))).toBe(PERISCOPE_DEPTH);
    expect(fractionToDepth(-1)).toBe(0);
    expect(fractionToDepth(2)).toBe(300);
  });

  it('the compass band spans ±60° around the heading, in 5° steps, across north', () => {
    expect(bandBearing(0.5, 90)).toBe(90);
    expect(bandBearing(1, 90)).toBe(90 + BAND_HALF_WIDTH);
    expect(bandBearing(0, 10)).toBe(310);
    expect(bandBearing(0.54, 0)).toBe(5);
    expect(bandBearing(0.52, 0)).toBe(0);
    expect(bandFraction(350, 10)).toBeCloseTo(0.5 - 20 / 120, 9);
    expect(bandFraction(200, 10)).toBeNull();
  });

  it('a held button repeats faster and faster, down to a floor', () => {
    expect(repeatDelay(0)).toBe(REPEAT_FIRST);
    expect(repeatDelay(3)).toBeLessThan(repeatDelay(1));
    expect(repeatDelay(50)).toBe(REPEAT_FASTEST);
  });
});

describe('screen controls with the crew', () => {
  // Surfaced, as in the Swift port: submerged the crew holds 3 knots astern (CONN.asternSubmerged).
  it('the telegraph orders a speed and lights its position', () => {
    const c = crewGame({ designTrim: true });
    const { root, refresh } = helm(c);
    press(byTitle(root, 'Halv back'));
    c.step();
    expect(c.setpoints.speed).toBe(-4);
    expect(c.ap.speed).toBe(true);
    refresh();
    expect(root.querySelector('.helm-bell.on')?.getAttribute('title')).toBe('Halv back');
    expect(root.textContent).toMatch(/Halv back/);
  });

  it('marks both neighbours when the ordered speed lies between two positions', () => {
    const c = crewGame();
    const { root, refresh } = helm(c);
    c.submit({ kind: 'setSpeed', knots: 6 }, 'keyboard');
    c.step();
    refresh();
    expect(root.querySelector('.helm-bell.on')).toBeNull();
    expect([...root.querySelectorAll('.helm-bell.near')].map((b) => b.getAttribute('title'))).toEqual(['Sakta fram', 'Halv fram']);
  });

  it('while the crew runs its own speed the bells dim, the readout says why, and the telegraph goes back to the ordered bell', () => {
    const c = crewGame({ depth: 60, designTrim: true });
    const { root, refresh } = helm(c);
    const tele = root.querySelector('.helm-telegraph')!;
    const lamp = root.querySelector('.helm-telegraph .helm-readout')!;
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.submit({ kind: 'setDepth', depth: PERISCOPE_DEPTH }, 'touch');
    c.step();
    expect(c.ascent.phase).toBe('rise');
    refresh();
    expect(c.crewSpeed()).toEqual({ knots: 8, reason: 'stiger' });
    expect(tele.classList.contains('crew')).toBe(true);
    expect(tele.classList.contains('crew')).toBe(true);
    expect(lamp.getAttribute('title')).toMatch(/8 knop \(stiger\)/);
    // The ordered bell keeps its place (an outline): that is where the telegraph goes back.
    expect(root.querySelector('.helm-bell.on')?.getAttribute('title')).toBe('Stopp');
    expect(c.setpoints.speed).toBe(0);
    expect(root.querySelector('.helm-telegraph-head')!.textContent).toBe('8 kn · stiger');

    // Done rising: back to the ordered bell, nothing dimmed.
    c.ascent.phase = null;
    refresh();
    expect(c.crewSpeed()).toBeNull();
    expect(tele.classList.contains('crew')).toBe(false);
    expect(lamp.getAttribute('title')).toBe('');
    expect(root.querySelector('.helm-bell.on')?.getAttribute('title')).toBe('Stopp');

    // The planes need way: at least 4 knots over an ordered Stopp.
    c.conn.depthBoost = true;
    refresh();
    expect(c.crewSpeed()).toEqual({ knots: 4, reason: 'för djuprodren' });
    expect(tele.classList.contains('crew')).toBe(true);
    c.conn.depthBoost = false;
  });

  it('a dimmed bell still takes an order, and it holds at once', () => {
    const c = crewGame({ depth: 60, designTrim: true });
    const { root, refresh } = helm(c);
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.submit({ kind: 'setDepth', depth: PERISCOPE_DEPTH }, 'touch');
    c.step();
    refresh();
    expect(root.querySelector('.helm-telegraph')!.classList.contains('crew')).toBe(true);
    press(byTitle(root, 'Marschfart'));
    c.step();
    refresh();
    expect(c.setpoints.speed).toBe(12);
    expect(c.crewSpeed()).toBeNull();
    expect(root.querySelector('.helm-telegraph')!.classList.contains('crew')).toBe(false);
    expect(root.querySelector('.helm-bell.on')?.getAttribute('title')).toBe('Marschfart');
  });

  it('dragging on the depth scale orders the depth under the finger on release', () => {
    const c = crewGame();
    const { root } = helm(c);
    const scale = root.querySelector('.helm-depth-scale')!;
    drag(scale, [0.5, 0.1], [0.5, depthToFraction(80)]);
    c.step();
    expect(c.setpoints.depth).toBe(80);
    // Stopped, the crew also says it hovers there (hover.ts).
    expect(c.log.map((e) => e.text)).toContain('Djup 80, ja');
  });

  it('a cancelled drag orders nothing', () => {
    const c = crewGame();
    const { root } = helm(c);
    const scale = root.querySelector('.helm-depth-scale')!;
    const before = c.log.length;
    scale.dispatchEvent(new MouseEvent('pointerdown', { clientX: 50, clientY: 150 }));
    scale.dispatchEvent(new MouseEvent('pointercancel'));
    c.step();
    expect(c.log.length).toBe(before);
  });

  it('a tap on the compass band orders that course', () => {
    const c = crewGame({ depth: 30, designTrim: true, heading: (90 * Math.PI) / 180 });
    const { root } = helm(c);
    drag(root.querySelector('.helm-band')!, [0.75, 0.5], [0.75, 0.5]);
    c.step();
    expect(c.setpoints.heading).toBe(120);
  });

  it('"Mot bojen" shows only with a buoy and steers for it', () => {
    const c = crewGame({ depth: 30, designTrim: true });
    expect(byTitle(helm(c).root, 'Styr mot den gula bojen').hidden).toBe(true);
    const { root } = helm(c, [0, 1000]); // due east
    const buoy = byTitle(root, 'Styr mot den gula bojen');
    expect(buoy.hidden).toBe(false);
    press(buoy);
    c.step();
    expect(c.setpoints.heading).toBe(90);
  });

  it('Yta, Periskop and Djup: the lit one follows the depth target', () => {
    const surfaced = crewGame({});
    const r = helm(surfaced);
    const mode = (label: string) => [...r.root.querySelectorAll<HTMLButtonElement>('.helm-mode')].find((b) => b.textContent === label)!;
    expect(mode('Yta').classList.contains('on')).toBe(true);
    // Djup from the surface: the crew floods the main ballast for the first deep target.
    press(mode('Djup'));
    surfaced.step();
    r.refresh();
    expect(surfaced.setpoints.depth).toBe(50);
    expect(surfaced.log.some((e) => e.text === 'Huvudballasten fylls för dykning.')).toBe(true);
    expect(mode('Djup').classList.contains('on')).toBe(true);

    const dived = crewGame({ depth: 40, designTrim: true });
    const { root } = helm(dived);
    press([...root.querySelectorAll<HTMLButtonElement>('.helm-mode')].find((b) => b.textContent === 'Yta')!);
    dived.step();
    // A normal ascent: the surface as the target, the main ballast blown only near the surface.
    expect(dived.setpoints.depth).toBe(0);
    expect(dived.sim.tanks.some((t) => t.blowOpen)).toBe(false);
    expect(dived.log.some((e) => /Stigning till ytan/.test(e.text))).toBe(true);
  });

  it('Periskop goes to periscope depth and Djup back to the last deep target', () => {
    const c = crewGame({ depth: 42, designTrim: true, speed: 4 * KN });
    c.submit({ kind: 'setDepth', depth: 100 }, 'keyboard');
    c.step();
    const { root, refresh } = helm(c);
    const mode = (label: string) => [...root.querySelectorAll<HTMLButtonElement>('.helm-mode')].find((b) => b.textContent === label)!;
    press(mode('Periskop'));
    c.step();
    refresh();
    expect(c.setpoints.depth).toBe(PERISCOPE_DEPTH);
    expect(mode('Periskop').classList.contains('on')).toBe(true);
    expect(mode('Periskop').getAttribute('aria-pressed')).toBe('true');
    press(mode('Djup'));
    c.step();
    expect(c.setpoints.depth).toBe(100);
  });

  it('the plan line says what the boat does and opens the details', () => {
    const c = crewGame({ depth: 60, designTrim: true, speed: 6 * KN });
    c.submit({ kind: 'setSpeed', knots: 6 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 100 }, 'touch');
    c.step();
    const { root, refresh } = helm(c);
    const plan = root.querySelector<HTMLButtonElement>('.helm-plan')!;
    expect(plan.textContent).toMatch(/Djupbyte.*Går ned till 100 m/);
    expect(plan.getAttribute('aria-expanded')).toBe('false');
    plan.click();
    refresh();
    const panel = root.querySelector<HTMLElement>('.helm-panel')!;
    expect(panel.hidden).toBe(false);
    expect(plan.getAttribute('aria-expanded')).toBe('true');
    expect(tabOf(root, 'Manöver').classList.contains('on')).toBe(true);
    // The manoeuvre panel has no crew header: it shows the planes, rudder and shaft.
    expect(root.querySelector<HTMLElement>('.helm-panel-crew')!.hidden).toBe(true);
    expect(panel.textContent).toMatch(/Djuproder/);
    expect(panel.textContent).toMatch(/→ 100 m/);
  });

  it('outside expert mode the hand controls and the manoeuvre\'s Ta över are gone; El keeps its own', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 4 * KN });
    c.options.expert = false;
    const { root, refresh } = helm(c);
    expect(root.querySelector<HTMLElement>('.helm-switch')!.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('.helm-chip')!.hidden).toBe(true);
    openPanel(root, 'Trim');
    refresh();
    const panel = root.querySelector<HTMLElement>('.helm-panel')!;
    expect(panel.classList.contains('expert')).toBe(false);
    const toggle = () => [...panel.querySelectorAll<HTMLButtonElement>('.helm-panel-crew button')].find((b) => /Ta över|Lämna/.test(b.textContent ?? ''))!;
    expect(toggle().hidden).toBe(true);
    openPanel(root, 'El');
    refresh();
    expect(toggle().hidden).toBe(false);
    // A hand order is refused, and says how to get expert mode.
    c.submit({ kind: 'compensate', litres: -100 }, 'touch');
    c.step();
    expect(c.options.crew.trim).toBe(true);
    expect(c.log.at(-1)!.text).toMatch(/Expertläge/);
  });
});

describe('Auto / Hand', () => {
  it('the switch takes the axis over and the group shows rudder or planes', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 4 * KN });
    const { root, refresh } = helm(c);
    const depthAuto = root.querySelector<HTMLElement>('.helm-depth-scale:not(.helm-planes)')!;
    const planes = root.querySelector<HTMLElement>('.helm-planes')!;
    expect(planes.hidden).toBe(true);
    press(byTitle(root, 'Djup: du styr djuprodret'));
    c.step();
    refresh();
    expect(c.ap.depth).toBe(false);
    expect(planes.hidden).toBe(false);
    expect(depthAuto.hidden).toBe(true);
    press(byTitle(root, 'Djuproder 5° ned'));
    c.step();
    expect(c.manual.planes).toBe(Math.round(c.sim.commands.sternPlanes * 180 / Math.PI));
    drag(root.querySelector('.helm-planes')!, [0.5, 0.5], [0.5, 0.75]);
    c.step();
    expect(c.manual.planes).toBe(gaugeAngle(0.75, LIMITS.maxPlanes));
    press(byTitle(root, 'Djup: besättningen håller målet'));
    c.step();
    refresh();
    expect(c.ap.depth).toBe(true);
    expect(planes.hidden).toBe(true);
  });

  it('the rudder gauge orders the angle under the finger; Mitt centres it', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 4 * KN });
    const { root, refresh } = helm(c);
    press(byTitle(root, 'Kurs: du styr rodret'));
    c.step();
    refresh();
    drag(root.querySelector('.helm-rudder')!, [0.5, 0.5], [0.25, 0.5]);
    c.step();
    expect(c.manual.rudder).toBe(gaugeAngle(0.25, LIMITS.maxRudder));
    expect(c.manual.rudder).toBeLessThan(0);
    press(byTitle(root, 'Roder midskepps'));
    c.step();
    expect(c.manual.rudder).toBe(0);
    expect(gaugeAngle(1, 30)).toBe(30);
  });

  it('a locked axis cannot be switched', () => {
    const c = new Controller(new Simulation({ depth: 40, designTrim: true }));
    c.options.locks = { depth: false };
    c.crewTakesAll();
    const { root } = helm(c);
    const auto = byTitle(root, 'Djup: besättningen håller målet');
    expect(auto.disabled).toBe(true);
    expect(auto.parentElement!.title).toBe(LOCK_TEXT.depth[1]);
  });
});

describe('panels', () => {
  it('a button in a panel takes the system over; the header hands it back', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 4 * KN });
    const { root, refresh } = helm(c);
    const panel = root.querySelector<HTMLElement>('.helm-panel')!;
    expect(panel.hidden).toBe(true);
    openPanel(root, 'Trim');
    refresh();
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toMatch(/Trimassistenten kompenserar och trimmar/);
    press(byTitle(root, 'Kompensera ut 100 liter'));
    c.step();
    refresh();
    expect(c.options.crew.trim).toBe(false);
    expect(c.sim.compRemaining).toBeLessThan(0);
    expect(tabOf(root, 'Trim').classList.contains('self')).toBe(true);
    expect(panel.textContent).toMatch(/Du kompenserar och trimmar/);
    const handBack = [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Lämna till besättningen')!;
    press(handBack);
    c.step();
    expect(c.options.crew.trim).toBe(true);
  });

  it('the speed panel says who handles the speed and shows only that one\'s controls', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 4 * KN });
    const { root, refresh } = helm(c);
    openPanel(root, 'Fart');
    refresh();
    const panel = root.querySelector<HTMLElement>('.helm-panel')!;
    const goal = panel.querySelector<HTMLElement>('.helm-speed-goal')!;
    const rpm = panel.querySelector<HTMLElement>('.helm-speed-rpm')!;
    expect(panel.querySelector('.helm-panel-owner')!.textContent).toBe('Besättningen sköter farten.');
    expect(goal.hidden).toBe(false);
    expect(rpm.hidden).toBe(true);
    const takeOver = [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Ta över')!;
    press(takeOver);
    c.step();
    refresh();
    expect(c.ap.speed).toBe(false);
    expect(panel.querySelector('.helm-panel-owner')!.textContent).toBe('Du sköter farten.');
    expect(panel.textContent).toMatch(/Telegrafen lämnar farten till besättningen/);
    expect(goal.hidden).toBe(true);
    expect(rpm.hidden).toBe(false);
    expect([...rpm.querySelectorAll('button')].map((b) => b.textContent)).toContain('0 rpm');
    expect([...rpm.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Stopp');
  });

  it('an ordinary order that shifts the speed says so; Ta över and the crew\'s own orders do not', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 4 * KN });
    const count = (i: 0 | 1) => c.log.filter((e) => e.text === SPEED_DUTY[i]).length;
    c.submit({ kind: 'setRpm', rpm: 0 }, 'touch');
    c.step();
    expect(count(1)).toBe(1);
    c.submit({ kind: 'setRpm', rpm: 30 }, 'touch');
    c.step();
    expect(count(1)).toBe(1);
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.step();
    expect(count(0)).toBe(1);
    c.submit({ kind: 'crew', system: 'speed', crew: false }, 'touch');
    c.step();
    expect(count(1)).toBe(1);
  });

  it('the ballast panel floods per tank and clears the bridge', () => {
    const c = crewGame({});
    const { root, refresh } = helm(c);
    openPanel(root, 'Ballast');
    refresh();
    expect(root.querySelector('.helm-panel')!.textContent).toMatch(/Bryggan: bemannad/);
    press(byTitle(root, 'Klart bryggan: utrym den före dykning'));
    c.step();
    expect(c.bridgeManned).toBe(false);
    press(byTitle(root, 'Fyll huvudballast för'));
    c.step();
    expect(c.options.crew.ballast).toBe(false);
    const fwd = c.sim.tankDefs.findIndex((d) => d.id === 'mbt_fwd');
    const aft = c.sim.tankDefs.findIndex((d) => d.id === 'mbt_aft');
    expect(c.sim.tanks[fwd]!.ventOpen).toBe(true);
    expect(c.sim.tanks[aft]!.ventOpen).toBe(false);
  });

  it('the speed panel steps the shaft speed and takes the speed over; the telegraph hands it back', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 4 * KN });
    const { root, refresh } = helm(c);
    openPanel(root, 'Fart');
    refresh();
    const before = Math.round(c.sim.telemetry().rpsCmd * 60);
    press(byTitle(root, 'Propellervarv +10 rpm'));
    c.step();
    expect(c.ap.speed).toBe(false);
    expect(c.manual.rpm).toBe(before + 10);
    refresh();
    expect(root.querySelector('.helm-telegraph .helm-readout')!.textContent).toMatch(/Varv/);
    press(byTitle(root, 'Halv fram'));
    c.step();
    expect(c.ap.speed).toBe(true);
  });
});

describe('the keys', () => {
  it('the arrows follow Auto/Hand; Shift moves the telegraph, or the shaft speed on hand', () => {
    const c = crewGame({ depth: 30, designTrim: true, speed: 3 * KN });
    bindKeyboard(() => c, new ViewState());
    const key = (k: string, shiftKey = false) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey }));
    key('ArrowDown', true); // 3 knots → Stopp
    c.step();
    expect(c.setpoints.speed).toBe(0);
    key('ArrowDown', true);
    c.step();
    key('ArrowDown', true);
    c.step();
    expect(c.setpoints.speed).toBe(-4);
    key('ArrowRight');
    c.step();
    expect(c.setpoints.heading).toBe(10);
    // Heading on Hand: the arrows move the rudder, Space centres it.
    c.submit({ kind: 'crew', system: 'heading', crew: false }, 'touch');
    c.step();
    const r0 = c.manual.rudder;
    key('ArrowRight');
    c.step();
    expect(c.manual.rudder).toBe(r0 + 5);
    key(' ');
    c.step();
    expect(c.manual.rudder).toBe(0);
    // Speed on Hand: Shift steps the shaft speed.
    c.submit({ kind: 'crew', system: 'speed', crew: false }, 'touch');
    c.step();
    const rpm = Math.round(c.sim.telemetry().rpsCmd * 60);
    key('ArrowUp', true);
    c.step();
    expect(c.manual.rpm).toBe(rpm + 10);
  });

  it('a held key acts once; only the arrows repeat, at the pace of a held screen button', () => {
    const c = crewGame({ depth: 100, designTrim: true, speed: 3 * KN });
    const orders: string[] = [];
    const submit = c.submit.bind(c);
    c.submit = (o, source) => {
      orders.push(o.kind);
      submit(o, source);
    };
    const views = new ViewState();
    let ctrl: typeof c | null = c;
    bindKeyboard(() => ctrl, views);
    /** `key` held for `ms`, repeated by the system 30 times a second; the events the page prevented. */
    const hold = (key: string, ms: number, shiftKey = false) => {
      orders.length = 0;
      let prevented = 0;
      for (let t = 0; t <= ms; t += 33) {
        const e = new KeyboardEvent('keydown', { key, shiftKey, repeat: t > 0, cancelable: true });
        Object.defineProperty(e, 'timeStamp', { value: 1e6 + t });
        window.dispatchEvent(e);
        if (e.defaultPrevented) prevented++;
      }
      return prevented;
    };
    // Shift + S: three orders in all, however long it is held.
    hold('S', 3000, true);
    expect(orders).toEqual(['surface', 'setSpeed', 'setDepth']);
    for (const k of ['p', 'n', 'y', 'g', 'd', 'a', ' ']) {
      hold(k, 1000);
      const once = orders.length;
      hold(k, 33);
      expect(orders.length, k).toBe(once);
      expect(once, k).toBeLessThanOrEqual(2);
    }
    hold('ArrowDown', 1000);
    expect(orders.length).toBeGreaterThanOrEqual(2);
    expect(orders.length).toBeLessThanOrEqual(4);
    // The arrows and Space never scroll the page; other keys held are the browser's (Tab).
    expect(hold('ArrowDown', 1000)).toBe(31);
    expect(hold(' ', 1000)).toBe(31);
    expect(hold('Tab', 1000)).toBe(0);
    ctrl = null;
  });
});

describe('view buttons follow the situation', () => {
  it('Per is hidden deep down and shown near the surface; Vy always shows', () => {
    const root = document.createElement('div');
    const views = new ViewState();
    const update = bindViewButtons(root, () => null, views);
    const per = root.querySelector<HTMLButtonElement>('[data-v="periscope"]')!;
    const vy = root.querySelector<HTMLButtonElement>('[data-v="view"]')!;
    update(crewGame({ depth: PERISCOPE_BUTTON_DEPTH + 30, designTrim: true }));
    expect(per.hidden).toBe(true);
    expect(vy.hidden).toBe(false);
    expect(root.querySelector('[data-v="cutaway"]')).toBeNull();
    update(crewGame({ depth: PERISCOPE_DEPTH, designTrim: true }));
    expect(per.hidden).toBe(false);
    expect(vy.hidden).toBe(false);
    // The console is opened from the log now, not from a view button.
    expect(root.querySelector('[data-v="console"]')).toBeNull();
  });
});

/** Pretends the screen is a phone, held sideways or upright (compact.ts reads the media queries). */
function phone(on: boolean, upright = false) {
  window.matchMedia = ((q: string) => ({ matches: on && (upright || !q.includes('portrait')), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
}

describe('the phone layout', () => {
  const realMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  it('held sideways the telegraph is a lever: a tap or a drag along it orders the position on release', () => {
    expect(telegraphIndex(0)).toBe(0);
    const stop = TELEGRAPH.findIndex((b) => b.knots === 0);
    expect(telegraphIndex((stop + 0.5) / TELEGRAPH.length)).toBe(stop);
    expect(telegraphIndex(1)).toBe(TELEGRAPH.length - 1);
    phone(true);
    const c = crewGame();
    const { root } = helm(c);
    const lever = root.querySelector('.helm-bells')!;
    drag(lever, [0.5, 0.5], [0.99, 0.5]);
    c.step();
    expect(c.setpoints.speed).toBe(TELEGRAPH.at(-1)!.knots);
    drag(lever, [0.2, 0.5], [0.2, 0.5]);
    c.step();
    expect(c.setpoints.speed).toBe(TELEGRAPH[telegraphIndex(0.2)]!.knots);
  });

  it('on a wide screen the lever leaves the bells to themselves (one order per press)', () => {
    phone(false);
    const c = crewGame();
    const { root } = helm(c);
    const before = c.queue.length;
    press(byTitle(root, 'Full fram'));
    expect(c.queue.length).toBe(before + 1);
  });

  it('one Auto/Hand chip per axis shows the state and switches it; a lock disables it', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 4 * KN });
    const { root, refresh } = helm(c);
    const chip = byTitle(root, 'Kurs: växla mellan Auto och Hand');
    expect(chip.textContent).toBe('Auto');
    press(chip);
    c.step();
    refresh();
    expect(c.ap.heading).toBe(false);
    expect(chip.textContent).toBe('Hand');
    expect(chip.classList.contains('hand')).toBe(true);
    press(chip);
    c.step();
    refresh();
    expect(c.ap.heading).toBe(true);

    const locked = new Controller(new Simulation({ depth: 40, designTrim: true }));
    locked.options.locks = { depth: false };
    locked.crewTakesAll();
    expect(byTitle(helm(locked).root, 'Djup: växla mellan Auto och Hand').disabled).toBe(true);
  });

  it('the plan line opens the panel last shown; the tabs switch between them', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 4 * KN });
    const { root, refresh } = helm(c);
    const system = root.querySelector<HTMLButtonElement>('.helm-plan')!;
    const panel = root.querySelector<HTMLElement>('.helm-panel')!;
    const tab = (name: string) => [...root.querySelectorAll<HTMLButtonElement>('.helm-tab')].find((t) => t.textContent === name)!;
    system.click();
    refresh();
    expect(panel.hidden).toBe(false);
    expect(tab('Manöver').classList.contains('on')).toBe(true);
    tab('Fart').click();
    refresh();
    expect(panel.textContent).toMatch(/rpm/);
    expect(tab('Fart').getAttribute('aria-selected')).toBe('true');
    system.click();
    expect(panel.hidden).toBe(true);
    system.click();
    expect(tab('Fart').classList.contains('on')).toBe(true);
    // A system the player handles marks its tab and the button.
    press(byTitle(root, 'Propellervarv +10 rpm'));
    c.step();
    refresh();
    expect(tab('Fart').classList.contains('self')).toBe(true);
    expect(system.classList.contains('self')).toBe(true);
  });

  it('"Vyer ▾" folds the view buttons out, and a choice folds them in', () => {
    const root = document.createElement('div');
    const views = new ViewState();
    const c = crewGame({ depth: PERISCOPE_DEPTH, designTrim: true });
    bindViewButtons(root, () => c, views)(c);
    const menu = root.querySelector<HTMLButtonElement>('[data-v="menu"]')!;
    menu.click();
    expect(root.classList.contains('open')).toBe(true);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    root.querySelector<HTMLButtonElement>('[data-v="view"]')!.click(); // external → (no bridge, no periscope) → the control room
    expect(views.mode).toBe('control');
    expect(root.classList.contains('open')).toBe(false);
  });

  it('the status bar shows what the controls do not: time, speed, water under the keel and trim', () => {
    const c = crewGame({ depth: 30, designTrim: true, speed: 4 * KN });
    const f = statusFields(c.sim.telemetry());
    expect(f.time).toBe('00:00');
    expect(f.speed).toBe('4,0 kn');
    expect(f.keel).toMatch(/^(köl \d+ m)?$/);
    expect(f.trim).toBe('Neutral');
    expect(statusFields({ ...c.sim.telemetry(), u: -2 * KN }).speed).toBe('back 2,0 kn');
    expect(statusFields({ ...c.sim.telemetry(), grounded: true }).keelAlarm).toBe(true);
  });
});

describe('the upright phone', () => {
  const realMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });
  const chip = (root: Element, axis: string) => root.querySelector<HTMLButtonElement>(`.helm-axis[data-axis="${axis}"]`)!;
  const part = (root: Element, axis: string, what: string) => chip(root, axis).querySelector(`.helm-axis-${what}`)!.textContent;
  const tabBtn = (root: Element, id: string) => root.querySelector<HTMLButtonElement>(`.tabbar-tab[data-tab="${id}"]`)!;
  const navStub = () => {
    const nav = { now: null as 'chart' | 'sonar' | null, mode: () => nav.now, toggle: (m: 'chart' | 'sonar') => void (nav.now = nav.now === m ? null : m) };
    return nav;
  };

  it('the telegraph as a grid: ahead in the upper row, Stopp and astern under it, slow to full in both', () => {
    const { cols, cells } = telegraphGrid();
    expect(cols).toBe(4);
    const at = (row: number, col: number) => TELEGRAPH[cells.findIndex((c) => c.row === row && c.col === col)]?.knots;
    expect([0, 1, 2, 3].map((col) => at(0, col))).toEqual([4, 8, 12, 19]);
    expect([0, 1, 2, 3].map((col) => at(1, col))).toEqual([0, -2, -4, -7]);
    // Every position has a cell of its own, and the point in the middle of the cell finds it.
    expect(new Set(cells.map((c) => `${c.row},${c.col}`)).size).toBe(TELEGRAPH.length);
    cells.forEach((c, i) => expect(telegraphCell((c.col + 0.5) / cols, (c.row + 0.5) / 2)).toBe(i));
    // The corners are in the grid; beyond the edges there is no position (a finger let go there gives no order).
    expect(TELEGRAPH[telegraphCell(0, 1)!]!.knots).toBe(0);
    expect(TELEGRAPH[telegraphCell(1, 0)!]!.knots).toBe(19);
    expect(telegraphCell(1.2, 0.2)).toBeNull();
    expect(telegraphCell(-0.01, 0.49)).toBeNull();
    expect(telegraphCell(0.5, -0.05)).toBeNull();
    expect(telegraphCell(0.9, 1.1)).toBeNull();
    // The gaps between the cells belong to no position: 6 px of a 341 x 110 px grid.
    const gx = 6 / 341;
    const gy = 6 / 110;
    cells.forEach((c, i) => expect(telegraphCell((c.col + 0.5) / cols, (c.row + 0.5) / 2, gx, gy)).toBe(i));
    expect(telegraphCell(0.5, 0.5, gx, gy)).toBeNull(); // between the rows, and between Halv and Marsch
    expect(telegraphCell(0.125, 0.5, gx, gy)).toBeNull(); // between Sakta fram and Stopp
    expect(telegraphCell(0.25, 0.75, gx, gy)).toBeNull(); // between Stopp and Sakta back
    expect(TELEGRAPH[telegraphCell(0.25 - gx, 0.75, gx, gy)!]!.knots).toBe(0);
    expect(TELEGRAPH[telegraphCell(0.25 + gx, 0.75, gx, gy)!]!.knots).toBe(-2);
    expect(TELEGRAPH[telegraphCell(1, 1, gx, gy)!]!.knots).toBe(-7);
  });

  it('a finger let go outside the grid orders nothing, also just over or under it', () => {
    phone(true, true);
    const c = crewGame({ designTrim: true });
    const { root } = helm(c);
    const grid = root.querySelector('.helm-bells')!;
    c.submit({ kind: 'setSpeed', knots: 8 }, 'touch');
    c.step();
    // From Full back down onto the chips, from Marsch up onto the plan line, and from Stopp out to the left.
    drag(grid, [0.9, 0.75], [0.9, 1.25]);
    drag(grid, [0.6, 0.25], [0.6, -0.25]);
    drag(grid, [0.1, 0.75], [-0.05, 0.75]);
    c.step();
    expect(c.setpoints.speed).toBe(8);
    // Back inside before it lifts, it orders the position it is on.
    drag(grid, [0.9, 0.75], [0.9, 1.25], [0.6, 0.75]);
    c.step();
    expect(c.setpoints.speed).toBe(-4);
  });

  it('a tap on a position orders it on release, and a finger that slides on orders the one it lifts from', () => {
    phone(true, true);
    const c = crewGame({ designTrim: true });
    const { root, refresh } = helm(c);
    const grid = root.querySelector('.helm-bells')!;
    drag(grid, [0.9, 0.25], [0.9, 0.25]);
    c.step();
    expect(c.setpoints.speed).toBe(19);
    drag(grid, [0.1, 0.75], [0.6, 0.75]);
    c.step();
    expect(c.setpoints.speed).toBe(-4);
    refresh();
    expect(root.querySelector('.helm-bell.on')?.getAttribute('title')).toBe('Halv back');
    // Each position says its speed under the name; Stopp needs none.
    expect(byTitle(root, 'Halv fram').textContent).toBe('Halv8 kn');
    expect(byTitle(root, 'Halv back').textContent).toBe('Halvback 4 kn');
    expect(byTitle(root, 'Stopp').textContent).toBe('Stopp');
  });

  it('a drag on the tall depth scale is fine: a tap is the scale\'s own depth, a drag never moves faster than the scale or FINE_DEPTH', () => {
    const H = 320;
    for (const f of [0, 0.1, 0.21, 0.4, 0.58, 0.9, 1]) expect(fineDepth(f, f, H)).toBe(fractionToDepth(f));
    // From 100 m, 20 px down: 5 m deeper, where the scale itself would jump 25 m.
    const f100 = depthToFraction(100);
    expect(fineDepth(f100, f100, H)).toBe(100);
    expect(fineDepth(f100, f100 + 20 / H, H)).toBe(100 + 20 * FINE_DEPTH);
    expect(fractionToDepth(f100 + 20 / H)).toBe(125);
    expect(fineDepth(f100, f100 - 40 / H, H)).toBe(100 - 40 * FINE_DEPTH);
    // Near the surface the scale is the finer one, and the drag follows it.
    const f2 = depthToFraction(2);
    expect(fineDepth(f2, f2 + 12 / H, H)).toBe(fractionToDepth(f2 + 12 / H));
    // The same steps as a tap, periscope depth too, and the ends hold.
    expect(fineDepth(depthToFraction(20), depthToFraction(20) - 28 / H, H)).toBe(PERISCOPE_DEPTH);
    expect(fineDepth(1, 1.4, H)).toBe(fractionToDepth(1));
    expect(fineDepth(f2, -1, H)).toBe(0);
    // Near where the finger went down the drag is fine …
    for (let px = -FINE_RANGE; px <= FINE_RANGE; px += 7) {
      const d = fineDepth(f100, f100 + px / H, H);
      expect(Math.abs(d - 100)).toBeLessThanOrEqual(Math.abs(px) * FINE_DEPTH + 2.5);
    }
    // … and a long drag ends at the depth under the finger, as a tap there: from the surface to the foot of the
    // scale, and from deep down up to the surface.
    for (const [f0, f] of [[0.03, 0.95], [0.4, 0.95], [0.9, 0.1], [0.95, 0], [0.2, 0.75], [0.6, 0.2]] as const) {
      expect(Math.abs(f - f0) * H).toBeGreaterThanOrEqual(FINE_RANGE + FINE_BLEND);
      expect(fineDepth(f0, f, H), `${f0} → ${f}`).toBe(fractionToDepth(f));
    }
    // In between it goes over from the one to the other without a jump or a step back: every pixel moves the
    // target on, or leaves it.
    for (const from of [f2, depthToFraction(30), f100, depthToFraction(200)]) {
      for (const dir of [1, -1]) {
        let before = fineDepth(from, from, H);
        for (let px = 1; px <= 320; px++) {
          const d = fineDepth(from, from + (dir * px) / H, H);
          expect(d % 5 === 0 || d === PERISCOPE_DEPTH).toBe(true);
          expect((d - before) * dir, `${px} px ${dir > 0 ? 'down' : 'up'} from ${before} m`).toBeGreaterThanOrEqual(0);
          expect(Math.abs(d - before)).toBeLessThanOrEqual(15);
          before = d;
        }
      }
    }
  });

  it('the chips say the reading and where it goes; Hand, the crew\'s own speed and its reason', () => {
    const c = crewGame({ depth: 60, designTrim: true });
    const { root, refresh } = helm(c);
    expect(part(root, 'depth', 'value')).toBe('60 m');
    expect(part(root, 'depth', 'target')).toBe('→ 60 m');
    expect(part(root, 'course', 'value')).toBe('000°');
    expect(part(root, 'course', 'target')).toBe('→ 000°');
    expect(part(root, 'speed', 'value')).toBe('0 kn');
    expect(part(root, 'speed', 'target')).toBe('→ Stopp');
    c.submit({ kind: 'setSpeed', knots: 8 }, 'touch');
    c.submit({ kind: 'setHeading', heading: 95 }, 'touch');
    c.step();
    refresh();
    expect(part(root, 'speed', 'target')).toBe('→ Halv fram');
    expect(part(root, 'course', 'target')).toBe('→ 095°');
    // The crew runs a speed of its own: the reason under the reading, its speed beside the label.
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
    c.submit({ kind: 'setDepth', depth: 13 }, 'touch');
    for (let i = 0; i < 200 && !c.crewSpeed(); i++) c.step();
    const crew = c.crewSpeed()!;
    refresh();
    expect(part(root, 'speed', 'target')).toBe(crew.reason);
    expect(part(root, 'speed', 'note')).toBe(`${crew.knots} kn`);
    expect(chip(root, 'speed').classList.contains('crew')).toBe(true);
    // On Hand (expert mode) the chip says so, with the ordered angle.
    c.submit({ kind: 'crew', system: 'depth', crew: false }, 'touch');
    c.step();
    refresh();
    expect(part(root, 'depth', 'target')).toMatch(/^Hand /);
    expect(chip(root, 'depth').classList.contains('hand')).toBe(true);
    expect(chip(root, 'course').classList.contains('hand')).toBe(false);
  });

  it('a chip opens its sheet, one at a time; the chip again, the plan line or Esc closes it', () => {
    phone(true, true);
    const c = crewGame();
    const { root, update } = helm(c);
    expect(root.dataset.sheet ?? '').toBe('');
    chip(root, 'depth').click();
    expect(root.dataset.sheet).toBe('depth');
    expect(chip(root, 'depth').getAttribute('aria-expanded')).toBe('true');
    expect(root.querySelector('.helm-sheet[data-axis="depth"]')).toBe(root.querySelector('.helm-depth'));
    chip(root, 'speed').click();
    expect(root.dataset.sheet).toBe('speed');
    expect(chip(root, 'depth').classList.contains('open')).toBe(false);
    expect(chip(root, 'speed').classList.contains('open')).toBe(true);
    // An order leaves it open.
    drag(root.querySelector('.helm-bells')!, [0.4, 0.25], [0.4, 0.25]);
    c.step();
    expect(c.setpoints.speed).toBe(8);
    expect(update.sheet()).toBe('speed');
    chip(root, 'speed').click();
    expect(update.sheet()).toBeNull();
    // The plan line's panel takes the sheet's place, and a chip the panel's.
    chip(root, 'course').click();
    root.querySelector<HTMLButtonElement>('.helm-plan')!.click();
    expect(update.sheet()).toBeNull();
    expect(root.querySelector<HTMLElement>('.helm-panel')!.hidden).toBe(false);
    chip(root, 'course').click();
    expect(root.querySelector<HTMLElement>('.helm-panel')!.hidden).toBe(true);
    expect(update.sheet()).toBe('course');
    // Esc (app.ts) closes the sheet first.
    expect(update.close()).toBe(true);
    expect(update.sheet()).toBeNull();
    expect(update.close()).toBe(false);
    // Turned on its side no sheet shows: nothing to close.
    update.setSheet('depth');
    phone(true, false);
    expect(update.close()).toBe(false);
  });

  it('a tap on the picture closes the sheet; a drag there turns the camera and leaves it open', () => {
    phone(true, true);
    const c = crewGame();
    const { root, update } = helm(c);
    const app = document.createElement('div');
    app.id = 'app';
    const canvas = app.appendChild(document.createElement('canvas'));
    document.body.append(app);
    const ev = (type: string, x: number, y: number) => canvas.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }));
    try {
      chip(root, 'depth').click();
      ev('pointerdown', 120, 120);
      ev('pointermove', 200, 160);
      ev('pointerup', 260, 200);
      expect(update.sheet()).toBe('depth');
      ev('pointerdown', 120, 120);
      ev('pointerup', 123, 118);
      expect(update.sheet()).toBeNull();
      // A press that began on a control and ends over the picture is no tap on the picture.
      chip(root, 'course').click();
      root.dispatchEvent(new MouseEvent('pointerdown', { clientX: 50, clientY: 50, bubbles: true }));
      ev('pointerup', 50, 50);
      expect(update.sheet()).toBe('course');
    } finally {
      app.remove();
    }
  });

  it('the tab bar: Karta and Sonar open and close the chart and the sonar, Vyer the view buttons, Styr goes back', () => {
    phone(true, true);
    const nav = navStub();
    const c = crewGame();
    const { root, refresh, update } = helm(c, null, nav);
    const lit = () => [...root.querySelectorAll('.tabbar-tab.on')].map((t) => (t as HTMLElement).dataset.tab);
    expect([...root.querySelectorAll('.tabbar-tab')].map((t) => t.textContent)).toEqual(['Styr', 'Karta', 'Sonar', 'Vyer']);
    expect(lit()).toEqual(['steer']);
    chip(root, 'depth').click();
    tabBtn(root, 'chart').click();
    expect(nav.now).toBe('chart');
    expect(update.sheet()).toBeNull();
    expect(lit()).toEqual(['chart']);
    tabBtn(root, 'sonar').click();
    expect(nav.now).toBe('sonar');
    expect(lit()).toEqual(['sonar']);
    tabBtn(root, 'sonar').click();
    expect(nav.now).toBeNull();
    expect(lit()).toEqual(['steer']);
    tabBtn(root, 'chart').click();
    tabBtn(root, 'steer').click();
    expect(nav.now).toBeNull();
    // Vyer is a sheet as the others; a chip, or Styr, takes its place.
    tabBtn(root, 'views').click();
    expect(root.dataset.sheet).toBe('views');
    expect(lit()).toEqual(['views']);
    tabBtn(root, 'steer').click();
    expect(update.sheet()).toBeNull();
    // A sheet or a panel closes the chart, and the chart opened from elsewhere (K, a screen in the control room) closes them.
    tabBtn(root, 'chart').click();
    chip(root, 'course').click();
    expect(nav.now).toBeNull();
    expect(lit()).toEqual(['steer']);
    nav.now = 'sonar';
    refresh();
    expect(update.sheet()).toBeNull();
    expect(lit()).toEqual(['sonar']);
    update.open('ballast');
    expect(nav.now).toBeNull();
    expect(root.querySelector<HTMLElement>('.helm-panel')!.hidden).toBe(false);
  });

  it('Vy and the masts go to the dock (the sheet under Vyer) with their names; Karta and Sonar are the tab bar\'s', () => {
    phone(true, true);
    const root = document.createElement('div');
    const dock = document.createElement('div');
    const c = crewGame({ depth: PERISCOPE_DEPTH, designTrim: true });
    bindViewButtons(root, () => c, new ViewState(), { mode: () => null, toggle: () => {} }, dock)(c);
    expect([...dock.querySelectorAll<HTMLButtonElement>('button')].map((b) => b.dataset.v)).toEqual(['view', 'periscope', 'snorkel', 'radar']);
    expect([...dock.querySelectorAll('.vb-label')].map((l) => l.textContent)).toEqual(['Vy', 'Periskop', 'Snorkel', 'Radarmast']);
    expect(root.querySelector('[data-v="chart"]')).not.toBeNull();
    expect(root.querySelector('[data-v="zoom"]')).not.toBeNull();
    // Held sideways they are all under Vyer ▾ again.
    phone(true, false);
    const side = document.createElement('div');
    const sideDock = document.createElement('div');
    bindViewButtons(side, () => c, new ViewState(), { mode: () => null, toggle: () => {} }, sideDock)(c);
    expect(sideDock.children.length).toBe(0);
  });
});

describe('the panels', () => {
  it('one button opens the panels, on phones and computers alike', () => {
    const { root } = helm(crewGame());
    expect(root.querySelectorAll('.helm-plan').length).toBe(1);
    expect(root.querySelector('.helm-panel-btn, .helm-panel-btns')).toBeNull();
  });

  it('Nödblåsning in the Ballast panel blows both tanks at depth, full ahead, the surface as target; the crew keeps the ballast', () => {
    const c = crewGame({ depth: 120, designTrim: true, speed: 4 * KN });
    const { root } = helm(c);
    openPanel(root, 'Ballast');
    press(root.querySelector('.helm-emergency')!);
    c.step();
    expect(c.sim.tanks.some((t) => t.blowOpen)).toBe(true);
    expect(c.setpoints.depth).toBe(0);
    expect(c.setpoints.speed).toBe(19);
    expect(c.duty('ballast')).toBe(true);
  });

  it('Periskop sets periscope depth; surfaced, the crew dives for it', () => {
    const periscope = (root: Element) => [...root.querySelectorAll<HTMLButtonElement>('.helm-mode')].find((b) => b.textContent === 'Periskop')!;
    const dived = crewGame({ depth: 40, designTrim: true });
    press(periscope(helm(dived).root));
    dived.step();
    expect(dived.setpoints.depth).toBe(PERISCOPE_DEPTH);
    const surfaced = crewGame({});
    press(periscope(helm(surfaced).root));
    surfaced.step();
    expect(surfaced.setpoints.depth).toBe(PERISCOPE_DEPTH);
    expect(surfaced.sim.tanks.some((t) => t.ventOpen)).toBe(true);
  });

  it('on computers the view buttons go to the dock at the right edge, as icons: the views, then the masts', () => {
    const root = document.createElement('div');
    const dock = document.createElement('div');
    const c = crewGame({ depth: PERISCOPE_DEPTH, designTrim: true });
    bindViewButtons(root, () => c, new ViewState(), { mode: () => null, toggle: () => {} }, dock)(c);
    expect([...dock.querySelectorAll<HTMLButtonElement>('button')].map((b) => b.dataset.v)).toEqual(['view', 'chart', 'sonar', 'periscope', 'snorkel', 'radar']);
    for (const b of dock.querySelectorAll('button')) {
      expect(b.querySelector('svg')).not.toBeNull();
      expect(b.getAttribute('aria-label')).toBeTruthy();
    }
    expect(root.querySelector('[data-v="zoom"]')).not.toBeNull();
  });
});

describe('chart, sonar and the El panel', () => {
  it('the chart: north up, east right, the boat in the middle; depth colours from land to deep water', async () => {
    const { chartPoint, depthColor } = await import('../src/ui/navPanel');
    expect(chartPoint([0, 0], [0, 0], 1000, 200, 200)).toEqual([100, 100]);
    expect(chartPoint([1000, 0], [0, 0], 1000, 200, 200)).toEqual([100, 0]);
    expect(chartPoint([0, 1000], [0, 0], 1000, 200, 200)).toEqual([200, 100]);
    expect(depthColor(-5)).not.toBe(depthColor(5));
    expect(depthColor(500)).not.toBe(depthColor(5));
  });

  it('Karta and Sonar open the panel and light while it shows that page', () => {
    const root = document.createElement('div');
    let mode: 'chart' | 'sonar' | null = null;
    const c = crewGame({ depth: 30, designTrim: true });
    const update = bindViewButtons(root, () => c, new ViewState(), {
      mode: () => mode,
      toggle: (m) => (mode = mode === m ? null : m),
    });
    update(c);
    const chart = root.querySelector<HTMLButtonElement>('[data-v="chart"]')!;
    const sonar = root.querySelector<HTMLButtonElement>('[data-v="sonar"]')!;
    chart.click();
    expect(mode).toBe('chart');
    expect(chart.classList.contains('on')).toBe(true);
    sonar.click();
    expect(mode).toBe('sonar');
    expect(chart.classList.contains('on')).toBe(false);
    expect(sonar.classList.contains('on')).toBe(true);
  });

  it('the El panel: snorkel and diesel orders; a diesel order takes the charging over', () => {
    const c = crewGame({ depth: 13, neutral: true, battery: 0.5 });
    const { root, refresh } = helm(c);
    const panelBtn = openPanel(root, 'El');
    refresh();
    const panel = root.querySelector<HTMLElement>('.helm-panel')!;
    expect(panel.textContent).toMatch(/Maskinisten startar dieslarna/);
    expect(panel.textContent).toMatch(/50 %/);
    press(byTitle(root, 'Hissa snorkeln'));
    c.step();
    expect(c.sim.commands.snorkelUp).toBe(true);
    expect(c.duty('charging')).toBe(true);
    press(byTitle(root, 'Stoppa dieslarna'));
    c.step();
    refresh();
    expect(c.duty('charging')).toBe(false);
    expect(panelBtn.classList.contains('self')).toBe(true);
  });

  it('a leak shows in the El panel with its compartment', () => {
    const c = crewGame({ depth: 60, designTrim: true, leaks: { engine: 1e-3 } });
    for (let i = 0; i < 300; i++) c.step();
    const { root, refresh } = helm(c);
    openPanel(root, 'El');
    refresh();
    const text = root.querySelector('.helm-panel')!.textContent!;
    expect(text).toMatch(/Maskinrum/);
    expect(text).toMatch(/LÄCKA/);
    expect(text).toMatch(/länspumpen går/);
  });
});

describe('the log book', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('lines live longer for warnings and long texts', () => {
    expect(lineLife('ack', 'Djup 120, ja').show).toBe(2.5);
    expect(lineLife('info', 'Kort.').show).toBe(4);
    expect(lineLife('error', 'Grundstötning!').show).toBe(6);
    expect(lineLife('error', 'x').fade).toBeGreaterThan(lineLife('info', 'x').fade);
    expect(lineLife('info', 'x'.repeat(160)).show).toBeGreaterThan(lineLife('info', 'x').show);
  });

  it('at most two lines show; each fades and goes after its time, and the window with the last one', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    const c = new Controller(new Simulation({ depth: 30, designTrim: true }));
    bindLog(el, c);
    expect(el.classList.contains('idle')).toBe(true);
    for (let i = 0; i < 5; i++) c.addLog(`Rad ${i}`, 'ack');
    c.addLog('Varning!', 'error');
    expect(el.classList.contains('idle')).toBe(false);
    const live = () => [...el.querySelectorAll('.log-entry.live')].map((x) => x.textContent!.replace(/^\[.*?\]/, ''));
    expect(LIVE_LINES).toBe(2);
    expect(live()).toEqual(['Rad 4', 'Varning!']);
    vi.advanceTimersByTime(2600);
    expect(el.querySelectorAll('.log-entry.fading')).toHaveLength(1);
    vi.advanceTimersByTime(800);
    expect(live()).toEqual(['Varning!']);
    expect(el.classList.contains('idle')).toBe(false);
    // The error fades after 6 s: the window starts fading with it.
    vi.advanceTimersByTime(2700);
    expect(el.classList.contains('idle')).toBe(true);
    vi.advanceTimersByTime(1600);
    expect(live()).toEqual([]);
    // The history keeps them.
    expect(el.querySelectorAll('.log-entry').length).toBe(6);
  });

  it('a warning is not pushed out by ordinary lines, and marks the log while it shows', () => {
    vi.useFakeTimers();
    const el = document.createElement('div');
    const c = new Controller(new Simulation({ depth: 30, designTrim: true }));
    bindLog(el, c);
    const live = () => [...el.querySelectorAll('.log-entry.live')].map((x) => x.textContent!.replace(/^\[.*?\]/, ''));
    c.addLog('Varning!', 'error');
    expect(el.classList.contains('urgent')).toBe(true);
    c.addLog('Rad 1', 'info');
    c.addLog('Rad 2', 'info');
    expect(live()).toEqual(['Varning!', 'Rad 2']);
    c.addLog('Varning 2!', 'error');
    c.addLog('Rad 3', 'info');
    expect(live()).toEqual(['Varning!', 'Varning 2!']);
    // Only a newer warning takes an older one's place. The history has every line.
    c.addLog('Varning 3!', 'error');
    expect(live()).toEqual(['Varning 2!', 'Varning 3!']);
    expect(el.querySelectorAll('.log-entry')).toHaveLength(6);
    vi.advanceTimersByTime(7600);
    expect(el.classList.contains('urgent')).toBe(false);
  });

  it('a tap shows the history and another folds it; a new game folds it too', () => {
    const el = document.createElement('div');
    bindLogToggle(el);
    bindLog(el, crewGame());
    el.click();
    expect(el.classList.contains('expanded')).toBe(true);
    el.click();
    expect(el.classList.contains('expanded')).toBe(false);
    el.click();
    bindLog(el, crewGame());
    expect(el.classList.contains('expanded')).toBe(false);
  });
});
