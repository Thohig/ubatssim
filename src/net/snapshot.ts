/**
 * What a player is sent of the shared world: the world's facts (`worldInfo`), and ten times a second a snapshot
 * (`snapshotFor`) with the player's own boat, the ships, the animals and the other boats the player can know of.
 * Pure functions of the world: the server calls them and the tests check them.
 *
 * Against cheating, another boat is in a snapshot only when it could be seen: something of it above the water
 * within the sight of the light (the sail on the surface or a mast up), or under the water close by. The sonar
 * gives only bearings, as it does alone.
 */
import type { ConditionsId } from '../control/areas';
import type { Player, SharedWorld } from '../control/sharedWorld';
import { IDX_SHAFT } from '../sim/simulation';
import { aboveWater } from '../sim/world';
import type { OtherBoat, OwnBoat, Snapshot, WorldInfo } from './protocol';

/** How far another boat can be seen with something above the water [m], by the light. As `PALETTES` in the graphics. */
export const SIGHT: Record<ConditionsId, number> = { day: 15000, dusk: 8000, night: 5000, fog: 200 };
/** How far another boat can be seen under the water [m]. */
export const UNDERWATER_SIGHT = 300;

export function worldInfo(w: SharedWorld, to: Player | null): WorldInfo {
  return {
    type: 'world',
    generation: w.generation,
    env: w.env,
    players: w.players.map((p) => ({ name: p.name, you: p === to })),
    vessels: w.world.vessels.map((v) => v.def),
    creatures: w.world.creatures.map((c) => c.def),
  };
}

/** The other boats a player can know of from where it is. */
export function othersFor(w: SharedWorld, to: Player): OtherBoat[] {
  const sight = SIGHT[w.conditions];
  const out: OtherBoat[] = [];
  for (const k of w.world.subContacts(to.sim)) {
    const o = k.sim;
    if (k.range > UNDERWATER_SIGHT && (aboveWater(o) <= 0 || k.range > sight)) continue;
    const y = o.y;
    out.push({
      id: k.id,
      name: k.name,
      position: [y[0]!, y[1]!, y[2]!],
      quaternion: [y[3]!, y[4]!, y[5]!, y[6]!],
      rudder: o.actuators.rudder,
      sternPlanes: o.actuators.sternPlanes,
      shaft: y[IDX_SHAFT]!,
      periscope: o.actuators.periscope,
      snorkel: o.actuators.snorkel,
      radar: o.actuators.radar,
    });
  }
  return out;
}

/** The player's own boat as the instruments and panels show it. */
export function ownBoat(p: Player): OwnBoat {
  const c = p.ctrl;
  return {
    telemetry: c.sim.telemetry(),
    setpoints: { ...c.setpoints },
    ap: { ...c.ap },
    duties: c.duties(),
    plan: c.conn.plan(),
    crewSpeed: c.crewSpeed(),
    sonar: {
      contacts: c.sonar.contacts.map((k) => ({ label: k.label, bearing: k.bearing, excess: k.excess, classified: k.classified, bio: k.bio === true })),
      echoes: c.sonar.echoes.map((e) => ({ label: e.label, ...(e.what ? { what: e.what } : {}), bearing: e.bearing, range: e.range })),
      lastPing: c.sonar.lastPing,
      pings: c.sonar.pings,
    },
    radar: { transmitting: c.radar.transmitting, echoes: c.radar.echoes.map((e) => ({ bearing: e.bearing, range: e.range })) },
  };
}

/** A player's snapshot; without a boat (before joining, or after it was lost) only the world. */
export function snapshotFor(w: SharedWorld, to: Player | null): Snapshot {
  return {
    type: 'snap',
    t: w.t,
    conditions: w.conditions,
    own: to ? ownBoat(to) : null,
    vessels: w.world.vessels.map((v) => ({ ...v.state })),
    creatures: w.world.creatures.map((c) => ({ ...c.state })),
    others: to ? othersFor(w, to) : [],
  };
}
