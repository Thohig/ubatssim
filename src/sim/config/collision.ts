/**
 * The collision with ships (src/sim/vesselHull.ts, src/sim/systems/shipContact.ts). From the Swift port
 * (milestone 10). Source and unit per value, APPROX where the value is not checked.
 *
 * Sources:
 * - [Clarke 1983] Clarke, Gedling and Hine, "The application of manoeuvring criteria in hull design using linear
 *   theory", Trans. RINA 125 (1983): the linear derivatives Y′_v̇, N′_ṙ, Y′_v and N′_r from L, B, T and C_B.
 * - [Söding 1982] Söding, "Prediction of ship steering capabilities", Schiffstechnik 29 (1982):
 *   X_u̇ ≈ −2.7·ρ·∇^(5/3)/L².
 * - [Barrass 2004] Barrass, *Ship Design and Performance for Masters and Mates*, Elsevier 2004: block
 *   coefficients per ship type.
 */
import type { VesselKind } from '../vessel';

export const COLLISION = {
  /**
   * The block coefficient C_B = ∇/(L·B·T) per kind [–]. Freighters 0.70–0.80, ferries 0.55–0.65, trawlers
   * 0.50–0.60 [Barrass 2004]; the sailing yacht is a keel boat with a narrow underwater body (APPROX).
   */
  blockCoefficient: { freighter: 0.75, ferry: 0.6, fishing: 0.55, sail: 0.38 } satisfies Record<VesselKind, number>,
  /** The bow's length as a fraction of the ship's length: the wedge where the beam goes from B to 0 [–]. APPROX. */
  bowFraction: 0.15,
  /** The freeboard (waterline to deck) as a fraction of the draft [–], at least `minFreeboard`. APPROX. */
  freeboardRatio: 0.8,
  /** Least freeboard [m]. APPROX. */
  minFreeboard: 1.5,
  /** The yaw radius of gyration as a fraction of the length: I_z = m·(k·L)² [–]. 0.25 is usual for merchant ships. APPROX. */
  yawGyration: 0.25,
  /**
   * Least speed [m/s] in the linear damping Y_v = Y′_v·½ρL²U and N_r = N′_r·½ρL⁴U, so that a ship lying still is
   * damped too (in reality by the cross-flow drag). APPROX.
   */
  dampingSpeed: 0.5,
  /**
   * The damping per contact point [N s/m], before the scaling by m_v/(m_s + m_v). A collision between hulls is
   * plastic (the plating buckles): near critical damping for a point against the submarine's mass,
   * 2·√(k·m) ≈ 2·√(2·10⁷ · 1.5·10⁶) ≈ 1.1·10⁷, as the grounding's. Stiffness and friction are the
   * grounding's. APPROX.
   */
  damping: 1.0e7,
  /** The largest distance in depth between a ship's own contact points along its stem and corners [m] (`vesselContactPoints`). APPROX. */
  pointSpacing: 1.5,
  /** The submarine's contact points are tested only against ships within the half lengths plus this [m]. */
  reach: 10,
  /**
   * A new contact: the ship has not touched the boat for this long [s]. A contact that lets go and catches again
   * within the time (a sail scraping along the keel) is the same blow. APPROX.
   */
  episodeGap: 2,
  /**
   * A blow's energy is the work the normal forces take out of the closing motion, counted from the first touch until
   * it has grown by less than `blowActive` of itself per step for `blowQuiet` s [s], at most `blowTime` s (a touch
   * that never becomes a blow: the hull held). The hulls close in 0.1–0.5 s. APPROX.
   */
  blowQuiet: 0.2,
  blowTime: 1,
  blowActive: 0.002,
  /** The blow's energy below which the hull holds [J]: ~0.3 m/s against a big ship. APPROX. */
  holeEnergy: 6.0e4,
  /**
   * The hole's area at `referenceEnergy`; it grows linearly with the energy [m²]: 15 cm² per MJ. APPROX.
   *
   * Chosen, with `maxHole`, by what a ship striking the hull square at 10 knots (26–33 MJ, 390–500 cm²) does to the
   * boat (tests/long/collisionSurvive.long.test.ts, collisionLost.long.test.ts): an emergency the boat survives when
   * the crew shuts the doors and blows, and loses the boat when nothing is done. Measured in deep water, the boat
   * lying still: struck at 8 m by a 120 m ship, or at periscope depth by a 200 m one (12 m draft), the crew alone
   * (the safety net blows at 15 t of water) has 33–39 m³ in at the most, goes down to 32–34 m and lies on the
   * surface after 3 min; the player's Nödblåsning 30 s after the blow does as well without the safety net; with
   * nothing done the boat is lost after 3 min. A hit forward of amidships is the harder one for the crew alone
   * (collisionElsewhere.long.test.ts): 20–27 m forward the blow has 7–13 MJ, and the 110–200 cm² hole in the fore room
   * takes 1.5–3.5 min to give the safety net its 15 t, so the bow-heavy boat is at 74–108 m before it comes up (13 m
   * with the player's Nödblåsning after 30 s); with the air bottles at half pressure it still comes up, at 30 % it is
   * lost. The crew brings the boat up with up to 80 cm² per MJ after a blow at
   * 10 knots (lost from 90), but the area's ships go 12 knots, and a boat struck at periscope depth by the 200 m ship
   * at 12 knots (47 MJ) rises into its keel: it comes up with a 500 cm² hole, barely with 600, and is lost with 700.
   * On the surface the hole lies 1.7 m down, and 12 m³ come in whatever is done: no value loses the boat there
   * with nothing done before it loses it under water with the crew.
   */
  referenceHole: 1.5e-3,
  /** [J]: a big ship against the boat at ~1.2 m/s. APPROX. */
  referenceEnergy: 1.0e6,
  /** The largest hole a blow can make [m²]: the largest the crew brings the boat up with from under a big ship's keel (`referenceHole`). APPROX. */
  maxHole: 0.05,
  /** A ship lighter than this can sink from a blow [kg]: fishing boats and sailing yachts. APPROX. */
  sinkableMass: 5.0e5,
  /**
   * Such a ship sinks when the blow's energy per kilogram of its mass is larger than this [J/kg]. Measured
   * (tests/long/collision.long.test.ts), the boat ramming the ship's side: the fishing boat (183 t) takes 4.6 J/kg
   * at 2.4 m/s and backs and stops, 5.4 at 2.6 m/s and sinks; the yacht (29 t) 4.5 at 2.0 m/s and 5.4 at 2.2 m/s
   * (a ship struck on its side takes the blow with its added mass in sway). APPROX.
   */
  sinkEnergy: 5.0,
  /** After a collision the ship backs with this deceleration until it lies still [m/s²]. APPROX. */
  crashStop: 0.3,
  /** Still for this long [s] before it goes on along its route. APPROX. */
  standStill: 120,
  /**
   * It does not go on while a submarine its hull would strike lies in its way: within this distance ahead of the bow
   * [m], within `clearAbeam` [m] of the lane its beam sweeps (the boat's own width across the lane counted), and
   * with its sail's top less than `clearBelow` [m] under the keel. APPROX.
   */
  clearAhead: 150,
  clearAbeam: 3,
  clearBelow: 1,
  /**
   * With a boat still in the way this long [s] after the wait, the ship backs away `backAway` m at `backSpeed` m/s and
   * goes round the boat at no more than `detourSpeed` m/s: for a point abeam of it, `detourClear` m clear of the boat
   * on the side away from its middle, which it has reached within `detourArrival` m. APPROX.
   */
  blockedWait: 300,
  backAway: 100,
  backSpeed: 1.5,
  detourSpeed: 3,
  detourClear: 40,
  detourArrival: 30,
  /** A ship making more than this [m/s] ahead is under way. APPROX. */
  underWay: 0.3,
  /**
   * The lookout: a ship under way sees a submarine with its sail above the water, and knows of one it has struck for
   * `remember` s [s] (then also at periscope depth, while its hull could strike it), when the boat lies along the
   * track it will follow (`Vessel.track`, through the turns of its route) within `lookAhead` m of the bow [m] plus
   * the distance it stops in, the lane `lookAbeam` m wider on each side [m]. With `detourRoom` m [m] or more to the
   * boat it goes round it as after a collision; nearer, or with no way round, it stops and waits (`Vessel.giveWay`)
   * for as long as the lookout has the boat in the way, and then backs away to go round as after a collision. APPROX.
   */
  remember: 7200,
  /** The lookout looks once in this many time steps [–] (0.1 s): the ship moves less than a metre meanwhile. */
  lookEvery: 10,
  lookAhead: 300,
  lookAbeam: 10,
  detourRoom: 120,
  /**
   * The way round a boat must have water: the sea bed deeper than the draft + `detourKeel` m [m] (as the lanes'
   * test asks of the routes) under the ship's middle and `detourBank` m [m] outside each side of it, at every point
   * of the track it would follow (`Vessel.track`: turning as it can to the point abeam of the boat, and
   * `detourOnward` m [m] on along its route). The track must also stay clear of every other boat it sees. APPROX.
   */
  detourKeel: 3,
  detourBank: 10,
  detourOnward: 300,
  /** A detour laid for a boat is laid again when the boat has moved this far [m]. APPROX. */
  detourMoved: 20,
  /** Round the boat, a waypoint nearer than this [m] counts as passed: the boat may lie on it. APPROX. */
  detourSkip: 200,
} as const;
