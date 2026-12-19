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
import { areaCourses } from '../control/courses';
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
    players: w.players.map((p) => (p.bot ? { name: p.name, you: false, bot: true } : { name: p.name, you: p === to })),
    vessels: w.world.vessels.map((v) => v.def),
    creatures: w.world.creatures.map((c) => c.def),
    best: areaCourses(w.env.area).flatMap((c) => {
      const b = w.best.get(c.id);
      return b ? [{ id: c.id, name: b.name, time: b.time }] : [];
    }),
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
      bot: w.players.some((p) => p.sim === o && p.bot !== null),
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
  const s = c.sonar;
  return {
    y: Array.from(c.sim.y),
    commands: { ...c.sim.commands },
    telemetry: c.sim.telemetry(),
    setpoints: { ...c.setpoints },
    ap: { ...c.ap },
    options: c.options,
    duties: c.duties(),
    plan: c.conn.plan(),
    crewSpeed: c.crewSpeed(),
    bridgeManned: c.bridgeManned,
    surfaceHold: c.surfaceHold,
    depthGoal: c.depthGoal,
    hovering: c.hovering,
    depthLimit: c.assist.depthLimit(),
    course: p.course?.run ? { id: p.course.run.course.id, gate: p.course.run.gate, t0: p.course.run.t0 } : null,
    headingGoal: c.ascent.headingGoal(),
    sonar: {
      contacts: s.contacts,
      echoes: s.echoes,
      // −∞ before the first ping, which JSON cannot carry.
      lastPing: Number.isFinite(s.lastPing) ? s.lastPing : -1e9,
      pings: s.pings,
      ownLevel: s.ownLevel,
      pingWait: s.pingWait(),
      sample: s.history.at(-1) ?? null,
    },
    radar: { transmitting: c.radar.transmitting, active: c.radar.active, echoes: c.radar.echoes },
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
