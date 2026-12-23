/**
 * The struck boat of the collision's outcome tests (collisionSurvive.long.test.ts, collisionLost.long.test.ts,
 * collisionElsewhere.long.test.ts).
 *
 * The goal the hole's size is chosen for (`COLLISION.referenceHole`, 15 cm² per MJ, at most `maxHole`): a ship
 * striking the boat's hull square at 10 knots is an emergency the boat survives when the crew shuts the doors and
 * blows, and loses the boat when nothing is done.
 */
import { Controller } from '../../src/control/controller';
import { BOAT_LOST, HULL_COLLAPSED } from '../../src/control/plantWatch';
import { Simulation } from '../../src/sim/simulation';
import type { VesselDef } from '../../src/sim/vessel';

export const KN = 1852 / 3600;
const still = { speed: 0, toward: 0, decay: 50 };

/**
 * A freighter going east at `knots`, its bow 40 m west of the boat. 120 m with 7 m draft is the tests' cargo ship;
 * 200 m is the Atlantic's M/S Atlantica (12 m draft), whose keel reaches the hull of a boat at periscope depth. It
 * keeps no lookout: these are the tests of the blow.
 */
export const freighter = (length: number, knots: number): VesselDef => ({
  id: 'f', name: 'M/S Ett', kind: 'freighter', length, beam: length * 0.15, draft: length === 120 ? 7 : length * 0.06, speed: knots * KN, turnRate: 0.02,
  route: [[0, -40 - length / 2], [0, 6000]], repeat: 'loop', propellerRps: 1, blades: 4, lookout: false,
});

/** Who does what after the blow. */
export type Hands =
  /** The crew has everything (as every game starts): it shuts the doors, and the safety net blows. */
  | 'crew'
  /** The crew without the safety net, and nobody blows. */
  | 'noNet'
  /** The crew without the safety net; the player orders Nödblåsning 30 s after the blow. */
  | 'playerBlows'
  /** Nobody does anything: the player has every system and gives no order, and the doors are left open. */
  | 'nothing';

export interface Outcome {
  c: Controller;
  /** When the blow was logged [s], its energy [J] and the hole [m²]. */
  hit: number;
  /** When the safety net's blow was logged [s after the blow], or null. */
  netBlew: number | null;
  energy: number;
  hole: number;
  /** When the boat was lost [s after the blow], or null. */
  lostAfter: number | null;
  /** The most water inside [m³] and the greatest depth [m] after the blow. */
  maxWater: number;
  maxDepth: number;
  /** The water inside a minute before the end, and at the end [m³]. */
  waterBefore: number;
  water: number;
}

/**
 * True if the boat has come through it: not lost, lying on the surface (the hull's axis less than 3 m down), and the water
 * inside falling (the holes only shrink as the crew seals them, so from here it gets better). The runs to 20 minutes
 * when the hole's size was chosen ended the same way: on the surface at 1.9–2.0 m with 15–25 m³ left and falling.
 */
export const cameThrough = (o: Outcome): boolean =>
  o.lostAfter === null && !o.c.sim.systems.flooding.collapsed && o.c.sim.y[2]! < 3 && o.water < o.waterBefore;

/**
 * The boat lying still across the ship's course in deep water, at `depth` m (null: on the surface), struck
 * amidships, or `forward` m forward of amidships; runs `minutes` after the blow, or until the boat is lost.
 */
export function struck(ship: VesselDef, depth: number | null, hands: Hands, minutes: number, forward = 0): Outcome {
  const sim = new Simulation({ area: 'atlantic', current: still, heading: 0, north: -forward, ...(depth === null ? {} : { depth, neutral: true }) });
  const c = new Controller(sim);
  c.world.add([ship]);
  if (hands === 'nothing') sim.commands.rps = 0;
  else {
    c.crewTakesAll();
    if (hands !== 'crew') c.submit({ kind: 'crew', system: 'safetyNet', crew: false }, 'touch');
    c.submit({ kind: 'setDepth', depth: depth ?? 0 }, 'touch');
    c.submit({ kind: 'setSpeed', knots: 0 }, 'touch');
  }
  const fl = sim.systems.flooding;
  const out: Outcome = { c, hit: NaN, netBlew: null, energy: 0, hole: 0, lostAfter: null, maxWater: 0, maxDepth: 0, waterBefore: 0, water: 0 };
  let seen = 0;
  let blown = false;
  for (let i = 0; i < 100 * (60 + minutes * 60); i++) {
    c.step();
    for (; seen < c.log.length; seen++) {
      const e = c.log[seen]!;
      if (Number.isNaN(out.hit) && e.text.startsWith('Kollision med')) {
        out.hit = e.t;
        out.energy = e.energy ?? 0;
        out.hole = fl.compartments.reduce((a, x) => a + x.holeArea, 0);
      }
      if (out.netBlew === null && e.text.startsWith('Assistent: nödblåsning')) out.netBlew = e.t - out.hit;
      if (out.lostAfter === null && (e.text === BOAT_LOST || e.text === HULL_COLLAPSED)) out.lostAfter = e.t - out.hit;
    }
    if (Number.isNaN(out.hit)) continue;
    // The doors the watch shut at the leak are opened again: left open.
    if (hands === 'nothing' && sim.commands.doorsShut && i % 100 === 0) c.submit({ kind: 'doors', shut: false }, 'touch');
    if (hands === 'playerBlows' && !blown && sim.t >= out.hit + 30) {
      blown = true;
      // Nödblåsning (`submitEmergencyBlow`): blow, full ahead, the surface as the depth target.
      c.submit({ kind: 'surface' }, 'touch');
      c.submit({ kind: 'setSpeed', knots: 16 }, 'touch');
      c.submit({ kind: 'setDepth', depth: 0 }, 'touch');
    }
    out.maxWater = Math.max(out.maxWater, fl.water);
    out.maxDepth = Math.max(out.maxDepth, sim.y[2]!);
    if (sim.t <= out.hit + minutes * 60 - 60) out.waterBefore = fl.water;
    if (out.lostAfter !== null || sim.t >= out.hit + minutes * 60) break;
  }
  out.water = fl.water;
  return out;
}

/** The main ballast's volume [m³]: the most water the boat can carry and still come up. */
export const reserve = (c: Controller): number => c.sim.cfg.tanks.filter((t) => t.kind === 'mainBallast').reduce((s, t) => s + t.volume, 0);
