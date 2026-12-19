/**
 * Every steering command – from the keyboard or the screen controls – becomes a
 * typed Order. Orders are queued and executed at the start of the next
 * simulation step. Angles are in degrees and speeds in knots here (the
 * operator's units); the controller converts to SI.
 */
import { SUBMARINE } from '../sim/config/submarine';
import type { CrewSystem } from './crew';
import { T } from '../i18n/mark';

/** 'assist' = the crew's trim assistant and safety net (never takes a system over). */
export type OrderSource = 'keyboard' | 'touch' | 'console' | 'assist';

export type TankGroup = 'all' | 'fwd' | 'aft';
export type AutopilotAxis = 'all' | 'depth' | 'heading' | 'speed';

export type Order =
  | { kind: 'setDepth'; depth: number }
  | { kind: 'setHeading'; heading: number }
  | { kind: 'setSpeed'; knots: number }
  | { kind: 'adjustSpeed'; deltaKnots: number }
  | { kind: 'setRpm'; rpm: number }
  /** Rudder angle, positive = starboard. `relative` adds to the current command. */
  | { kind: 'rudder'; angle: number; relative?: boolean }
  /** Stern planes angle, positive = dive (bow down). */
  | { kind: 'planes'; angle: number; relative?: boolean }
  | { kind: 'mainBallast'; action: 'flood' | 'blow' | 'shut'; group: TankGroup }
  /** Trim transfer in litres, positive = aft → forward. */
  | { kind: 'trim'; litres: number }
  /** Compensation in litres, positive = flood from sea, negative = pump out. */
  | { kind: 'compensate'; litres: number }
  | { kind: 'autopilot'; axis: AutopilotAxis; on: boolean }
  /** Change the depth setpoint (engages the depth autopilot). Positive = deeper. */
  | { kind: 'adjustDepth'; deltaMetres: number }
  /** Change the heading setpoint (engages the heading autopilot). Positive = starboard. */
  | { kind: 'adjustHeading'; deltaDegrees: number }
  /** Hold the present depth and heading on autopilot. */
  | { kind: 'holdCourse' }
  /** Flood all main ballast; the vents shut automatically when the tanks are full. */
  | { kind: 'dive' }
  /** Blow all main ballast; a depth autopilot is sent to the surface. */
  | { kind: 'surface' }
  /** Raise or lower the search periscope. */
  | { kind: 'periscope'; up: boolean }
  /** Raise or lower the snorkel mast. */
  | { kind: 'snorkel'; up: boolean }
  /** Start or stop the diesel generators (they run only with air: surfaced or snorkelling). */
  | { kind: 'diesel'; on: boolean }
  /** Man the bridge, or clear it before diving. */
  | { kind: 'bridge'; manned: boolean }
  /** Report a true bearing [deg] to something seen through the periscope or from the bridge. */
  | { kind: 'reportBearing'; bearing: number }
  /** One ping with the active sonar. */
  | { kind: 'ping' }
  /** Shut or open the watertight doors between the compartments. */
  | { kind: 'doors'; shut: boolean }
  /** The compartment the drain pump takes first (null: the wettest). */
  | { kind: 'drain'; compartment: string | null }
  /** Raise or lower the radar mast. */
  | { kind: 'radarMast'; up: boolean }
  /** Transmit with the radar, or go silent. */
  | { kind: 'radar'; on: boolean }
  /** Hand a system (or all) to the crew (`crew: true`) or take it over (`crew: false`). See crew.ts. */
  | { kind: 'crew'; system: CrewSystem | 'all'; crew: boolean };

export type OrderKind = Order['kind'];
export type OrderOf<K extends OrderKind> = Extract<Order, { kind: K }>;

export interface QueuedOrder {
  order: Order;
  source: OrderSource;
}

const fmt = (n: number): string => {
  const r = Math.round(n * 10) / 10;
  return (Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)).replace('.', ',');
};

const groupText = (g: TankGroup): string => (g === 'fwd' ? T` för` : g === 'aft' ? T` akter` : '');

/** Acknowledgement in Swedish naval style, e.g. "Djup 120, ja". */
export function acknowledgement(o: Order): string {
  switch (o.kind) {
    case 'setDepth':
      return T`Djup ${fmt(o.depth)}, ja`;
    case 'setHeading':
      return T`Kurs ${fmt(o.heading).padStart(3, '0')}, ja`;
    case 'setSpeed':
      return o.knots < 0 ? T`Back ${fmt(-o.knots)} knop, ja` : T`Fart ${fmt(o.knots)} knop, ja`;
    case 'adjustSpeed':
      return T`Fart ${o.deltaKnots > 0 ? T`öka` : T`minska`} ${fmt(Math.abs(o.deltaKnots))} knop, ja`;
    case 'setRpm':
      return T`Varv ${fmt(o.rpm)}, ja`;
    case 'rudder': {
      if (o.relative) return T`Roder ${fmt(Math.abs(o.angle))} ${o.angle > 0 ? T`styrbord` : T`babord`} till, ja`;
      if (o.angle === 0) return T`Roder midskepps, ja`;
      return T`Roder ${o.angle > 0 ? T`styrbord` : T`babord`} ${fmt(Math.abs(o.angle))}, ja`;
    }
    case 'planes': {
      if (o.relative) return T`Djuproder ${fmt(Math.abs(o.angle))} ${o.angle > 0 ? T`ned` : T`upp`} till, ja`;
      if (o.angle === 0) return T`Djuproder noll, ja`;
      return T`Djuproder ${o.angle > 0 ? T`ned` : T`upp`} ${fmt(Math.abs(o.angle))}, ja`;
    }
    case 'mainBallast':
      return o.action === 'flood'
        ? T`Fyll huvudballast${groupText(o.group)}, ja`
        : o.action === 'blow'
          ? T`Blås huvudballast${groupText(o.group)}, ja`
          : T`Stäng huvudballast${groupText(o.group)}, ja`;
    case 'trim':
      return T`Trimma ${fmt(Math.abs(o.litres))} liter ${o.litres > 0 ? T`förut` : T`akterut`}, ja`;
    case 'compensate':
      return T`Kompensera ${o.litres > 0 ? T`in` : T`ut`} ${fmt(Math.abs(o.litres))} liter, ja`;
    case 'autopilot':
      return AUTOPILOT_ACK[o.axis][o.on ? 0 : 1];
    case 'adjustDepth':
      return T`Djup ${fmt(Math.abs(o.deltaMetres))} m ${o.deltaMetres > 0 ? T`djupare` : T`grundare`}, ja`;
    case 'adjustHeading':
      return T`Kurs ${fmt(Math.abs(o.deltaDegrees))}° ${o.deltaDegrees > 0 ? T`styrbord` : T`babord`}, ja`;
    case 'holdCourse':
      return T`Håll kurs och djup, ja`;
    case 'dive':
      return T`Dyk, ja`;
    case 'surface':
      return T`Ytläge, ja`;
    case 'periscope':
      return T`Periskop ${o.up ? T`upp` : T`ned`}, ja`;
    case 'snorkel':
      return T`Snorkel ${o.up ? T`upp` : T`ned`}, ja`;
    case 'diesel':
      return o.on ? T`Starta dieslarna, ja` : T`Stoppa dieslarna, ja`;
    case 'bridge':
      return o.manned ? T`Bemanna bryggan, ja` : T`Klart bryggan, ja`;
    case 'reportBearing':
      return T`Bäring ${String(Math.round(o.bearing) % 360).padStart(3, '0')}, ja`;
    case 'crew':
      return CREW_ACK[o.system][o.crew ? 0 : 1];
    case 'ping':
      return T`Ping, ja`;
    case 'doors':
      return o.shut ? T`Stäng vattentäta dörrar, ja` : T`Öppna vattentäta dörrar, ja`;
    case 'drain':
      return o.compartment ? T`Länsa ${(SUBMARINE.compartments.find((x) => x.id === o.compartment)?.name ?? o.compartment).toLowerCase()} först, ja` : T`Länsa det blötaste först, ja`;
    case 'radarMast':
      return T`Radarmast ${o.up ? T`upp` : T`ned`}, ja`;
    case 'radar':
      return o.on ? T`Radar sänd, ja` : T`Radar tyst, ja`;
  }
}

/** Acknowledgements for `autopilot` orders: [on, off]. Whole lines, so that each has its English. */
const AUTOPILOT_ACK: Record<AutopilotAxis, [string, string]> = {
  all: [T`Autopilot på, ja`, T`Autopilot av, ja`],
  depth: [T`Autopilot djup på, ja`, T`Autopilot djup av, ja`],
  heading: [T`Autopilot kurs på, ja`, T`Autopilot kurs av, ja`],
  speed: [T`Autopilot fart på, ja`, T`Autopilot fart av, ja`],
};

/** Acknowledgements for `crew` orders: [to the crew, taken over]. */
const CREW_ACK: Record<CrewSystem | 'all', [string, string]> = {
  depth: [T`Djup på auto, ja`, T`Djup på hand, ja`],
  heading: [T`Kurs på auto, ja`, T`Kurs på hand, ja`],
  speed: [T`Fart på telegraf, ja`, T`Fart på varv, ja`],
  ballast: [T`Besättningen sköter ballasten, ja`, T`Du sköter ballasten, ja`],
  trim: [T`Trimassistenten tar trimmet, ja`, T`Trimassistenten avlöst, ja`],
  charging: [T`Maskinisten sköter laddningen, ja`, T`Du sköter laddningen, ja`],
  safetyNet: [T`Skyddsnät på, ja`, T`Skyddsnät av, ja`],
  all: [T`Besättningen sköter allt, ja`, T`Du sköter allt, ja`],
};
