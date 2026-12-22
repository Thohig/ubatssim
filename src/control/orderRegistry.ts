/**
 * The order registry: what each kind of order does to the controller. Kept
 * apart from controller.ts, which runs the step; the members of Controller
 * marked @internal are there for this file.
 */
import type { Simulation } from '../sim/simulation';
import { CONN } from './conn';
import { STAGED_BLOW_DEPTH, type Controller } from './controller';
import { AXES, CREW_NOUN, CREW_SYSTEMS, MAX_DIVE_DEPTH, swedishList, type CrewDuties } from './crew';
import type { Order, OrderKind, OrderOf, TankGroup } from './orders';
import { LIMITS } from './parser';
import { T } from '../i18n/mark';

const DEG = Math.PI / 180;
const KNOT = 1852 / 3600;
/** The bridge deck must be at least this far above the water to man it [m]. */
export const BRIDGE_FREEBOARD = 0.5;

export type Kinematics = ReturnType<Simulation['kinematics']>;

/** How one kind of order is handled (see `ORDERS`). */
export interface OrderRule<O extends Order> {
  apply(c: Controller, o: O, k: Kinematics): void;
  /**
   * Who handles which system after the order (true = the crew): a rudder
   * order takes the heading over, a depth target hands the depth to the
   * crew. Checked against the scenario's locks; ballast and trim are switched
   * here (the axes by `apply`). Ignored for the crew's own orders ('assist').
   */
  effects?: (o: O, c: Controller) => Partial<CrewDuties>;
  /** A message if the order cannot be carried out now. */
  refuse?: (c: Controller, o: O) => string | null;
}

/**
 * The order registry: for every kind of order, what it does (`apply`),
 * when it is refused (`refuse`, a message) and whether it engages the depth
 * or heading autopilot (`steering`, refused where those are not allowed).
 * TypeScript refuses to compile if an order kind is missing. The
 * acknowledgement texts are in orders.ts.
 */
/** Any depth under water, for refusing a dive during an emergency blow. */
const DIVE_REFUSE_DEPTH = 30;
/** Said when the safety net holds a depth target to `MAX_DIVE_DEPTH`. */
export const MAX_DIVE_TEXT = T`Största dykdjup är ${MAX_DIVE_DEPTH} m med skyddsnätet på: besättningen går dit.`;

/** The depth target an `adjustDepth` order gives [m]: from the present target (or depth), within the limits. */
function adjustedDepth(c: Controller, delta: number, k: Kinematics): number {
  const base = c.ap.depth ? c.setpoints.depth : Math.round(k.depth);
  const depth = Math.max(0, Math.min(LIMITS.maxDepth, base + delta));
  // Shallow water: never deeper than the safety limit (or the present target, if already below it).
  return c.options.crew.safetyNet && delta > 0 ? Math.min(depth, Math.max(base, c.assist.depthLimit())) : depth;
}

export const ORDERS: { [K in OrderKind]: OrderRule<OrderOf<K>> } = {
  setDepth: {
    effects: () => ({ depth: true }),
    refuse: (c, o) => c.refuseUnderBlow(o.depth),
    apply: (c, o) => {
      if (!c.ap.depth) c.resetDepthLoops();
      c.setpoints.depth = o.depth;
      if (c.options.crew.safetyNet && o.depth > MAX_DIVE_DEPTH) {
        c.setpoints.depth = MAX_DIVE_DEPTH;
        c.afterAck.push(MAX_DIVE_TEXT);
      }
      c.ap.depth = true;
      c.conn.onDepthOrder();
      c.checkBallastForDepth();
      c.ascent.onDepthOrder();
    },
  },
  setHeading: {
    effects: () => ({ heading: true }),
    apply: (c, o) => {
      if (!c.ap.heading) c.autopilot.headingPid.reset();
      c.setpoints.heading = o.heading;
      c.ap.heading = true;
      c.ascent.onHeadingOrder();
    },
  },
  setSpeed: {
    effects: () => ({ speed: true }),
    apply: (c, o) => {
      c.setpoints.speed = o.knots;
      c.ap.speed = true;
      c.ascent.onSpeedOrder();
      c.conn.onSpeedOrder();
    },
  },
  adjustSpeed: {
    effects: () => ({ speed: true }),
    apply: (c, o, k) => {
      const base = c.ap.speed ? c.setpoints.speed : Math.round(k.u / KNOT);
      c.setpoints.speed = Math.max(LIMITS.minSpeed, Math.min(LIMITS.maxSpeed, base + o.deltaKnots));
      c.ap.speed = true;
      c.ascent.onSpeedOrder();
      c.conn.onSpeedOrder();
    },
  },
  setRpm: {
    effects: () => ({ speed: false }),
    apply: (c, o) => {
      c.manual.rpm = o.rpm;
      c.ap.speed = false;
    },
  },
  rudder: {
    effects: () => ({ heading: false }),
    apply: (c, o) => {
      const sim = c.sim;
      const current = c.ap.heading ? sim.commands.rudder / DEG : c.manual.rudder;
      const max = Math.round(sim.cfg.actuators.rudderMax / DEG);
      c.manual.rudder = Math.max(-max, Math.min(max, o.relative ? Math.round(current + o.angle) : o.angle));
      c.ap.heading = false;
    },
  },
  planes: {
    effects: () => ({ depth: false }),
    apply: (c, o) => {
      const sim = c.sim;
      const current = c.ap.depth ? sim.commands.sternPlanes / DEG : c.manual.planes;
      const max = Math.round(sim.cfg.actuators.planesMax / DEG);
      c.manual.planes = Math.max(-max, Math.min(max, o.relative ? Math.round(current + o.angle) : o.angle));
      c.ap.depth = false;
    },
  },
  mainBallast: {
    effects: () => ({ ballast: false }),
    refuse: (c, o) => (o.action === 'flood' ? c.refuseDiveWithBridgeManned() : null),
    apply: (c, o) => {
      const sim = c.sim;
      c.shutVentsWhenFull = false;
      c.aftBlowAt = null;
      // The player handles the ballast now: an emergency blow is theirs to carry through or stop.
      c.blowCommitted = false;
      const ids = groupIds(o.group);
      // The crew on the planes follows the blow up: holding the old depth it drove the bow down 17°.
      if (o.action === 'blow' && c.ap.depth && sim.kinematics().depth > 1 && c.setpoints.depth > 0) {
        c.setpoints.depth = 0;
        c.resetDepthLoops();
        c.afterAck.push(T`Djupstyraren tar ubåten till ytan.`);
      }
      if (o.action === 'flood') sim.setVents(true, ids);
      else if (o.action === 'blow' && ids === undefined && sim.kinematics().depth > STAGED_BLOW_DEPTH) {
        // Both groups from the deep: forward first, as Ytläge does. Together they tipped the bow down 32°.
        const delay = Math.round(c.stagedBlowDelay(sim.y[2]!));
        sim.setBlow(true, groupIds('fwd'));
        c.aftBlowAt = sim.t + c.stagedBlowDelay(sim.y[2]!);
        c.afterAck.push(T`Huvudballasten för blåses först, så att fören kommer upp. Akter om ${delay} s.`);
      } else if (o.action === 'blow') sim.setBlow(true, ids);
      else {
        sim.setVents(false, ids);
        sim.setBlow(false, ids);
      }
    },
  },
  trim: {
    effects: () => ({ trim: false }),
    apply: (c, o) => {
      c.sim.requestTrimTransfer(o.litres / 1000);
    },
  },
  compensate: {
    effects: () => ({ trim: false }),
    apply: (c, o) => {
      c.sim.requestCompensation(o.litres / 1000);
    },
  },
  autopilot: {
    effects: (o) => Object.fromEntries((o.axis === 'all' ? AXES : [o.axis]).map((a) => [a, o.on])),
    apply: (c, o, k) => {
      const sim = c.sim;
      const axes = o.axis === 'all' ? (['depth', 'heading', 'speed'] as const) : ([o.axis] as const);
      for (const axis of axes) {
        if (o.on && !c.ap[axis]) {
          if (axis === 'depth') {
            // With the main ballast blown or blowing (the player's own Blås) the boat goes up whatever the
            // planes do: the surface is the target, not the depth it happens to pass (it stayed at "200 m").
            // Not a boat that floats on the surface (empty tanks, shut vents, ~1.8 m): its depth is the surface already.
            const rising = c.mainBallastHoldsAir() && Math.round(k.depth) >= CONN.diveTargetDepth;
            c.setpoints.depth = rising ? 0 : Math.round(k.depth);
            if (rising) c.afterAck.push(T`Huvudballasten är blåst: besättningen tar ubåten till ytan.`);
            c.resetDepthLoops();
          } else if (axis === 'heading') {
            c.setpoints.heading = Math.round(k.heading / DEG) % 360;
            c.autopilot.headingPid.reset();
          } else {
            c.setpoints.speed = Math.round(k.u / KNOT);
            c.autopilot.speedPid.reset();
          }
        }
        if (!o.on) {
          // Hand over without a jump: keep the last automatic command.
          if (axis === 'depth' && c.ap.depth) c.manual.planes = Math.round(sim.commands.sternPlanes / DEG);
          if (axis === 'heading' && c.ap.heading) c.manual.rudder = Math.round(sim.commands.rudder / DEG);
          if (axis === 'speed' && c.ap.speed) c.manual.rpm = Math.round(c.rpsCmd * 60);
        }
        c.ap[axis] = o.on;
      }
    },
  },
  adjustDepth: {
    effects: () => ({ depth: true }),
    // As setDepth: under an emergency blow a target under water would stop the blow (an arrow key did).
    refuse: (c, o) => c.refuseUnderBlow(adjustedDepth(c, o.deltaMetres, c.sim.kinematics())),
    apply: (c, o, k) => {
      if (!c.ap.depth) c.resetDepthLoops();
      c.setpoints.depth = adjustedDepth(c, o.deltaMetres, k);
      c.ap.depth = true;
      c.conn.onDepthOrder();
      c.checkBallastForDepth();
      c.ascent.onDepthOrder();
    },
  },
  adjustHeading: {
    effects: () => ({ heading: true }),
    apply: (c, o, k) => {
      const base = c.ap.heading ? c.setpoints.heading : Math.round(k.heading / DEG);
      if (!c.ap.heading) c.autopilot.headingPid.reset();
      c.setpoints.heading = (((base + o.deltaDegrees) % 360) + 360) % 360;
      c.ap.heading = true;
      c.ascent.onHeadingOrder();
    },
  },
  holdCourse: {
    effects: () => ({ depth: true, heading: true }),
    apply: (c, _o, k) => {
      // Under an emergency blow the depth held is the surface: the present depth fought the rise.
      c.setpoints.depth = c.blowCommitted ? 0 : Math.round(k.depth);
      if (c.blowCommitted) c.afterAck.push(T`Nödblåsning pågår: djupmålet är ytan.`);
      c.setpoints.heading = Math.round(k.heading / DEG) % 360;
      c.resetDepthLoops();
      c.autopilot.headingPid.reset();
      c.ap.depth = true;
      c.ap.heading = true;
      // As a depth order: the crew's blow for the surface is stopped and vented for a depth under water (the
      // blow went on, and the boat lay surfaced with the planes hard over to dive), or the ballast follows it.
      if (!c.blowCommitted) c.checkBallastForDepth();
      c.ascent.onDepthOrder();
      c.ascent.onHeadingOrder();
    },
  },
  dive: {
    refuse: (c) => c.refuseUnderBlow(DIVE_REFUSE_DEPTH) ?? c.refuseDiveWithBridgeManned(),
    apply: (c) => {
      const fromSurface = c.mainBallastEmpty();
      c.sim.setVents(true);
      c.shutVentsWhenFull = true;
      c.aftBlowAt = null;
      // As for a depth target from the surface (checkBallastForDepth): the crew's speed for the planes.
      // Without it D took twice as long as Periskop to periscope depth, first with "Djuprodren orkar inte".
      if (fromSurface) c.conn.onDive();
    },
  },
  surface: {
    apply: (c) => {
      const delay = Math.round(c.stagedBlowDelay(c.sim.y[2]!));
      if (c.blowMainBallast()) c.afterAck.push(T`Huvudballasten för blåses först, så att fören kommer upp. Akter om ${delay} s.`);
      if (c.ap.depth) c.setpoints.depth = 0;
    },
  },
  periscope: {
    apply: (c, o) => {
      c.sim.commands.periscopeUp = o.up;
      // The head reaches over the water down to ~14 m: deeper, raising it shows nothing.
      const depth = c.sim.kinematics().depth;
      if (o.up && depth > PERISCOPE_REACH) c.afterAck.push(T`På ${Math.round(depth)} m når periskopet inte över ytan. Gå till periskopdjup, 13 m.`);
    },
  },
  snorkel: {
    apply: (c, o) => {
      c.sim.commands.snorkelUp = o.up;
    },
  },
  radarMast: {
    apply: (c, o) => {
      c.sim.commands.radarUp = o.up;
      if (!o.up) c.radar.transmitting = false;
    },
  },
  radar: {
    refuse: (c, o) => (o.on && !c.sim.commands.radarUp ? T`Radarmasten är nere. Hissa den först.` : null),
    apply: (c, o) => {
      c.radar.transmitting = o.on;
      if (o.on && c.radar.antennaHeight() <= 0) c.afterAck.push(T`Radarn sänder när antennen är över vattnet.`);
    },
  },
  doors: {
    apply: (c, o) => {
      c.sim.commands.doorsShut = o.shut;
      // The player's call now: the crew does not open them again by itself.
      c.plant.doorsByCrew = false;
    },
  },
  drain: {
    refuse: (c, o) => (o.compartment !== null && !c.sim.systems.flooding.compartments.some((x) => x.id === o.compartment) ? T`Det finns ingen avdelning ${o.compartment}.` : null),
    apply: (c, o) => {
      c.sim.systems.flooding.drainTarget = o.compartment;
    },
  },
  ping: {
    refuse: (c) => {
      const wait = c.sonar.pingWait();
      return wait > 0 ? T`Sonaren kan pinga igen om ${Math.ceil(wait)} s.` : null;
    },
    apply: (c) => c.sonar.ping(),
  },
  diesel: {
    effects: () => ({ charging: false }),
    refuse: (c, o) =>
      o.on && c.sim.systems.flooding.fill('engine') > c.sim.cfg.damage.disableFill ? T`Maskinrummet är vattenfyllt. Dieslarna kan inte startas.` : null,
    apply: (c, o) => {
      c.sim.commands.diesel = o.on;
      if (o.on && !c.sim.systems.electrics.airAtInduction()) c.plant.dieselNeedsAir = true;
    },
  },
  bridge: {
    refuse: (c, o) => {
      if (!o.manned) return null;
      if (c.sim.bodyPointDepth(c.sim.cfg.bridge.deck) > -BRIDGE_FREEBOARD) return T`Bryggan är under vatten. Gå till ytläge först.`;
      if (c.sim.tanks.some((t) => t.ventOpen)) return T`Ubåten dyker: ventilerna till huvudballasten är öppna.`;
      return null;
    },
    apply: (c, o) => {
      c.bridgeManned = o.manned;
    },
  },
  crew: {
    // 'all' leaves locked systems as they are.
    effects: (o, c) =>
      Object.fromEntries((o.system === 'all' ? CREW_SYSTEMS.filter((x) => c.options.locks[x] === undefined) : [o.system]).map((x) => [x, o.crew])),
    apply: (c, o) => {
      const systems = o.system === 'all' ? CREW_SYSTEMS.filter((x) => c.options.locks[x] === undefined) : [o.system];
      for (const x of systems) c.setDuty(x, o.crew);
      // "Besättningen sköter allt, ja" with the depth and the trim locked to the player said too much.
      const locked = o.system === 'all' ? CREW_SYSTEMS.filter((x) => c.options.locks[x] !== undefined) : [];
      if (locked.length) c.afterAck.push(T`Utom ${swedishList(locked.map((x) => (x === 'safetyNet' ? T`skyddsnätet` : CREW_NOUN[x])))}, som scenariot låser.`);
    },
  },
  reportBearing: {
    // Nothing to see: refused, instead of the error and then "Bäring 063, ja".
    refuse: (c) => (bearingLookout(c) ? null : T`Ingen utkik: hissa periskopet eller bemanna bryggan för att se något.`),
    apply: (c, o) => {
      const sim = c.sim;
      const contacts: Record<string, number> = {};
      for (const k of c.world.contacts(c.sim)) contacts[k.vessel.def.id] = (k.bearing * 180) / Math.PI;
      c.lastBearing = { bearing: o.bearing, t: sim.t, position: [sim.y[0]!, sim.y[1]!], lookout: true, contacts };
    },
  },
};

/** Something can be seen from a raised periscope above the water or from the bridge. */
function bearingLookout(c: Controller): boolean {
  const sim = c.sim;
  return c.bridgeManned || (sim.actuators.periscope > 0.99 && sim.bodyPointDepth(sim.periscopeHead()) < 0);
}

/** Deeper than this [m] the raised periscope's head stays under water (help: about 14 m). */
const PERISCOPE_REACH = 15;

function groupIds(g: TankGroup): string[] | undefined {
  return g === 'fwd' ? ['mbt_fwd'] : g === 'aft' ? ['mbt_aft'] : undefined;
}
