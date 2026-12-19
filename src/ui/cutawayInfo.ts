/**
 * The cutaway's information box: the tapped space's name, what is there and
 * its live state from the telemetry. Pure (no DOM), tested in tests/cutaway.test.ts.
 */
import type { SubmarineConfig } from '../sim/config/submarine';
import type { Telemetry } from '../sim/simulation';
import { OUTSIDE, spaces } from '../render/interior';
import { shown, tr } from '../i18n/lang';

export interface CutawayInfo {
  title: string;
  description: string;
  /** Live values, one per line. */
  lines: string[];
}

const DEG = 180 / Math.PI;
const f = (v: number, d = 0) => v.toFixed(d).replace('.', ',');
const litres = (m3: number) => `${shown(f(Math.abs(m3) * 1000))} l`;

/** What the box says about a space (interior.ts ids), or null for an unknown id. */
export function cutawayInfo(
  cfg: SubmarineConfig,
  id: string,
  t: Telemetry,
  extra: { bridgeManned: boolean },
): CutawayInfo | null {
  const space = spaces(cfg).find((s) => s.id === id);
  if (!space) return null;
  const lines: string[] = [];
  const tank = t.tanks.find((x) => x.id === id);
  if (tank) {
    lines.push(tr`Fylld ${f(tank.fill * 100)} %: ${tank.volume >= 50 ? `${shown(f(tank.water, 1))} ${tr`av`} ${shown(f(tank.volume))} m³` : `${litres(tank.water)} ${tr`av`} ${litres(tank.volume)}`}`);
    if (tank.ventOpen) lines.push(tr`Ventilerna är öppna: vatten strömmar in, luften går ut.`);
    if (tank.blowOpen) lines.push(tr`Blåses med tryckluft.`);
    if (tank.kind === 'trim' && t.trimRemaining !== 0) lines.push(tr`Trimpumpen går: ${litres(t.trimRemaining)} kvar ${t.trimRemaining > 0 ? tr`förut` : tr`akterut`}.`);
    if (tank.kind === 'compensating' && t.compRemaining !== 0) lines.push(tr`Kompenseringspumpen går: ${litres(t.compRemaining)} kvar ${t.compRemaining > 0 ? tr`in` : tr`ut`}.`);
  } else if (space.kind === 'compartment') {
    // Sea pressure on the pressure hull: about 1 bar per 10 m.
    lines.push(tr`Tryck på skrovet: ${f(1 + Math.max(0, t.depth) * 0.1, 1)} bar (${f(t.depth)} m djup).`);
    const flood = t.compartments.find((c) => c.id === id);
    if (flood && flood.holeArea > 0) lines.push(tr`Läckage: ${f(flood.inflow * 1000)} l/s strömmar in. Besättningen tätar.`);
    if (flood && flood.water > 0.001) lines.push(tr`Vatten i rummet: ${f(flood.water, 1)} m³ (${f((flood.water / flood.volume) * 100)} %).${t.drainPumpRunning ? tr` Länspumpen går.` : ''}`);
    if (id === 'control') {
      lines.push(tr`HP-luft: ${f(t.airPressure / 1e5)} bar.`);
      if (t.trimRemaining !== 0 || t.compRemaining !== 0) lines.push(tr`Pumparna går.`);
    }
    if (id === 'living') {
      const p = t.batteryPower;
      lines.push(tr`Batteriet: ${f(t.battery * 100)} %, ${p < -1000 ? tr`laddas med ${f(-p / 1000)} kW` : tr`${f(p / 1000)} kW ut`}.`);
    }
    if (id === 'engine') {
      lines.push(
        t.dieselRunning
          ? tr`Dieslarna går: ${f(t.generatorPower / 1000)} kW till batteriet och motorn.`
          : t.dieselOrdered
            ? tr`Dieslarna väntar på luft: hissa snorkeln eller gå till ytläge.`
            : tr`Dieslarna står still.`,
      );
      lines.push(t.snorkel > 0.99 ? (t.inductionAir ? tr`Snorkeln: uppe, luft kommer in.` : tr`Snorkeln: uppe, huvudventilen stängd.`) : t.snorkel < 0.01 ? tr`Snorkeln: nere.` : tr`Snorkeln: ${f(t.snorkel * 100)} % uppe.`);
    }
    if (id === 'motor') lines.push(tr`Huvudmotorn: ${f(t.rps * 60)} rpm, ${f(t.shaftPower / 1000)} kW.`);
  } else if (id === 'sail') {
    lines.push(t.periscope > 0.99 ? tr`Periskopet: uppe.` : t.periscope < 0.01 ? tr`Periskopet: nere.` : tr`Periskopet: ${f(t.periscope * 100)} % uppe.`);
    lines.push(t.snorkel > 0.99 ? tr`Snorkeln: uppe.` : t.snorkel < 0.01 ? tr`Snorkeln: nere.` : tr`Snorkeln: ${f(t.snorkel * 100)} % uppe.`);
    lines.push(extra.bridgeManned ? tr`Bryggan: bemannad.` : tr`Bryggan: utrymd.`);
  } else if (id === 'aftPeak') {
    lines.push(tr`Roder: ${f(t.rudder * DEG, 1)}°, djuproder: ${f(t.sternPlanes * DEG, 1)}°.`);
    lines.push(tr`Propellern: ${f(t.rps * 60)} rpm.`);
  } else if (id in OUTSIDE) {
    lines.push(tr`Fritt flödande: fylls med vatten när ubåten dyker.`);
  }
  return { title: shown(space.name), description: shown(space.description), lines };
}

/** Body x [m] to centre the cutaway on for a space. */
export function spaceCentre(cfg: SubmarineConfig, id: string): number | undefined {
  const c = cfg.compartments.find((x) => x.id === id);
  if (c) return (c.xRange[0] + c.xRange[1]) / 2;
  const tk = cfg.tanks.find((x) => x.id === id);
  if (tk) return tk.position[0];
  const o = OUTSIDE[id as keyof typeof OUTSIDE];
  return o ? (o.xRange[0] + o.xRange[1]) / 2 : undefined;
}
