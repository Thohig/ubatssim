/**
 * The details under the plan line (index.ts): Manöver (what the crew does
 * and why, with the planes, rudder and shaft), and the panels Ballast, Trim,
 * Fart and El with each system's state. The buttons that take the
 * manoeuvre over by hand (rows marked `helm-hand`) show only in expert mode
 * (`Controller.options.expert`); a button gives an ordinary order, which
 * takes the system over from the crew (the order registry's `effects`), and
 * the panel's header (index.ts) hands it back. Nödblåsning in the Ballast
 * panel is the exception: its orders leave the ballast to whoever has it.
 */
import type { BoatView } from '../../control/boatView';
import type { CrewSystem } from '../../control/crew';
import { MANOEUVRE_NAME } from '../../control/conn';
import { LIMITS } from '../../control/parser';
import type { Telemetry } from '../../sim/simulation';
import { shown, tr } from '../../i18n/lang';
import { T } from '../../i18n/mark';
import { h } from '../dom';
import { submitEmergencyBlow } from '../keyboard';
import { DEG, fmt, setText } from './mappings';

export type Panel = 'manoeuvre' | 'ballast' | 'trim' | 'speed' | 'power';
export const PANELS: readonly Panel[] = ['manoeuvre', 'ballast', 'trim', 'speed', 'power'];
/** The system a panel shows (null: the manoeuvre as a whole, which the crew handles outside expert mode). */
export const PANEL_SYSTEM: Record<Panel, CrewSystem | null> = { manoeuvre: null, ballast: 'ballast', trim: 'trim', speed: 'speed', power: 'charging' };
export const PANEL_TITLE: Record<Panel, string> = { manoeuvre: T`Manöver`, ballast: T`Ballast`, trim: T`Trim`, speed: T`Fart`, power: T`El` };

/** A button that acts once on press (no repeat). */
export type TapButton = (label: string, title: string, run: (c: BoatView) => void, className?: string) => HTMLButtonElement;

export interface PanelView {
  el: HTMLElement;
  update(t: Telemetry, c: BoatView): void;
}

/** The five panels, built with the helm's button factory. */
export function createPanels(tapButton: TapButton): Record<Panel, PanelView> {
  return { manoeuvre: manoeuvrePanel(), ballast: ballastPanel(tapButton), trim: trimPanel(tapButton), speed: speedPanel(tapButton), power: powerPanel(tapButton) };
}

const bearing = (deg: number) => String(Math.round(((deg % 360) + 360) % 360) % 360).padStart(3, '0');
const angle = (deg: number, pos: string, neg: string) => (Math.abs(deg) < 0.5 ? '0°' : `${Math.round(Math.abs(deg))}° ${deg > 0 ? pos : neg}`);

/**
 * Manöver: what the crew does now and why (conn.ts `plan()`), and how: the depth, speed and course
 * goals the autopilot steers for and the planes, rudder and shaft it gives.
 */
function manoeuvrePanel(): PanelView {
  const mode = h('b', { class: 'helm-plan-name' });
  const text = h('span');
  const details = h('ul', { class: 'helm-plan-details' });
  const row = (label: string) => {
    const value = h('span', { class: 'helm-panel-value' });
    return { el: h('div', { class: 'helm-panel-row' }, h('span', { class: 'helm-panel-label' }, label), value), value };
  };
  const depth = row(tr`Djup`);
  const speed = row(tr`Fart`);
  const course = row(tr`Kurs`);
  const planes = row(tr`Djuproder`);
  const rudder = row(tr`Roder`);
  const shaft = row(tr`Varv`);
  const el = h(
    'div',
    { class: 'helm-panel-body', hidden: true },
    h('div', { class: 'helm-plan-now' }, mode, ' ', text),
    details,
    depth.el,
    speed.el,
    course.el,
    planes.el,
    rudder.el,
    shaft.el,
  );
  let lastDetails = '';
  return {
    el,
    update(t: Telemetry, c: BoatView) {
      const p = c.conn.plan();
      setText(mode, shown(MANOEUVRE_NAME[p.mode]));
      setText(text, shown(p.text));
      const key = p.details.join('\n');
      if (key !== lastDetails) {
        lastDetails = key;
        details.replaceChildren(...p.details.map((d) => h('li', null, shown(d))));
      }
      const kn = (t.u * 3600) / 1852;
      const goal = c.ap.depth ? (c.surfaceHold ? tr`yta` : `${Math.round(c.depthGoal)} m`) : 'hand';
      setText(depth.value, `${fmt(t.depth)} m → ${goal} · ${tr`stamp`} ${fmt(t.pitch * DEG)}°`);
      const run = c.crewSpeed()?.knots ?? (c.ap.speed ? c.setpoints.speed : null);
      setText(speed.value, `${kn < -0.05 ? `${tr`back`} ${fmt(-kn)}` : fmt(Math.max(0, kn))} ${tr`knop`}${run === null ? ' · hand' : ` → ${run < 0 ? `${tr`back`} ${fmt(-run)}` : fmt(run)} ${tr`knop`}`}`);
      setText(course.value, `${bearing(t.heading * DEG)}°${c.ap.heading ? ` → ${bearing(c.ascent.headingGoal() ?? c.setpoints.heading)}°` : ' · hand'} · ${tr`gir`} ${fmt(t.r * DEG)}°/s`);
      setText(planes.value, angle(t.sternPlanes * DEG, tr`ned`, tr`upp`));
      setText(rudder.value, angle(t.rudder * DEG, tr`SB`, tr`BB`));
      setText(shaft.value, `${Math.round(t.rps * 60)} rpm · ${Math.round(t.shaftPower / 1000)} kW`);
    },
  };
}

/** A labelled level bar. */
export function level(label: string) {
  const text = h('span');
  const fill = h('div', { class: 'fill' });
  const flags = h('span', { class: 'flags' });
  return {
    el: h('div', { class: 'helm-level' }, h('div', { class: 'tank-name' }, h('span', null, label), h('span', null, flags, ' ', text)), h('div', { class: 'bar' }, fill)),
    set(value: string, frac: number, flag = '') {
      setText(text, value);
      setText(flags, flag);
      fill.style.width = `${Math.max(0, Math.min(1, frac)) * 100}%`;
    },
  };
}

function ballastPanel(tapButton: TapButton): PanelView {
  const group = (g: 'fwd' | 'aft' | 'all', label: string) =>
    h(
      'div',
      { class: 'helm-panel-row helm-hand' },
      h('span', { class: 'helm-panel-label' }, label),
      tapButton(tr`Fyll`, tr`Fyll huvudballast ${label.toLowerCase()}`, (c) => c.submit({ kind: 'mainBallast', action: 'flood', group: g }, 'touch')),
      tapButton(tr`Blås`, tr`Blås huvudballast ${label.toLowerCase()}`, (c) => c.submit({ kind: 'mainBallast', action: 'blow', group: g }, 'touch')),
      tapButton(tr`Stäng`, tr`Stäng huvudballast ${label.toLowerCase()}`, (c) => c.submit({ kind: 'mainBallast', action: 'shut', group: g }, 'touch')),
    );
  const fwd = level(tr`Huvudballast för`);
  const aft = level(tr`Huvudballast akter`);
  const air = level(tr`HP-luft`);
  const bridgeState = h('span', { class: 'helm-panel-label' });
  let manned = false;
  const bridgeBtn = tapButton('', '', (c) => c.submit({ kind: 'bridge', manned: !manned }, 'touch'));
  // Blows both tanks at any depth, full ahead, the surface as the target; the crew keeps the ballast.
  const emergency = tapButton(tr`Nödblåsning`, tr`Nödblåsning: blås båda huvudballasttankarna på vilket djup som helst, full fart och djupmålet ytan (Shift + S)`, (c) => submitEmergencyBlow(c, 'touch'), 'helm-emergency');
  const el = h(
    'div',
    { class: 'helm-panel-body', hidden: true },
    h('div', { class: 'helm-panel-row' }, emergency),
    fwd.el,
    aft.el,
    group('fwd', tr`För`),
    group('aft', tr`Akter`),
    group('all', tr`Båda`),
    h('div', { class: 'helm-panel-row' }, bridgeState, bridgeBtn),
    air.el,
  );
  return {
    el,
    update(t: Telemetry, c: BoatView) {
      const tank = (id: string) => t.tanks.find((x) => x.id === id);
      for (const [lv, id] of [
        [fwd, 'mbt_fwd'],
        [aft, 'mbt_aft'],
      ] as const) {
        const x = tank(id);
        if (x) lv.set(`${Math.round(x.fill * 100)} %`, x.fill, x.blowOpen ? tr`BLÅS` : x.ventOpen ? tr`VENT` : '');
      }
      air.set(`${Math.round(t.airPressure / 1e5)} bar`, t.airPressure / c.sim.cfg.air.bottlePressure, t.compressor ? tr`KOMPR` : '');
      manned = c.bridgeManned;
      setText(bridgeState, manned ? tr`Bryggan: bemannad` : tr`Bryggan: utrymd`);
      setText(bridgeBtn, manned ? tr`Klart bryggan` : tr`Bemanna`);
      bridgeBtn.title = manned ? tr`Klart bryggan: utrym den före dykning` : tr`Bemanna bryggan (bara i ytläge)`;
    },
  };
}

function trimPanel(tapButton: TapButton): PanelView {
  const net = h('span', { class: 'helm-panel-value' });
  const pumps = h('span', { class: 'helm-panel-value' });
  const fwd = level(tr`Trimtank för`);
  const aft = level(tr`Trimtank akter`);
  const comp = level(tr`Kompenseringstank`);
  const step = (label: string, title: string, order: (n: number) => Parameters<BoatView['submit']>[0], n: number) =>
    tapButton(label, title, (c) => c.submit(order(n), 'touch'));
  const el = h(
    'div',
    { class: 'helm-panel-body', hidden: true },
    h('div', { class: 'helm-panel-row' }, h('span', { class: 'helm-panel-label' }, tr`Flytkraft`), net),
    h('div', { class: 'helm-panel-row' }, h('span', { class: 'helm-panel-label' }, tr`Pumpar`), pumps),
    comp.el,
    h(
      'div',
      { class: 'helm-panel-row helm-hand' },
      h('span', { class: 'helm-panel-label' }, tr`Kompensera`),
      step(tr`In 100`, tr`Kompensera in 100 liter`, (n) => ({ kind: 'compensate', litres: n }), 100),
      step(tr`In 500`, tr`Kompensera in 500 liter`, (n) => ({ kind: 'compensate', litres: n }), 500),
      step(tr`Ut 100`, tr`Kompensera ut 100 liter`, (n) => ({ kind: 'compensate', litres: -n }), 100),
      step(tr`Ut 500`, tr`Kompensera ut 500 liter`, (n) => ({ kind: 'compensate', litres: -n }), 500),
    ),
    fwd.el,
    aft.el,
    h(
      'div',
      { class: 'helm-panel-row helm-hand' },
      h('span', { class: 'helm-panel-label' }, tr`Trimma`),
      step(tr`För 100`, tr`Trimma 100 liter förut`, (n) => ({ kind: 'trim', litres: n }), 100),
      step(tr`För 500`, tr`Trimma 500 liter förut`, (n) => ({ kind: 'trim', litres: n }), 500),
      step(tr`Akter 100`, tr`Trimma 100 liter akterut`, (n) => ({ kind: 'trim', litres: -n }), 100),
      step(tr`Akter 500`, tr`Trimma 500 liter akterut`, (n) => ({ kind: 'trim', litres: -n }), 500),
    ),
  );
  return {
    el,
    update(t: Telemetry) {
      const kg = t.netBuoyancy / 9.80665;
      const state = t.submergedFraction <= 0.999 ? tr`ytläge` : kg < -100 ? tr`tung` : kg > 100 ? tr`lätt` : tr`neutral`;
      setText(net, `${kg > 0 ? '+' : ''}${Math.round(kg)} kg · ${state} · ${tr`stamp`} ${fmt(t.pitch * DEG)}°`);
      const parts = [
        t.compRemaining !== 0 ? tr`kompensering ${Math.round(Math.abs(t.compRemaining) * 1000)} l kvar` : '',
        t.trimRemaining !== 0 ? tr`trim ${Math.round(Math.abs(t.trimRemaining) * 1000)} l kvar` : '',
      ].filter(Boolean);
      setText(pumps, parts.length ? parts.join(' · ') : tr`stilla`);
      const tank = (id: string) => t.tanks.find((x) => x.id === id);
      for (const [lv, id] of [
        [fwd, 'trim_fwd'],
        [aft, 'trim_aft'],
        [comp, 'comp'],
      ] as const) {
        const x = tank(id);
        if (x) lv.set(`${Math.round(x.water * 1000)} l`, x.fill);
      }
    },
  };
}

/** Battery, diesels and snorkel, and the leaks with the drain pump. */
function powerPanel(tapButton: TapButton): PanelView {
  const battery = level(tr`Batteri`);
  const load = h('span', { class: 'helm-panel-value' });
  const diesel = h('span', { class: 'helm-panel-value' });
  const snorkel = h('span', { class: 'helm-panel-value' });
  const drain = h('span', { class: 'helm-panel-value' });
  const leaks = h('div', { class: 'helm-leaks' });
  const doors = h('span', { class: 'helm-panel-value' });
  const doorBtn = tapButton(tr`Stäng`, tr`Stäng eller öppna de vattentäta dörrarna mellan avdelningarna`, (c) => c.submit({ kind: 'doors', shut: !c.sim.commands.doorsShut }, 'touch'));
  // The drain pump's first choice: the wettest, or one compartment after another.
  const drainFirst = tapButton(tr`det blötaste`, tr`Välj vilken avdelning länspumpen tar först`, (c) => {
    const ids = [null, ...c.sim.systems.flooding.compartments.map((x) => x.id)];
    // The telemetry, not the drain pump: in the shared world the boat is a mirror whose systems are not stepped.
    const next = ids[(ids.indexOf(c.sim.telemetry().drainTarget) + 1) % ids.length] ?? null;
    c.submit({ kind: 'drain', compartment: next }, 'touch');
  });
  const el = h(
    'div',
    { class: 'helm-panel-body', hidden: true },
    battery.el,
    h('div', { class: 'helm-panel-row' }, h('span', { class: 'helm-panel-label' }, tr`Last`), load),
    h(
      'div',
      { class: 'helm-panel-row' },
      h('span', { class: 'helm-panel-label' }, tr`Snorkel`),
      snorkel,
      tapButton(tr`Upp`, tr`Hissa snorkeln`, (c) => c.submit({ kind: 'snorkel', up: true }, 'touch')),
      tapButton(tr`Ned`, tr`Sänk snorkeln`, (c) => c.submit({ kind: 'snorkel', up: false }, 'touch')),
    ),
    h(
      'div',
      { class: 'helm-panel-row' },
      h('span', { class: 'helm-panel-label' }, tr`Diesel`),
      diesel,
      tapButton(tr`Start`, tr`Starta dieslarna`, (c) => c.submit({ kind: 'diesel', on: true }, 'touch')),
      tapButton(tr`Stopp`, tr`Stoppa dieslarna`, (c) => c.submit({ kind: 'diesel', on: false }, 'touch')),
    ),
    h('div', { class: 'helm-panel-row' }, h('span', { class: 'helm-panel-label' }, tr`Dörrar`), doors, doorBtn),
    h('div', { class: 'helm-panel-row' }, h('span', { class: 'helm-panel-label' }, tr`Läns`), drain),
    h('div', { class: 'helm-panel-row' }, h('span', { class: 'helm-panel-label' }, tr`Länsa först`), drainFirst),
    leaks,
  );
  const leakRows = new Map<string, ReturnType<typeof level>>();
  return {
    el,
    update(t: Telemetry) {
      const p = t.batteryPower;
      battery.set(`${Math.round(t.battery * 100)} %`, t.battery, p < -1000 ? tr`LADDAS` : t.battery < 0.15 ? tr`LÅGT` : '');
      setText(load, `${Math.round(t.electricalLoad / 1000)} kW${p < -1000 ? tr` · laddar ${Math.round(-p / 1000)} kW` : ''}`);
      setText(diesel, t.dieselRunning ? tr`går, ${Math.round(t.generatorPower / 1000)} kW` : t.dieselOrdered ? tr`väntar på luft` : tr`stopp`);
      setText(
        snorkel,
        t.snorkel > 0.99 ? (t.inductionAir ? tr`uppe, luft` : tr`uppe, ventilen stängd`) : t.snorkel < 0.01 ? tr`nere` : `${Math.round(t.snorkel * 100)} %`,
      );
      const shut = t.doors.reduce((a, b) => a + b, 0) / Math.max(1, t.doors.length);
      setText(doors, shut > 0.99 ? tr`stängda` : shut < 0.01 ? tr`öppna` : `${shut > 0.5 ? tr`stängs` : tr`öppnas`}…`);
      setText(doorBtn, shut > 0.5 ? tr`Öppna` : tr`Stäng`);
      const first = t.compartments.find((x) => x.id === t.drainTarget)?.name;
      setText(drainFirst, t.drainTarget ? (first === undefined ? t.drainTarget : shown(first).toLowerCase()) : tr`det blötaste`);
      const wet = t.compartments.filter((x) => x.water > 0.001 || x.holeArea > 0);
      setText(drain, wet.length === 0 ? tr`torrt, ingen läcka` : t.drainPumpRunning ? tr`länspumpen går` : tr`länspumpen orkar inte på det här djupet`);
      for (const x of t.compartments) {
        let row = leakRows.get(x.id);
        const show = x.water > 0.001 || x.holeArea > 0;
        if (show && !row) {
          row = level(shown(x.name));
          leakRows.set(x.id, row);
          leaks.append(row.el);
        }
        if (!row) continue;
        row.el.hidden = !show;
        if (show) row.set(`${fmt(x.water)} m³${x.inflow > 0 ? ` · ${Math.round(x.inflow * 1000)} l/s in` : ''}`, x.water / x.volume, x.holeArea > 0 ? tr`LÄCKA` : '');
      }
    },
  };
}

function speedPanel(tapButton: TapButton): PanelView {
  const speed = h('span', { class: 'helm-panel-value' });
  const rpm = h('span', { class: 'helm-panel-value' });
  const rpmStep = (delta: number) =>
    tapButton(`${tr`Varv`} ${delta > 0 ? '+' : '−'}${Math.abs(delta)}`, `${tr`Propellervarv`} ${delta > 0 ? '+' : '−'}${Math.abs(delta)} rpm`, (c) => {
      const now = Math.round(c.sim.telemetry().rpsCmd * 60);
      const next = Math.max(-LIMITS.maxRpmAstern, Math.min(LIMITS.maxRpm, now + delta));
      c.submit({ kind: 'setRpm', rpm: next }, 'touch');
    });
  const goalRow = h(
    'div',
    { class: 'helm-panel-row helm-speed-goal' },
    h('span', { class: 'helm-panel-label' }, tr`Fartmål`),
    tapButton(tr`−1 knop`, tr`Fartmål 1 knop lägre`, (c) => c.submit({ kind: 'adjustSpeed', deltaKnots: -1 }, 'touch')),
    tapButton(tr`+1 knop`, tr`Fartmål 1 knop högre`, (c) => c.submit({ kind: 'adjustSpeed', deltaKnots: 1 }, 'touch')),
  );
  // "0 rpm", not "Stopp": the telegraph's Stopp takes the way off and leaves the speed to the crew.
  const rpmRow = h(
    'div',
    { class: 'helm-panel-row helm-speed-rpm' },
    h('span', { class: 'helm-panel-label' }, tr`Varv`),
    rpmStep(-10),
    rpmStep(10),
    tapButton('0 rpm', tr`Propellervarv 0`, (c) => c.submit({ kind: 'setRpm', rpm: 0 }, 'touch')),
  );
  const el = h(
    'div',
    { class: 'helm-panel-body', hidden: true },
    h('div', { class: 'helm-panel-row' }, h('span', { class: 'helm-panel-label' }, tr`Fart`), speed),
    h('div', { class: 'helm-panel-row' }, h('span', { class: 'helm-panel-label' }, tr`Varv`), rpm),
    goalRow,
    rpmRow,
  );
  return {
    el,
    update(t: Telemetry, c: BoatView) {
      // Only the controls of whoever handles the speed: no button hands it over unseen (Ta över does).
      goalRow.hidden = !c.ap.speed;
      rpmRow.hidden = c.ap.speed;
      const kn = (t.u * 3600) / 1852;
      setText(speed, kn < -0.05 ? `${tr`back`} ${fmt(-kn)} ${tr`knop`}` : `${fmt(Math.max(0, kn))} ${tr`knop`}`);
      setText(rpm, `${Math.round(t.rps * 60)} rpm (order ${Math.round(t.rpsCmd * 60)}) · ${Math.round(t.shaftPower / 1000)} kW`);
    },
  };
}
