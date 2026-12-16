/**
 * The radar on the radar mast. Transmitting with the antenna above the
 * water, every sweep (`SENSORS.radar.sweep`) gives an echo from each vessel
 * inside the radar horizon between the antenna and the vessel's mast
 * (4.12·(√h₁ + √h₂) km). Small boats hide in the sea clutter close in, in a
 * rough sea. An echo gives a range and a bearing.
 *
 * Deterministic: the errors are fixed functions of time.
 */
import { SENSORS } from '../sim/config/sensors';
import type { Controller } from './controller';

const R = SENSORS.radar;
const DEG = Math.PI / 180;

/** The radar horizon [m] between two antennas `h1` and `h2` metres above the water. */
export const radarHorizon = (h1: number, h2: number): number => 4120 * (Math.sqrt(Math.max(0, h1)) + Math.sqrt(Math.max(0, h2)));

export interface RadarEcho {
  vesselId: string;
  /** Measured true bearing [deg] and range [m]. */
  bearing: number;
  range: number;
}

/** A fixed pseudo-random value in −1…1 (deterministic measurement noise). */
const noise = (t: number, key: number) => Math.sin(t * 0.83 + key * 1.7) * Math.cos(t * 0.37 + key * 0.9);

export class Radar {
  /** Ordered to transmit (it does while the antenna is above the water). */
  transmitting = false;
  /** Echoes of the last sweep, and when it was. */
  echoes: RadarEcho[] = [];
  lastSweep = -Infinity;
  private steps = 0;
  private announced = false;

  constructor(private readonly ctrl: Controller) {}

  /** Height of the antenna above the water [m] (≤ 0: under water). */
  antennaHeight(): number {
    const sim = this.ctrl.sim;
    return sim.actuators.radar > 0.99 ? -sim.bodyPointDepth(sim.radarHead()) : 0;
  }

  /** True while the radar is on the air. */
  get active(): boolean {
    return this.transmitting && this.antennaHeight() > 0;
  }

  /** Call once per simulation step; works once a second, and sweeps every `sweep` seconds. */
  update(dt: number): void {
    if (this.steps++ % Math.round(1 / dt) !== 0) return;
    const c = this.ctrl;
    const sim = c.sim;
    const now = sim.t;
    const h = this.antennaHeight();
    if (h <= 0) {
      if (this.echoes.length) this.echoes = [];
      this.announced = false;
      return;
    }
    if (!this.transmitting) {
      this.echoes = [];
      this.announced = false;
      return;
    }
    if (now - this.lastSweep < R.sweep - 1e-9) return;
    this.lastSweep = now;
    this.sweep(h, now);
  }

  private sweep(h: number, now: number): void {
    const c = this.ctrl;
    const hs = c.sim.sea.hs;
    const echoes: RadarEcho[] = [];
    for (const k of c.world.contacts(c.sim)) {
      const v = k.vessel;
      if (k.range > Math.min(R.maxRange, radarHorizon(h, R.targetHeight[v.def.kind] ?? 10))) continue;
      if (hs > R.clutterWave && (v.def.kind === 'fishing' || v.def.kind === 'sail') && k.range < R.clutterRange) continue;
      const key = v.def.id.length * 7 + v.def.id.charCodeAt(0);
      const range = k.range * (1 + R.rangeError * noise(now, key));
      const bearing = k.bearing + R.bearingError * noise(now, key + 3);
      echoes.push({ vesselId: v.def.id, bearing: ((bearing / DEG) % 360 + 360) % 360, range });
    }
    // The other boats in a shared world: the sail on the surface, or a mast, above the water.
    for (const k of c.world.subContacts(c.sim)) {
      const o = k.sim;
      const s = o.cfg.hull.sail;
      let top = -o.bodyPointDepth([s.position[0], 0, s.position[2] - s.height / 2]);
      if (o.actuators.periscope > 0.5) top = Math.max(top, -o.bodyPointDepth(o.periscopeHead()));
      if (o.actuators.snorkel > 0.5) top = Math.max(top, -o.bodyPointDepth(o.snorkelHead()));
      if (o.actuators.radar > 0.5) top = Math.max(top, -o.bodyPointDepth(o.radarHead()));
      if (top < R.submarineMinHeight || k.range > Math.min(R.maxRange, radarHorizon(h, top))) continue;
      // Small in the clutter, like a fishing boat.
      if (hs > R.clutterWave && k.range < R.clutterRange) continue;
      const key = k.id.length * 7 + k.id.charCodeAt(k.id.length - 1);
      const range = k.range * (1 + R.rangeError * noise(now, key));
      const bearing = k.bearing + R.bearingError * noise(now, key + 3);
      echoes.push({ vesselId: k.id, bearing: ((bearing / DEG) % 360 + 360) % 360, range });
    }
    this.echoes = echoes;
    if (!this.announced) {
      this.announced = true;
      c.addLog(echoes.length ? `Radar: ${echoes.length} ${echoes.length === 1 ? 'eko' : 'ekon'}, närmast ${km(Math.min(...echoes.map((e) => e.range)))}.` : 'Radar: inga ekon.', 'info');
    }
  }
}

const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m)} m`);
