/**
 * The passive sonar. Once a second (deterministic, no randomness), every
 * vessel whose noise reaches the bow array with a signal excess above zero
 * is a contact (S1, S2 …) with a measured true bearing; the bearing error
 * shrinks with the excess. After `CLASSIFY_AFTER` seconds the sonar operator
 * classifies it by its propeller (blades, rpm). A contact not heard for
 * `LOSE_AFTER` seconds is lost.
 *
 * The active sonar (`ping`): one ping gives an echo, a range and a bearing,
 * from every vessel whose echo excess (SL − 2·TL + TS − NL + AG − DT) is
 * above zero.
 *
 * The levels come from the sonar equation in src/sim/acoustics.ts.
 */
import { T } from '../i18n/mark';
import { terrainBlocks } from '../sim/seabed';
import { subReceiverNoise, subSignalExcess, subSourceLevel, transmissionLoss, vesselSourceLevel } from '../sim/acoustics';
import { ACOUSTICS } from '../sim/config/acoustics';
import { AREAS } from '../sim/config/areas';
import { SENSORS } from '../sim/config/sensors';
import type { WreckDef } from '../sim/config/terrain';
import type { Creature } from '../sim/life';
import { IDX_SHAFT } from '../sim/simulation';
import type { SubContactInfo } from '../sim/world';
import { bottomMask, bottomType, type BottomType } from '../sim/seabed';
import { DT } from '../sim/simulation';
import type { VesselKind } from '../sim/vessel';
import type { Controller } from './controller';

/** Seconds of listening before a contact is classified, and without signal before it is lost. */
export const CLASSIFY_AFTER = 20;
export const LOSE_AFTER = 20;
/**
 * A whale calls in bouts with minutes of silence between them (a minke 1 min of every 4): its contact is
 * kept this long without signal [s]. It used to be lost and found again as a new contact, with a new label
 * and a new classification, every few minutes.
 */
export const BIO_LOSE_AFTER = 320;
/** A lost contact heard again within this time [s] gets its old label and classification back. */
export const REMEMBER = 1800;
/** Seconds of waterfall history kept. */
export const HISTORY = 180;
export const CLASS_NAME: Record<VesselKind, string> = { freighter: T`lastfartyg`, ferry: T`färja`, fishing: T`fiskebåt`, sail: T`segelbåt` };

/** What the sonar operator calls a creature once classified. */
export const BIO_NAME = { clicks: T`kaskelot`, song: T`knölval`, pulse: T`vikval`, whistle: T`späckhuggare`, frt: T`sillstim` } as const;
/** How it sounds, for the classification line. */
const BIO_SOUND = { clicks: T`klickljud`, song: T`sång`, pulse: T`låga pulståg`, whistle: T`visslingar`, frt: T`tickande ljud` } as const;

/** The wrecks on the sea bed of an area (part of its terrain). */
export function areaWrecks(c: Controller): readonly WreckDef[] {
  const t = AREAS[c.sim.areaId].terrain;
  return t.kind === 'shelf' ? t.params.wrecks : [];
}

export interface SonarContact {
  label: string;
  /** The vessel's id, or a creature's (`bio`). */
  vesselId: string;
  /** A whale or a fish school, not a ship. */
  bio?: boolean;
  /** Measured true bearing [deg, 0–360). */
  bearing: number;
  /** Signal excess [dB]; larger = stronger. */
  excess: number;
  firstHeard: number;
  lastHeard: number;
  /** "lastfartyg", "färja" … once classified, else null. */
  classified: string | null;
  /** Propeller: blades and shaft speed [rpm], known once classified. */
  blades: number;
  rpm: number;
}

/** One line of the waterfall: the bearings heard at a time. */
export interface SonarSample {
  t: number;
  /** Bearing relative to the bow [deg, −180…180] and signal excess [dB]. */
  marks: { relative: number; excess: number }[];
}

/** "stark", "medel", "svag" for a signal excess [dB]. */
export const strength = (excess: number): string => (excess > 25 ? T`stark` : excess > 10 ? T`medel` : T`svag`);

/** An echo of the boat's own ping. */
export interface PingEcho {
  /** A vessel's or a creature's id, or '' for a wreck or the scattering layer. */
  vesselId: string;
  /** What the operator makes of it when it is not a vessel ("vrak?", "fiskstim?"). */
  what?: string;
  /** The sonar contact it belongs to (S1 …), if any. */
  label: string | null;
  /** Measured true bearing [deg] and range [m]. */
  bearing: number;
  range: number;
}

export class Sonar {
  contacts: SonarContact[] = [];
  /** The echoes of the last ping, its time, and the pings so far (the sound plays one per new ping). */
  echoes: PingEcho[] = [];
  lastPing = -Infinity;
  pings = 0;
  history: SonarSample[] = [];
  /** The submarine's own radiated noise and the noise at its hydrophones [dB] (last update). */
  ownLevel = 0;
  ownNoise = 0;
  private steps = 0;
  private nextLabel = 1;
  /** Lost contacts by vessel or creature id: label, classification and when lost. */
  private readonly lost = new Map<string, { label: string; classified: string | null; at: number }>();

  constructor(private readonly ctrl: Controller) {}

  /** Call once per simulation step; works once a second. */
  update(): void {
    if (this.steps++ % Math.round(1 / DT) !== 0) return;
    const c = this.ctrl;
    const sim = c.sim;
    const t = sim.telemetry();
    const now = sim.t;
    const water = sim.water;
    this.ownLevel = subSourceLevel({ speed: t.u, depth: t.depth, dieselRunning: t.dieselRunning });
    this.ownNoise = subReceiverNoise(t.u, sim.sea.hs);
    const heading = (t.heading * 180) / Math.PI;
    const marks: SonarSample['marks'] = [];

    const here: [number, number, number] = [sim.y[0]!, sim.y[1]!, Math.max(0, t.depth)];
    for (const k of c.world.contacts(c.sim)) {
      const v = k.vessel;
      let tl = transmissionLoss(k.range, Math.max(0, t.depth), 0, water);
      // A ship's propeller and hull sit a few metres down.
      if (this.shadowed(here, [v.state.north, v.state.east, Math.max(1, v.def.draft / 2)])) tl += ACOUSTICS.terrainShadowLoss;
      const excess = subSignalExcess(vesselSourceLevel(v.def, v.state.speed), tl, this.ownNoise);

      if (excess <= 0) continue;
      const truth = (k.bearing * 180) / Math.PI;
      // A deterministic wander of the measured bearing, smaller for a stronger signal [deg].
      const spread = 4 / (1 + excess / 4);
      const bearing = (((truth + spread * Math.sin(now * 0.37 + hash(v.def.id))) % 360) + 360) % 360;
      const contact = this.contacts.find((x) => x.vesselId === v.def.id) ?? this.newContact(v.def.id, false, bearing, excess, now, v.def.blades, Math.round(v.def.propellerRps * 60));
      contact.bearing = bearing;
      contact.excess = excess;
      contact.lastHeard = now;
      if (!contact.classified && now - contact.firstHeard >= CLASSIFY_AFTER) {
        contact.classified = CLASS_NAME[v.def.kind];
        // A ship lying stopped (the depot ship) has no propeller to count: it used to be "4 blad, 0 rpm".
        const propeller = contact.blades && contact.rpm ? T`${contact.blades} blad, ${contact.rpm} rpm` : contact.blades ? T`propellern står still, bara maskinljud` : T`inget propellerljud, bara skrovet i vattnet`;
        c.addLog(T`Sonar: ${contact.label} är troligen ${article(contact.classified)} (${propeller}).`, 'info');
      }
      marks.push({ relative: wrap180(bearing - heading), excess });
    }

    // The other boats in a shared world (none in a world with one boat).
    for (const k of c.world.subContacts(c.sim)) this.hearSub(k, here, heading, marks);
    for (const k of c.world.bioContacts(c.sim)) this.hearCreature(k.creature, k.range, k.bearing, here, heading, marks);

    const gone = (x: SonarContact) => now - x.lastHeard > (x.bio ? BIO_LOSE_AFTER : LOSE_AFTER);
    for (const x of this.contacts.filter(gone)) {
      c.addLog(T`Sonar: ${x.label} tappad.`, 'info');
      this.lost.set(x.vesselId, { label: x.label, classified: x.classified, at: now });
    }
    this.contacts = this.contacts.filter((x) => !gone(x));
    this.history.push({ t: now, marks });
    if (this.history.length > HISTORY) this.history.shift();
  }

  /** Seconds until the sonar may ping again (0 = now). */
  pingWait(): number {
    return Math.max(0, SENSORS.ping.interval - (this.ctrl.sim.t - this.lastPing));
  }

  /**
   * One active ping: echoes with range and bearing from the vessels, the
   * animals and the wrecks within reach. Logs what came back.
   */
  ping(): void {
    const c = this.ctrl;
    const sim = c.sim;
    const P = SENSORS.ping;
    const now = sim.t;
    this.lastPing = now;
    this.pings++;
    const k0 = sim.kinematics();
    const noise = subReceiverNoise(k0.u, sim.sea.hs);
    const echoes: PingEcho[] = [];
    const here: [number, number, number] = [sim.y[0]!, sim.y[1]!, Math.max(0, k0.depth)];
    for (const k of c.world.contacts(c.sim)) {
      const v = k.vessel;
      if (k.range > P.range || v.state.sinking) continue;
      let tl = transmissionLoss(k.range, Math.max(0, k0.depth), Math.max(1, v.def.draft / 2), sim.water);
      if (this.shadowed(here, [v.state.north, v.state.east, Math.max(1, v.def.draft / 2)])) tl += ACOUSTICS.terrainShadowLoss;
      const excess = P.level - 2 * tl + (P.targetStrength[v.def.kind] ?? 15) - noise + ACOUSTICS.subArrayGain - P.threshold;
      if (excess <= 0) continue;
      const key = v.def.id.length * 13 + v.def.id.charCodeAt(0);
      const range = k.range * (1 + P.rangeError * Math.sin(now * 0.91 + key));
      const bearing = k.bearing + P.bearingError * Math.cos(now * 0.53 + key);
      const label = this.contacts.find((x) => x.vesselId === v.def.id)?.label ?? null;
      echoes.push({ vesselId: v.def.id, label, bearing: (((bearing * 180) / Math.PI) % 360 + 360) % 360, range });
    }
    for (const k of c.world.subContacts(c.sim)) {
      if (k.range > P.range) continue;
      const depth = Math.max(1, k.sim.y[2]!);
      let tl = transmissionLoss(k.range, Math.max(0, k0.depth), depth, sim.water);
      if (this.shadowed(here, [k.sim.y[0]!, k.sim.y[1]!, depth])) tl += ACOUSTICS.terrainShadowLoss;
      const excess = P.level - 2 * tl + P.submarineStrength - noise + ACOUSTICS.subArrayGain - P.threshold - this.reverbMask(k.sim.y[0]!, k.sim.y[1]!, depth);
      if (excess <= 0) continue;
      const key = hash(k.id);
      const range = k.range * (1 + P.rangeError * Math.sin(now * 0.91 + key));
      const bearing = k.bearing + P.bearingError * Math.cos(now * 0.53 + key);
      const label = this.contacts.find((x) => x.vesselId === k.id)?.label ?? null;
      echoes.push({ vesselId: k.id, label, bearing: (((bearing * 180) / Math.PI) % 360 + 360) % 360, range });
    }
    // Whales and schools, and wrecks on the bottom: echoes too, which the operator has to tell from ships.
    const echoOf = (n: number, e: number, depth: number, ts: number, range: number, key: number): { range: number; bearing: number } | null => {
      if (range > P.range) return null;
      let tl = transmissionLoss(range, Math.max(0, k0.depth), depth, sim.water);
      if (this.shadowed(here, [n, e, depth])) tl += ACOUSTICS.terrainShadowLoss;
      const mask = this.reverbMask(n, e, depth);
      if (P.level - 2 * tl + ts - noise + ACOUSTICS.subArrayGain - P.threshold - mask <= 0) return null;
      const b = Math.atan2(e - here[1], n - here[0]);
      return {
        range: range * (1 + P.rangeError * Math.sin(now * 0.91 + key)),
        bearing: ((((b + P.bearingError * Math.cos(now * 0.53 + key)) * 180) / Math.PI) % 360 + 360) % 360,
      };
    };
    for (const k of c.world.bioContacts(c.sim)) {
      const cr = k.creature;
      const e = echoOf(cr.state.north, cr.state.east, Math.max(1, cr.state.depth), cr.targetStrength, k.range, cr.def.id.length * 11);
      if (!e) continue;
      const label = this.contacts.find((x) => x.vesselId === cr.def.id)?.label ?? null;
      echoes.push({ vesselId: cr.def.id, label, what: cr.def.kind === 'school' ? T`fiskstim?` : T`val?`, ...e });
    }
    for (const w of areaWrecks(c)) {
      const top = sim.acousticGround(w.at[0], w.at[1]) - w.height;
      const range = Math.hypot(w.at[0] - here[0], w.at[1] - here[1]);
      const e = echoOf(w.at[0], w.at[1], top, P.wreckStrength, range, w.name.length * 5);
      if (e) echoes.push({ vesselId: '', label: null, what: T`vrak?`, ...e });
    }
    echoes.sort((a, b) => a.range - b.range);
    this.echoes = echoes;
    const text = echoes
      .slice(0, 4)
      .map((e) => `${e.label ?? (e.what ? T`okänt (${e.what})` : T`okänt`)} ${deg3(e.bearing)} ${e.range >= 1000 ? T`${(e.range / 1000).toFixed(1).replace('.', ',')} km` : T`${Math.round(e.range)} m`}`)
      .join(', ');
    c.afterAck.push(echoes.length ? T`Sonar: ${echoes.length === 1 ? T`ett eko` : T`${echoes.length} ekon`}: ${text}.` : T`Sonar: inget eko.`);
    const layer = this.scatteringLayer();
    if (layer !== null) c.afterAck.push(T`Sonar: diffust eko från spridningsskiktet på ${Math.round(layer)} m.`);
  }

  /** A new contact, or a lost one heard again (its old label and classification). */
  private newContact(id: string, bio: boolean, bearing: number, excess: number, now: number, blades: number, rpm: number): SonarContact {
    const old = this.lost.get(id);
    const again = old !== undefined && now - old.at <= REMEMBER;
    this.lost.delete(id);
    const contact: SonarContact = {
      label: again ? old.label : `S${this.nextLabel++}`,
      vesselId: id,
      ...(bio ? { bio: true } : {}),
      bearing,
      excess,
      firstHeard: now,
      lastHeard: now,
      classified: again ? old.classified : null,
      blades,
      rpm,
    };
    this.contacts.push(contact);
    this.ctrl.addLog(again ? T`Sonar: ${contact.label} hörs igen, bäring ${deg3(bearing)}.` : T`Sonar: ny kontakt ${contact.label}, bäring ${deg3(bearing)}.`, 'info');
    return contact;
  }

  /** Another submarine heard (or not) by the bow array: quiet when slow and dived, loud on the diesels. */
  private hearSub(k: SubContactInfo, here: [number, number, number], heading: number, marks: SonarSample['marks']): void {
    const c = this.ctrl;
    const now = c.sim.t;
    const o = k.sim.telemetry();
    const level = subSourceLevel({ speed: o.u, depth: o.depth, dieselRunning: o.dieselRunning });
    const depth = Math.max(1, o.depth);
    let tl = transmissionLoss(k.range, here[2], depth, c.sim.water);
    if (this.shadowed(here, [k.sim.y[0]!, k.sim.y[1]!, depth])) tl += ACOUSTICS.terrainShadowLoss;
    const excess = subSignalExcess(level, tl, this.ownNoise);
    if (excess <= 0) return;
    const spread = 4 / (1 + excess / 4);
    const bearing = ((((k.bearing * 180) / Math.PI + spread * Math.sin(now * 0.37 + hash(k.id))) % 360) + 360) % 360;
    const rpm = Math.round(Math.abs(k.sim.y[IDX_SHAFT]!) * 60);
    const contact = this.contacts.find((x) => x.vesselId === k.id) ?? this.newContact(k.id, false, bearing, excess, now, SENSORS.submarine.blades, rpm);
    contact.bearing = bearing;
    contact.excess = excess;
    contact.lastHeard = now;
    contact.rpm = rpm;
    if (!contact.classified && now - contact.firstHeard >= CLASSIFY_AFTER) {
      contact.classified = T`ubåt`;
      const propeller = rpm ? T`${contact.blades} blad, ${rpm} rpm` : o.dieselRunning ? T`dieslar, propellern står still` : T`svagt maskinljud`;
      c.addLog(T`Sonar: ${contact.label} är troligen en ubåt (${propeller}).`, 'info');
    }
    marks.push({ relative: wrap180(bearing - heading), excess });
  }

  /** One creature heard (or not) by the bow array: a contact like a ship's, classified as biological. */
  private hearCreature(cr: Creature, range: number, bearingRad: number, here: [number, number, number], heading: number, marks: SonarSample['marks']): void {
    const c = this.ctrl;
    const now = c.sim.t;
    const level = cr.sourceLevel(now, c.world.night);
    if (level === null) return;
    let tl = transmissionLoss(range, here[2], Math.max(1, cr.state.depth), c.sim.water);
    if (this.shadowed(here, [cr.state.north, cr.state.east, Math.max(1, cr.state.depth)])) tl += ACOUSTICS.terrainShadowLoss;
    const excess = subSignalExcess(level, tl, this.ownNoise);
    if (excess <= 0) return;
    const spread = 4 / (1 + excess / 4);
    const bearing = ((((bearingRad * 180) / Math.PI + spread * Math.sin(now * 0.37 + hash(cr.def.id))) % 360) + 360) % 360;
    const contact = this.contacts.find((x) => x.vesselId === cr.def.id) ?? this.newContact(cr.def.id, true, bearing, excess, now, 0, 0);
    contact.bearing = bearing;
    contact.excess = excess;
    contact.lastHeard = now;
    if (!contact.classified && now - contact.firstHeard >= CLASSIFY_AFTER) {
      contact.classified = BIO_NAME[cr.def.sound];
      c.addLog(T`Sonar: ${contact.label} är biologisk, troligen ${cr.def.kind === 'school' ? T`ett` : cr.def.sound === 'whistle' ? T`en flock` : T`en`} ${contact.classified} (${BIO_SOUND[cr.def.sound]}).`, 'info');
    }
    marks.push({ relative: wrap180(bearing - heading), excess });
  }

  /** True if the terrain blocks the sound path between two points [north, east, depth]. */
  shadowed(a: readonly [number, number, number], b: readonly [number, number, number]): boolean {
    return terrainBlocks(this.ctrl.sim.acousticGround, a, b);
  }

  /** The bottom type under a point (seabed.ts). */
  bottomAt(n: number, e: number): BottomType {
    const g = this.ctrl.sim.acousticGround;
    const d = g(n, e);
    const step = 50;
    const dn = (g(n + step, e) - g(n - step, e)) / (2 * step);
    const de = (g(n, e + step) - g(n, e - step)) / (2 * step);
    return bottomType(AREAS[this.ctrl.sim.areaId].terrain.kind, -d, 1 - 1 / Math.hypot(dn, de, 1), n, e);
  }

  /**
   * How much the bottom's reverberation masks an echo from a point at a
   * depth [dB]: 0 more than `bottomReverbHeight` above the bottom.
   */
  reverbMask(n: number, e: number, depth: number): number {
    const above = this.ctrl.sim.acousticGround(n, e) - depth;
    if (above >= ACOUSTICS.bottomReverbHeight) return 0;
    return bottomMask(this.bottomAt(n, e), above);
  }

  /**
   * The middle of the deep scattering layer under the boat [m], or null where
   * the water is too shallow for it to form. Deep by day, near the surface at night.
   */
  scatteringLayer(): number | null {
    const sim = this.ctrl.sim;
    if (sim.acousticGround(sim.y[0]!, sim.y[1]!) < ACOUSTICS.dslMinWater) return null;
    return this.ctrl.world.night ? ACOUSTICS.dslNight : ACOUSTICS.dslDay;
  }
}

const deg3 = (b: number) => `${String(Math.round(b) % 360).padStart(3, '0')}°`;
const wrap180 = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
/** "ett lastfartyg", "en färja". */
const article = (name: string) => (name === 'färja' || name === 'fiskebåt' || name === 'segelbåt' ? T`en ${name}` : T`ett ${name}`);
/** A fixed phase per vessel id. */
function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 1000;
  return h;
}
