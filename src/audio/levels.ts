/**
 * Sound levels from the simulation state. A pure function, so it can be
 * tested without an audio device: the engine (engine.ts) only turns these
 * numbers into Web Audio parameters. Gains are 0…1 before the master
 * volume; frequencies in Hz; rates in events per second.
 */
import type { Telemetry } from '../sim/simulation';

export type AudioView = 'external' | 'bridge' | 'periscope';
export type AudioConditions = 'day' | 'dusk' | 'night' | 'fog';

export interface AudioInput {
  t: Telemetry;
  /** Motor power limit [W], to scale the motor sound. */
  maxPower: number;
  /** The low-pressure blower runs (surfaced, bridge manned). */
  lpBlower: boolean;
  view: AudioView;
  /** The camera is below the (wavy) water surface. */
  cameraUnderwater: boolean;
  conditions: AudioConditions;
  /** Significant wave height [m]. */
  seaHs: number;
  /** The area has an archipelago or coast in sight (gulls). */
  coastal: boolean;
  /** The nearest other vessel: range [m] and its propeller blade rate [Hz]. */
  ship?: { range: number; bladeRate: number };
  /** The nearest animal making sound now: what it sounds like and its range [m]. */
  /** Inside the boat (the control room view): the room the player is in (`ViewState.roomId`). */
  room?: string;
  bio?: { sound: 'clicks' | 'song' | 'pulse' | 'whistle' | 'frt'; range: number };
}

export interface SoundLevels {
  motor: { gain: number; freq: number };
  /** Propeller: blade rate [Hz] modulates a noise band. */
  propeller: { gain: number; bladeRate: number };
  /** Another ship's propeller, heard through the hull: louder when near and when submerged. */
  shipNoise: { gain: number; bladeRate: number };
  cavitation: number;
  flow: { gain: number; cutoff: number };
  hydraulics: number;
  vent: number;
  flood: number;
  blow: number;
  pump: number;
  periscopeMotor: number;
  blower: number;
  /** Diesel generators: a heavy throb at the firing rate [Hz]. */
  diesel: { gain: number; firing: number };
  /** Inside the boat: the ventilation's hum, and the HP air compressors. */
  fan: number;
  compressor: number;
  /** Water spraying in through a leak, and the drain pump. */
  leak: number;
  drainPump: number;
  /** Hull creaks per second (pressure changing). */
  creakRate: number;
  /** Echo sounder pings per second (0 = silent). */
  pingRate: number;
  /** Surroundings above the water. */
  wind: number;
  waves: number;
  /** Gull cries per second (day, near land, above water). */
  gullRate: number;
  /** Fog horn blasts per second. */
  foghornRate: number;
  /** Low-pass cutoff for the sounds from outside the hull [Hz]. */
  outsideCutoff: number;
  /** Whales and fish heard through the hull: calls per second, which sound, and how loud. */
  bio: { rate: number; sound: NonNullable<AudioInput['bio']>['sound'] | null; gain: number };
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const DEG = Math.PI / 180;

/** Blades on the propeller (the blade rate is blades × rev/s). */
export const PROPELLER_BLADES = 7;
/** Ships are heard within this range [m]. */
export const SHIP_AUDIBLE_RANGE = 4000;
/** Animals are heard within this range [m] (whales far, herring close), and how often each kind calls when near [1/s]. */
export const BIO_AUDIBLE_RANGE = { clicks: 3000, song: 4000, pulse: 2000, whistle: 2000, frt: 300 } as const;
const BIO_RATE = { clicks: 1.0, song: 0.2, pulse: 0.3, whistle: 0.3, frt: 1.0 } as const;
/** Loudest animal call (alongside the boat). */
export const BIO_MAX_GAIN = 0.15;
/** The flow noise masks the animals: fully heard below the first speed, not at all above the second [m/s] (~3 and ~10 knots). */
export const BIO_MASK_SPEED = [1.5, 5] as const;

/** Depth [m] beyond which the hull creaks hard and the alarm sounds. */
export const CRUSH_WARNING_DEPTH = 250;

type RoomSource = 'motor' | 'propeller' | 'diesel' | 'pump' | 'hydraulics' | 'flow';
/**
 * How loud the boat's own machinery is in each room, as a factor on its level in the control room (where all are 1,
 * as in every other view): the main motor, the propeller and the steering gear aft, the diesels in the engine room,
 * the pumps under the control room's deck, and the water along the bow. Chosen by ear, not measured.
 */
const ROOMS: Record<string, Record<RoomSource, number>> = {
  fore: { motor: 0.4, propeller: 0.3, diesel: 0.4, pump: 0.5, hydraulics: 0.4, flow: 1.4 },
  control: { motor: 1, propeller: 1, diesel: 1, pump: 1, hydraulics: 1, flow: 1 },
  pumps: { motor: 0.8, propeller: 0.9, diesel: 0.8, pump: 2.5, hydraulics: 1, flow: 1.2 },
  living: { motor: 1.1, propeller: 1.1, diesel: 1.2, pump: 0.6, hydraulics: 0.8, flow: 0.9 },
  engine: { motor: 1.4, propeller: 1.4, diesel: 1.9, pump: 0.4, hydraulics: 1, flow: 0.9 },
  motor: { motor: 2, propeller: 2, diesel: 1.4, pump: 0.3, hydraulics: 1.8, flow: 0.9 },
};
/** The ventilation's hum in each room, and the compressors (they stand in the pump room). */
const FAN: Record<string, number> = { fore: 0.03, control: 0.05, pumps: 0.05, living: 0.06, engine: 0.08, motor: 0.06 };
const COMPRESSOR: Record<string, number> = { control: 0.1, pumps: 0.35, living: 0.06, fore: 0.05, engine: 0.03, motor: 0.02 };

export function soundLevels(a: AudioInput): SoundLevels {
  const t = a.t;
  const room = a.room ?? 'control';
  const near = ROOMS[room] ?? ROOMS.control!;
  const rps = Math.abs(t.rps);
  const u = Math.abs(t.u);
  const depth = Math.max(0, t.depth);
  const mbt = t.tanks.filter((k) => k.kind === 'mainBallast');

  const power = clamp01(Math.abs(t.shaftPower) / a.maxPower);
  const motorOn = rps > 0.05 || Math.abs(t.rpsCmd) > 0.05;
  const motor = { gain: motorOn ? (0.12 + 0.5 * Math.sqrt(power)) * near.motor : 0, freq: 45 + 30 * rps };

  const propeller = { gain: 0.35 * clamp01(rps / 4) * near.propeller, bladeRate: PROPELLER_BLADES * rps };
  const nearShip = a.ship ? clamp01(1 - a.ship.range / SHIP_AUDIBLE_RANGE) : 0;
  const shipNoise = { gain: 0.4 * nearShip * nearShip * (t.submergedFraction > 0.99 ? 1 : 0.3), bladeRate: a.ship?.bladeRate ?? 0 };
  // Cavitation: a fast propeller near the surface, where the pressure is low.
  const cavitation = clamp01((rps - 2.6) / 1.4) * clamp01(1 - depth / 40) * 0.6;

  const flow = { gain: 0.45 * clamp01((u / 9) ** 2) * near.flow, cutoff: 250 + 120 * u };

  const moving = (cmd: number, now: number) => Math.abs(cmd - now) > 0.3 * DEG;
  const hydraulics = moving(t.rudderCmd, t.rudder) || moving(t.sternPlanesCmd, t.sternPlanes) ? 0.25 * near.hydraulics : 0;

  // Air rushes out while a vented tank still holds air; water pours in as it fills.
  const venting = mbt.filter((k) => k.ventOpen && k.fill < 0.995);
  const vent = venting.length ? 0.6 * Math.max(...venting.map((k) => clamp01((1 - k.fill) * 1.5))) : 0;
  const flood = venting.length ? 0.35 : 0;
  const blowing = mbt.some((k) => k.blowOpen);
  const blow = blowing ? 0.4 + 0.5 * clamp01(t.airPressure / 25e6) : 0;

  const pump = t.trimRemaining !== 0 || t.compRemaining !== 0 ? 0.2 * near.pump : 0;
  const masts = (x: number) => x > 0.001 && x < 0.999;
  const periscopeMotor = masts(t.periscope) || masts(t.snorkel) ? 0.25 : 0;
  // Two diesels at ~1 000 rpm: the throb at the firing rate, louder at full load.
  const dieselLoad = clamp01(t.generatorPower / 1.2e6);
  const diesel = { gain: t.dieselRunning ? (0.25 + 0.35 * dieselLoad) * near.diesel : 0, firing: 33 + 17 * dieselLoad };
  const inflow = t.compartments.reduce((s, x) => s + x.inflow, 0);
  // A leak is loudest in its own room.
  const here = !a.room || t.compartments.some((c) => c.inflow > 0 && c.id === (room === 'pumps' ? 'control' : room));
  const leak = inflow > 0 ? (0.25 + 0.5 * clamp01(inflow / 0.05)) * (here ? 1 : 0.4) : 0;
  const drainPump = t.drainPumpRunning ? 0.2 * near.pump : 0;
  const fan = a.room ? (FAN[a.room] ?? 0) : 0;
  const compressor = a.room && t.compressor ? (COMPRESSOR[a.room] ?? 0) : 0;
  const blower = a.lpBlower ? 0.15 : 0;

  // Creaks follow the change of pressure: faster depth changes and deeper water.
  const creakRate = t.submergedFraction > 0.99 ? clamp01(Math.abs(t.depthRate) / 1.5) * (0.1 + depth / 150) + (depth > CRUSH_WARNING_DEPTH ? 1 : 0) : 0;

  // Echo sounder: pings get faster as the water under the keel runs out.
  const pingRate = t.leastUnderKeel < 10 ? 1 / (0.25 + Math.max(0, t.leastUnderKeel) / 8) : 0;

  const above = !a.cameraUnderwater;
  const onDeck = above && a.view !== 'periscope';
  const wind = onDeck ? 0.08 + 0.25 * clamp01(a.seaHs / 3) + 0.15 * clamp01(u / 8) : 0;
  const waves = above ? 0.1 + 0.4 * clamp01(a.seaHs / 3) : 0;
  const gullRate = onDeck && a.coastal && a.conditions === 'day' ? 0.12 : 0;
  const foghornRate = above && a.conditions === 'fog' ? 1 / 30 : 0;
  // Outside sounds are muffled through the water when the camera is under it.
  const outsideCutoff = a.cameraUnderwater ? 700 : 12000;
  // Whales and fish are heard through the hull only with the boat under water.
  // They fade with the square of the closeness, call less often far away, and drown in the flow noise at speed.
  const nearBio = a.bio && t.submergedFraction > 0.9 ? clamp01(1 - a.bio.range / BIO_AUDIBLE_RANGE[a.bio.sound]) : 0;
  const masked = clamp01((BIO_MASK_SPEED[1] - u) / (BIO_MASK_SPEED[1] - BIO_MASK_SPEED[0]));
  const heardBio = nearBio * nearBio * masked;
  const bio =
    heardBio > 0.02 && a.bio
      ? { rate: BIO_RATE[a.bio.sound] * (0.3 + 0.7 * nearBio), sound: a.bio.sound, gain: BIO_MAX_GAIN * heardBio }
      : { rate: 0, sound: null, gain: 0 };

  return {
    motor,
    propeller,
    shipNoise,
    cavitation,
    flow,
    hydraulics,
    vent,
    flood,
    blow,
    pump,
    periscopeMotor,
    blower,
    diesel,
    fan,
    compressor,
    leak,
    drainPump,
    creakRate,
    pingRate,
    wind,
    waves,
    gullRate,
    foghornRate,
    outsideCutoff,
    bio,
  };
}
