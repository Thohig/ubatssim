/**
 * The crew's tips the first time something happens: one line in the log,
 * shown once per player (the ids shown are kept in the settings). They
 * replace the old practice scenarios. No DOM; the log line does not touch
 * the simulation.
 */
import type { Telemetry } from '../sim/simulation';
import type { GameSession } from './session';

export interface Tip {
  id: string;
  when: (s: GameSession, t: Telemetry) => boolean;
  text: string;
}

export const TIPS: readonly Tip[] = [
  {
    id: 'mission',
    when: (s) => s.missions.current !== null,
    text: 'Uppdraget står överst. Bojen på kompassen och sjökortet visar vart du ska. Uppdragen är valfria: ett som går ut ger inget straff.',
  },
  {
    id: 'periscope',
    when: (_, t) => t.periscope > 0.99 && t.periscopeHeadDepth < 0,
    text: 'Periskopet är uppe. Dra i bilden för att vrida det, och tryck + och − för att förstora. Sänk det innan ubåten går djupare eller fortare.',
  },
  {
    id: 'contact',
    when: (s) => s.ctrl.sonar.contacts.some((k) => !k.bio),
    text: 'Sonaren hör ett fartyg. Öppna sonaren (H) för bäringen, och håll undan från dess kurs. En ping (A) ger avståndet.',
  },
  {
    id: 'battery',
    when: (_, t) => t.battery < 0.5,
    text: 'Batteriet är under hälften. På periskopdjup med snorkeln uppe (N) startar maskinisten dieslarna. Låg fart laddar fortare.',
  },
  {
    id: 'deep',
    when: (_, t) => t.depth > 60,
    text: 'Under språngskiktet är vattnet kallare och tätare, och ubåten blir lättare. Besättningen trimmar för det.',
  },
  {
    id: 'night',
    when: (s) => s.patrol.conditions === 'night',
    text: 'Det är natt. Periskopet ser lite, men fyrarna och fartygens ljus syns. Sonaren och radarn ser i mörker.',
  },
];

/** Seconds of game time between two tips. */
export const TIP_GAP = 45;

export class Tips {
  private last = -Infinity;
  private readonly seen: Set<string>;

  constructor(seen: readonly string[], private readonly enabled: boolean) {
    this.seen = new Set(seen);
  }

  /** Logs the first tip due that has not been shown; returns its id (to keep), or null. */
  update(s: GameSession): string | null {
    if (!this.enabled || s.sim.t - this.last < TIP_GAP) return null;
    const t = s.sim.telemetry();
    const tip = TIPS.find((x) => !this.seen.has(x.id) && x.when(s, t));
    if (!tip) return null;
    this.seen.add(tip.id);
    this.last = s.sim.t;
    s.ctrl.addLog(`Tips: ${tip.text}`, 'info');
    return tip.id;
  }
}
