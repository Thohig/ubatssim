// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Controller } from '../src/control/controller';
import { MAX_DIVE_DEPTH, PERISCOPE_DEPTH } from '../src/control/crew';
import { quatFromEuler } from '../src/sim/math/quat';
import { IDX } from '../src/sim/rigidBody';
import { Simulation, type InitialConditions } from '../src/sim/simulation';
import { DepthForecast, FORECAST, forecastTrack, STOPPING, stoppingDistance } from '../src/ui/forecast';
import { createHelm, type HelmContext } from '../src/ui/helm';
import { bindDrag, DRAG_CANCEL } from '../src/ui/helm/drag';
import { timeText } from '../src/ui/helm/mappings';
import { instrumentLayout } from '../src/ui/instruments';
import { bindKeyboard } from '../src/ui/keyboard';
import { chartCourse } from '../src/ui/navPanel';
import { ViewState } from '../src/ui/views';

const KN = 1852 / 3600;
const DEG = Math.PI / 180;

function crewGame(initial: InitialConditions) {
  const c = new Controller(new Simulation(initial));
  c.crewTakesAll();
  return c;
}
const run = (c: Controller, seconds: number) => {
  for (let i = 0; i < seconds * 100; i++) c.step();
};

describe('the depth ahead and the time left', () => {
  it('says how long a steady change takes, not past the target, and nothing while the boat holds its depth', () => {
    const f = new DepthForecast();
    for (let t = 0; t <= 20; t++) f.add(t, 0.5);
    expect(f.timeLeft(40, 100)).toBeCloseTo(120, 6);
    expect(f.ahead(40, 100)).toBeCloseTo(40 + 0.5 * FORECAST.depthAhead, 6);
    expect(f.ahead(90, 100)).toBe(100);
    expect(f.timeLeft(100, 40)).toBeNull(); // the wrong way
    f.add(21, 0.1); // the change is ending
    expect(f.steady).toBe(false);
    expect(f.timeLeft(99, 110)).toBeNull();
    const still = new DepthForecast();
    for (let t = 0; t <= 20; t++) still.add(t, 0.01);
    expect(still.ahead(50, 50)).toBeNull();
    f.add(0, 0); // another boat, its clock at zero
    expect(f.rate).toBe(0);
  });

  it('is about right for a real change of depth', () => {
    const c = crewGame({ depth: 50, designTrim: true, speed: 8 * KN });
    c.submit({ kind: 'setSpeed', knots: 8 }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: 110 }, 'keyboard');
    const f = new DepthForecast();
    let said: { at: number; left: number } | null = null;
    let there: number | null = null;
    for (let i = 0; i < 300 * 100 && there === null; i++) {
      c.step();
      const k = c.sim.kinematics();
      if (i % 10 === 0) f.add(c.sim.t, k.depthRate);
      const left = f.timeLeft(k.depth, 110);
      if (!said && left !== null && k.depth > 65) said = { at: c.sim.t, left };
      if (Math.abs(k.depth - 110) < 3) there = c.sim.t;
    }
    expect(said).not.toBeNull();
    expect(there).not.toBeNull();
    expect(Math.abs(said!.left - (there! - said!.at))).toBeLessThan(0.35 * said!.left);
  });

  it('writes tens of seconds and whole minutes', () => {
    expect([timeText(4), timeText(42), timeText(170)]).toEqual(['~10 s', '~40 s', '~3 min']);
  });
});

describe('the track ahead on the chart', () => {
  it('follows the current and the ordered speed', () => {
    const p = forecastTrack({ at: [0, 0], heading: 0, course: 0, turnRate: 0, speed: 0, goalSpeed: 0, current: [0, 0.5] });
    expect(p.at(-1)).toEqual({ t: 180, at: [0, 90] });
    for (const m of FORECAST.marks) expect(p.some((x) => x.t === m)).toBe(true);
  });

  it('is near where the boat goes: a turn at 8 knots with the current, one, two and three minutes on', () => {
    const c = crewGame({ depth: 40, designTrim: true, speed: 8 * KN, heading: 0 });
    c.submit({ kind: 'setSpeed', knots: 8 }, 'keyboard');
    c.submit({ kind: 'setHeading', heading: 100 }, 'keyboard');
    c.step();
    const t = c.sim.telemetry();
    const track = forecastTrack({ at: [t.position[0], t.position[1]], heading: t.heading, course: 100, turnRate: t.r, speed: t.u, goalSpeed: 8 * KN, current: [t.current[0], t.current[1]] });
    for (const m of FORECAST.marks) {
      run(c, 60);
      const p = track.find((x) => x.t === m)!.at;
      expect(Math.hypot(c.sim.y[0]! - p[0], c.sim.y[1]! - p[1]), `${m} s`).toBeLessThan(0.15 * m * 8 * KN + 20);
    }
  });

  it('the stopping distance follows the trials', () => {
    for (const [v, d] of STOPPING) expect(stoppingDistance(v)).toBeCloseTo(d, 9);
    expect(stoppingDistance(10)).toBeGreaterThan(stoppingDistance(8));
    expect(stoppingDistance(-3)).toBe(0);
  });

  it('a tap gives the course to that point, but not on the boat itself', () => {
    expect(chartCourse(0.5, 0.1, 400, 300)).toBe(0);
    expect(chartCourse(0.9, 0.5, 400, 300)).toBe(90);
    expect(chartCourse(0.25, 0.5 + 100 / 300, 400, 300)).toBe(225);
    expect(chartCourse(0.51, 0.5, 400, 300)).toBeNull();
  });
});

describe('the least water under the hull', () => {
  it('counts the bow when it is down, amidships on an even keel', () => {
    const level = new Simulation({ depth: 50 });
    expect(level.telemetry().leastUnderKeel).toBeLessThanOrEqual(level.telemetry().depthUnderKeel + 1e-9);
    // The deep has an even bottom: the bow is ~30 m · sin 15° lower there.
    const down = new Simulation({ area: 'atlantic', depth: 50 });
    const y = down.y.slice();
    y.set(quatFromEuler(0, -15 * DEG, 0), IDX.QUAT);
    down.y = y;
    const t = down.telemetry();
    expect(t.pitch).toBeCloseTo(-15 * DEG, 6);
    expect(t.depthUnderKeel - t.leastUnderKeel).toBeGreaterThan(3);
    expect(t.depthUnderKeel - t.leastUnderKeel).toBeLessThan(10);
  });
});

describe('dragging', () => {
  const setUp = (along: 'x' | 'y' | 'both') => {
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({ left: 100, top: 100, width: 100, height: 200, right: 200, bottom: 300, x: 100, y: 100, toJSON: () => ({}) });
    const seen: (number | null)[] = [];
    const commit = vi.fn();
    bindDrag(el, (_x, y) => y, (v) => seen.push(v), commit, { along });
    const ev = (type: string, x: number, y: number, button = 0) => el.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, button, bubbles: true }));
    return { ev, seen, commit };
  };

  it('let go far to the side it gives no order; past the end it does', () => {
    const { ev, seen, commit } = setUp('y');
    ev('pointerdown', 150, 200);
    ev('pointermove', 200 + DRAG_CANCEL + 5, 200);
    expect(seen.at(-1)).toBeNull();
    ev('pointerup', 200 + DRAG_CANCEL + 5, 200);
    expect(commit).not.toHaveBeenCalled();
    ev('pointerdown', 150, 200);
    ev('pointermove', 150, 90);
    ev('pointerup', 150, 90);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('Esc undoes it, before the page sees the key, and the right button does nothing', () => {
    const { ev, seen, commit } = setUp('y');
    const page = vi.fn();
    window.addEventListener('keydown', page);
    ev('pointerdown', 150, 200);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(seen.at(-1)).toBeNull();
    ev('pointerup', 150, 200);
    expect(commit).not.toHaveBeenCalled();
    expect(page).not.toHaveBeenCalled();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); // no drag: the page's own Esc
    expect(page).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', page);
    ev('pointerdown', 150, 200, 2);
    ev('pointerup', 150, 200, 2);
    expect(commit).not.toHaveBeenCalled();
  });
});

describe('the helm', () => {
  afterEach(() => document.body.replaceChildren());
  const setUp = () => {
    const c = crewGame({ depth: 30, designTrim: true });
    const root = document.createElement('div');
    document.body.append(root);
    const ctx: HelmContext = { ctrl: c, waypoint: null };
    const update = createHelm(root, () => ctx);
    update(c.sim.telemetry(), ctx);
    return { c, root, titled: (t: string) => root.querySelector<HTMLButtonElement>(`button[title="${t}"]`)! };
  };
  const key = (el: Element, k: string, repeat = false) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, repeat }));

  it('shows no deeper target than the safety net allows while the finger is down', () => {
    const { c, root } = setUp();
    const scale = root.querySelector<HTMLElement>('.helm-depth-scale')!;
    scale.getBoundingClientRect = () => ({ left: 0, top: 0, width: 50, height: 200, right: 50, bottom: 200, x: 0, y: 0, toJSON: () => ({}) });
    const down = () => scale.dispatchEvent(new MouseEvent('pointerdown', { clientX: 25, clientY: 200, bubbles: true }));
    down();
    expect(root.querySelector('.helm-depth .helm-readout')!.textContent).toContain(`→ ${MAX_DIVE_DEPTH} m`);
    scale.dispatchEvent(new MouseEvent('pointercancel', { bubbles: true }));
    c.options.crew.safetyNet = false;
    down();
    expect(root.querySelector('.helm-depth .helm-readout')!.textContent).toContain('→ 300 m');
  });

  it('▲ 5 and ▼ 5 change the depth target by five metres', () => {
    const { c, titled } = setUp();
    c.submit({ kind: 'setDepth', depth: 60 }, 'keyboard');
    c.step();
    titled('Djupmålet 5 m djupare').dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    titled('Djupmålet 5 m djupare').dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    c.step();
    expect(c.setpoints.depth).toBe(65);
  });

  it('a click without a press (Enter, the space bar, a screen reader) orders once, and a press is not doubled by its click', () => {
    const { c, titled } = setUp();
    const b = titled(`Periskopdjup, ${PERISCOPE_DEPTH} m: i ytläge dyker besättningen dit`);
    const submit = vi.spyOn(c, 'submit');
    b.click();
    expect(submit).toHaveBeenCalledTimes(1);
    b.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    b.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    b.click();
    expect(submit).toHaveBeenCalledTimes(2);
    // The right button is the browser's.
    b.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 2 }));
    expect(submit).toHaveBeenCalledTimes(2);
  });

  it('the space bar presses the button reached with Tab, and holds the course otherwise', () => {
    const { c, titled } = setUp();
    bindKeyboard(() => c, new ViewState());
    const submit = vi.spyOn(c, 'submit');
    const b = titled('Mot bojen') ?? titled('Djupmålet 5 m djupare');
    window.dispatchEvent(new MouseEvent('pointerdown'));
    expect(key(b, ' ')).toBe(false); // taken by the game
    expect(submit).toHaveBeenCalledWith({ kind: 'holdCourse' }, 'keyboard');
    submit.mockClear();
    key(document.body, 'Tab');
    expect(key(b, ' ')).toBe(true); // left to the button
    expect(submit).not.toHaveBeenCalled();
    expect(key(b, 'Enter', true)).toBe(false); // a held Enter does not click on and on
    window.dispatchEvent(new MouseEvent('pointerdown'));
  });
});

describe('the instrument panel in expert mode', () => {
  it('keeps the pitch, the rudder and the planes in place whoever has them', () => {
    const c = crewGame({ depth: 30 });
    const duties = c.duties();
    const steering = (d: typeof duties) => instrumentLayout(d, false, true).main.filter((id) => ['pitch', 'rudder', 'planes'].includes(id));
    const all = instrumentLayout(duties, false, true).main;
    for (const d of [duties, { ...duties, depth: false }, { ...duties, heading: false }, { ...duties, depth: false, heading: false }]) {
      expect(steering(d)).toEqual(['pitch', 'rudder', 'planes']);
      expect(instrumentLayout(d, false, true).main).toEqual(all);
    }
    expect(instrumentLayout(duties).main).not.toContain('rudder');
  });
});
