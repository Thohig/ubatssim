# The physics model

**English** · [Svenska](fysikmodell.md)

This document describes how the simulation in `src/sim/` works: equations, data, sources and the simplifications made. All parameters are in `src/sim/config/` with a comment giving source and unit. Values that have not been checked against the stated source are marked `// APPROX`.

## Sources

| Short name | Source |
|---|---|
| [F21] | T. I. Fossen, *Handbook of Marine Craft Hydrodynamics and Motion Control*, 2nd ed., Wiley 2021. Equations of motion, Coriolis, added mass for spheroids, cross-flow drag. |
| [R90] | R. F. Roddy, *Investigation of the Stability and Control Characteristics of Several Configurations of the DARPA SUBOFF Model*, DTRC/SHD-1298-08, 1990. The order of magnitude of the linear manoeuvring coefficients. |
| [P01] | T. Prestero, *Verification of a Six-Degree of Freedom Simulation Model for the REMUS AUV*, MIT 2001. The layout of the fin and propeller model. |
| [WB] | Wageningen B-series, open-water diagrams. Linearised K_T and K_Q. |
| [C12] | J. Carlton, *Marine Propellers and Propulsion*, 3rd ed., Butterworth-Heinemann 2012, ch. 6. The propeller astern (four-quadrant data). |
| EOS-80 | UNESCO's equation of state for seawater. Density and compressibility. |
| [U83] | R. J. Urick, *Principles of Underwater Sound*, 3rd ed., 1983. The sonar equation, spherical spreading, ambient noise by sea state. |
| [R04] | D. Ross, *Mechanics of Underwater Noise*, 1987/2004. Radiated noise of ships and how it grows with speed. |
| [Morison et al. 1950] | J. R. Morison, M. P. O'Brien, J. W. Johnson and S. A. Schaaf, "The force exerted by surface waves on piles", *Petroleum Transactions* 189 (1950). The inertia force of the waves. |
| DNV-RP-C205 | DNV, *Environmental Conditions and Environmental Loads*, 2021. Added mass for plates (the sail) and Morison's equation (§6). |
| [Clarke 1983] | D. Clarke, P. Gedling and G. Hine, "The application of manoeuvring criteria in hull design using linear theory", *Trans. RINA* 125 (1983). The ships' Y_v̇, N_ṙ, Y_v and N_r. |
| [Söding 1982] | H. Söding, "Prediction of ship steering capabilities", *Schiffstechnik* 29 (1982). The ships' X_u̇. |
| [Barrass 2004] | C. B. Barrass, *Ship Design and Performance for Masters and Mates*, Elsevier 2004. Block coefficients per ship type. |

## Coordinate systems and state

- **The world:** NED (x north, y east, z down).
- **The body:** FRD (x forward, y starboard, z down). The origin is amidships on the hull's centreline.
- **State:** 14 elements.
  - position η₁ = (x, y, z)
  - quaternion q = (w, x, y, z), body → world
  - body velocities ν = (u, v, w, p, q, r)
  - propeller shaft speed n [rev/s].
- **Other state** is updated explicitly once per time step: the deflections of the rudder and stern planes, the positions of the masts, the water and air content of the tanks, the HP air, the remaining pump quantities, the water and the holes in the compartments, the battery charge and the generator power. The order is fixed: actuators, main ballast, pumps, flooding, compressors, electrics.

## Equations of motion

Following [F21] ch. 3 and 6:

```
η̇₁ = R(q) ν₁
q̇  = ½ q ⊗ (0, ν₂)
(M_RB + M_A) ν̇ + C_RB(ν) ν = τ
τ  = g(η) + τ_damping + τ_fins + τ_propeller + τ_contact
```

- **M_RB** is built from total mass, centre of gravity r_g and inertia about the centre of gravity, with the parallel-axis theorem ([F21] eq. 3.44).
- **C_RB(ν)ν** is computed in Kirchhoff's form ([F21] Theorem 3.2), which is skew-symmetric and therefore neither adds nor removes energy.
- **The added mass of the sail** (`sailAddedMassMatrix`): the sail is a thin plate that only pushes water sideways. With its mirror image in the hull it is a plate 2·4.6 × 7 m, and m = C_A·ρ·(π/4)·c²·2h / 2 with C_A = 0.654 (`hydro.sailAddedMass`, DNV-RP-C205 table D-2, APPROX), ~119 t. The mass acts at the sail's point, whose sideways speed is v + r·x − p·z, so M_A gets m·JᵀJ with J = (0, 1, 0, −z, 0, x): the couplings Y_ṗ, Y_ṙ and K_ṙ, and larger K_ṗ and N_ṙ. The pressure over the height is elliptical, so the centroid is 4h/(3π) above the hull. K_ṗ goes from 0.74·10⁶ to 3.9·10⁶ kg·m², so the submarine rolls more slowly. M_A is no longer diagonal: the current term M_A·ν̇_c takes the whole columns, so the sail gives moments too. The Munk moment is computed on the hull alone. From the Swift port (milestone 9). Only the part of the sail that is under water counts (`sailWetness`, with the wave where the sail stands): the height h becomes the wet height, both here and for the sail's lift, which acts at the middle of the wet part. Surfaced both are zero. Earlier the whole sail counted as wet on the surface too: 119 t held back the roll (1–1.6° in a rough sea), and the lift heeled the submarine 9.5° into a turn at 15 knots.
- **C_A** is not included separately. The linear manoeuvring coefficients come from captive-model tests and already contain the Coriolis and Munk contributions of the added mass. Adding C_A would count them twice.
- **Integration:** classical RK4 with dt = 0.01 s (100 Hz). The quaternion is normalised after every step. The mass properties are frozen during the step. The simulation is deterministic.

## Hull and mass

- **The hull** is a body of revolution, 60 m long with a radius of 3.1 m: elliptical bow (9 m), cylindrical midbody and parabolic stern (16 m). The volume is ~1,496 m³, i.e. ~1,530 t submerged displacement.
- **Tanks** are data (`TankDef`): id, type, position, shape, volume and fill fraction.

  | Tank | Volume | Position (x) |
  |---|---|---|
  | Main ballast forward | 110 m³ | +24 m |
  | Main ballast aft | 110 m³ | −23.5 m |
  | Trim tank forward | 7.5 m³ | +18 m |
  | Trim tank aft | 7.5 m³ | −17 m |
  | Compensating tank | 20 m³ | amidships |

  The centre of gravity of the water in a tank moves with the fill fraction (the tank fills from the bottom).
- **Compartments** (fore compartment, control room, accommodation and batteries, engine room, motor room) exist as data for the future cutaway view.
- **Dry weight and dry centre of gravity** are derived from the design condition. The submarine is to be neutral and level at 25 m with full main ballast and the other tanks at the design fill, with the centre of gravity BG = 0.35 m below the centre of buoyancy. That gives ~1,290 t dry weight and ~14 % reserve buoyancy when surfaced.
- **Mass properties** are recomputed every time step: mass, centre of gravity and inertia (the tank water as point masses, with the parallel-axis theorem).

## Hydrostatics

- **Strip model:** the hull is divided into 80 strips. For each strip the submerged area of the circle and its centroid are computed exactly, for a straight waterline in the plane of the strip that accounts for heel and pitch. The sum gives buoyancy, centre of buoyancy and righting moment in every attitude, from surfaced to fully submerged.
- **The sail** is free-flooding and gives no buoyancy.
- **Density of the water:** ρ(z) = ρ₀(1 + κ_w ρ₀ g z) + Σ Δρᵢ·s((z − topᵢ)/(bottomᵢ − topᵢ)), where s is a smooth step function (smoothstep) and κ_w = 4.4·10⁻¹⁰ Pa⁻¹. The surface density ρ₀ and the layers depend on the sea area (`config/waters.ts`, EOS-80):

  | Area | ρ₀ (kg/m³) | Layers |
  |---|---|---|
  | Västerhavet (the Swedish west coast) | 1,025.0 | +0.8 kg/m³ at 40–70 m (thermocline) |
  | The Baltic Sea | 1,005.4 | +0.6 at 20–40 m (thermocline), +2.4 at 60–80 m (halocline) |
  | The fjord | 1,012.0 | +14.5 at 3–9 m (bottom of the freshwater layer) |
  | The Atlantic | 1,026.6 | +0.6 at 50–150 m |

- **The pressure** is the exact integral of the density profile: p(z) = p_atm + g[ρ₀z + ρ₀²κ_w g z²/2 + Σ Δρᵢ·Iᵢ(z)], where Iᵢ is the integral of smoothstep (t³ − t⁴/2 within the layer).
- **Fixed ballast per area:** the dry weight is derived with the area's water profile, as when a navy adjusts the ballast in port before a new sea. The submarine is therefore neutral at the design depth in every area, and the differences are felt in the layers. The compensating tank (20 m³) would not be enough for the difference between the surface water of Västerhavet and of the Baltic (~30 t).
- **Neutral start:** the start condition `neutral` adjusts the compensating tank so that the buoyancy equals the weight at the start depth.
- **Compression of the hull:** V = V₀(1 − κ_h Δp) with κ_h = 6·10⁻¹⁰ Pa⁻¹ (APPROX). Since κ_h > κ_w the submarine slowly becomes heavier the deeper it goes, like real steel hulls.
- **Gravity** acts at the centre of gravity.

- **Free surface** (`src/sim/freeSurface.ts`): the water in a partly filled tank or a flooded compartment stays level in the world, so when the submarine heels or pitches it moves towards the low side and gives a moment in the same direction. The righting arm is reduced by ρ·i/Δ per free surface, where i is the second moment of area of the surface about its own axis [F21 §4.1]. The centre of gravity moves δ = (i_y·n_x, i_x·n_y)/(V·n_z), with n the direction of gravity in the body, at most one sixth of the length and breadth of the surface (a half-full box tilted until the water is a wedge), and the weight at that point gives the moment δ × m·g·n. For small angles that is ρ·g·i·sin φ. Box-shaped tanks have the same surface at every height and are faded in within 2 % of empty and full (`FREE_SURFACE.edge`, APPROX); in cylinders and compartments the breadth of the surface is the chord at the height of the water. The trim tanks and the compensating tank take ~4 % of BG in heel and ~12 % in pitch; a half-full control room almost the whole righting arm in pitch. The surfaces are recomputed with the mass properties. When the crew stops a shallow blow and vents for a depth target, the depth loops are reset: with the free surface the pitch integral otherwise held the submarine near the surface for minutes. From the Swift port (milestone 9).

## Current and sea state

- **Current:** each area has a surface current v_c = U·e^(−d/d₀) in a fixed direction: Västerhavet 0.25 m/s northwards (d₀ = 20 m), the Baltic 0.1 m/s (15 m), the fjord 0.4 m/s southwards (6 m) and the Atlantic 0.3 m/s towards the north-east (150 m). APPROX.
- **Relative velocity:** damping, fins, propeller (the advance velocity V_a) and the periscope mast are computed on ν_r = ν − ν_c [F21 §10.3]. The motion over the ground is given by ν. For a current that is constant in NED, ν̇_c = −ω × v_c in body axes, and (M_RB + M_A)ν̇ gets the addition M_A·ν̇_c.
- **The speed log** shows the speed through the water, and the autopilot controls on it. Speed and course over the ground are shown separately. The initial speed is through the water, so the submarine drifts with the current from the start.
- **Waves:** a deterministic sum of seven regular deep-water waves (ω² = gk) with amplitudes from a Pierson–Moskowitz spectrum, spread ±0.5 rad in direction and 0.75–1.7·ω_p in frequency. Σa² = Hs²/8 gives the right significant wave height. The phases are fixed.

  | Sea state | Hs | Tp |
  |---|---|---|
  | Calm | 0 | – |
  | Moderate sea | 1.25 m | 6 s |
  | Rough sea | 3 m | 8.5 s |

- **The waves in the physics:**
  - Each strip in the hydrostatics is computed against the local water surface η(x, y, t) (Froude–Krylov in hydrostatic form).
  - The orbital velocity of the waves (linear theory, decays as e^(−kd)) is added to the current in the relative velocity.
  - The depth of the periscope head and of the bridge is computed against the wave surface.
  - **The inertia force** (`src/sim/waveForces.ts`): Morison's inertia term per strip, ρ·(C_FK + C_a)·A·dx·a_n, where a_n is the total acceleration of the water Du/Dt (local plus convective, `waveTotalAcceleration`) perpendicular to the hull's axis [Morison et al. 1950; DNV-RP-C205 §6]. C_FK = 1 is the pressure gradient in the undisturbed wave, and C_a = k₂ from Lamb's factors, the same as in M_A, so that a neutral submarine without way follows the water. Previously a submerged hull felt no wave. At the surface the hydrostatics already take the pressure of the wave strip by strip, so the Froude–Krylov part is faded in from a half to a fully submerged strip. APPROX.
  - **The suction effect** (`waveSuction`, `Simulation.seaSuction`): the second-order mean force towards the surface, (1 + C_a)·ρ·V·Σ k·a²·ω²·e^(−2kd). With the hull's axis at 13 m (periscope depth) ~2.3 t in a rough sea and ~0.3 t in a moderate one, at 25 m ~0.5 t and ~0.03 t, at 40 m ~0.1 t in a rough sea (measured with `seaSuction`). It comes out of the inertia force (the convective part) and is part of the physics; `seaSuction` is the mean value for the crew. The test compares the mean of the simulated force with the formula to within 5 %.
  - From the Swift port (milestone 9).
- **Submerged fraction** (`submergedFraction`, surfaced in the instruments and the trim assistant) is computed from the shape of the hull without the compressibility. With it included the fraction fell below 0.999 at ~166 m, and deep water was shown as surfaced.
- **Surfaced:**
  - **Radiation damping:** where the hull cuts the waterline a vertical force −c·b·dx·w acts per strip, where b is the breadth of the waterline and w the vertical speed of the strip relative to the water. c = 4,000 N s/m³ gives ζ ≈ 0.2 in heave at zero speed. APPROX. Without it there was no damping in heave, and the heave resonance (~6 s) gave unreasonable motions in a rough sea.
  - **Low-pressure blower:** when the bridge is manned it blows 1.5 m³/s of air (free air) into the main ballast, up to 0.7 bar overpressure. Otherwise the waves pump the air out through the bottom openings. APPROX.

## Main ballast and compressed air

- **Ideal gas at constant temperature (Boyle's law):** p·V is proportional to the amount of air, and the state is p·V for the air in each tank.
- **Equilibrium:** the tank is open to the sea at the bottom, so the pressure of the air is the hydrostatic pressure at the inner water surface:

  ```
  p_air = p(z_bottom) − ρ g H f,    V_air = (1 − f) V_tank,    p_air · V_air = PV
  ```

  The fill fraction f is solved from a quadratic equation. The air is compressed when the submarine dives and expands when it rises. Air that does not fit bubbles out through the bottom openings.
- **Venting:** when the vent is open, air flows out through an orifice with C_d A √(2Δp/ρ_air), at most the speed of sound. That gives a flooding time of ~50 s from surfaced.
- **Blowing:** the PV flow is k·√(p_bottle² − p_tank²). The bottles hold 6 m³ at 250 bar, and the bottle pressure falls according to Boyle. A level switch shuts off the blow when the tank is empty. An emergency blow from 255 m empties the bottles to ~15 bar.
- **Compressors** (`systems/compressor.ts`): when air reaches the intake (surfaced, or the snorkel head above the water) and the bottles are below 250 bar, p·V in the bottles increases by 0.1 MPa·m³/s (empty to full in 25 min), and the electrics are loaded with 60 kW. With full bottles they stand still, so a submarine that never blows is computed exactly as before.
- **Trim and compensating tanks:** pumped at 5 and 6 l/s respectively. The trim tanks are pumped between forward and aft, the compensating tank to and from the sea.

## Hydrodynamics

**Added mass:** diagonal, from a prolate spheroid of the same length and breadth, with Lamb's k-factors ([F21] §6.3), scaled to the actual displacement:
- X_u̇ = −k₁ m_f
- Y_v̇ = Z_ẇ = −k₂ m_f
- M_q̇ = N_ṙ = −k′ I_f
- K_ṗ = 10 % of the roll inertia (APPROX).

**Damping** in the prime system [F21], scaled with L = 60 m. Linear terms are scaled with U = |ν₁|:
```
X = ½ρL² X′uu u|u|
Y = ½ρL² Y′v U v + ½ρL³ Y′r U r        N = ½ρL³ N′v U v + ½ρL⁴ N′r U r
Z = ½ρL² Z′w U w + ½ρL³ Z′q U q        M = ½ρL³ M′w u w + ½ρL⁴ M′q U q
K = ½ρL⁴ K′p U p + K_pp p|p|
```
- **The moments from the angle of attack** (`angleOfAttackMoments` in hydrodynamics.ts): M′w and N′v are the whole moment going ahead, and are split into the Munk moment and the fin part. The Munk part is Kirchhoff's term from the added mass of the hull, (m₃₃ − m₁₁) in pitch and (m₂₂ − m₁₁) in yaw from `addedMassMatrix` at the surface density (`hullMunk`, `Simulation.munk`; the hull without the sail), M′ ≈ 0.013. It goes with u·w and −u·v. The rest, the fins and the viscous lift of the hull (M′w − Munk ≈ −0.0075, stabilising; N′v + Munk ≈ +0.005), goes with |u|·w and |u|·v. Going ahead the pitch moment is the same as before, ½ρL³M′w·u·w, and the yaw moment ½ρL³N′v·u·v, within 2 % of the earlier U·v. Going astern only the Munk part changes sign: previously the fin part also changed sign in pitch, and the Munk part did not in yaw. Without speed ahead or astern both vanish, so a submarine rising straight up gets no moment (with U·w a submarine that blew with a little way on got a bow-down moment however it moved). Astern the submarine is therefore unstable in pitch and yaw, and faster than ~3 knots also without pitch rate, since the Munk moment grows with u² and the righting arm does not. From the Swift port (milestone 9).
- **Additions:**
  - cross-flow drag integrated along the hull (C_D = 0.8)
  - small linear terms in physical units, so that motions are damped even at zero speed. In sway and heave they are 1·10⁴ N/(m/s) without way and 4·10⁴ with way (`hydro.way`: the addition 3·10⁴ grows as (u/1 m/s)² and is full from 1 m/s ahead or astern). With way on they stand for part of the normal force of the hull, and the autopilots are tuned with them. Without way 4·10⁴ was four times the cross-flow drag at the speeds of hovering (~1.3·10⁵·w² N) and halved them. From 1 m/s it is computed exactly as before.
- **The coefficients** are taken in order of magnitude from SUBOFF [R90] but are marked APPROX. The tests check that they give:
  - straight-line stability in the horizontal and vertical planes (C_H > 0, C_V > 0)
  - passivity (the symmetric part of the linear damping is positive definite).

## Rudder, stern planes and sail

The lift is ½ρU²·A·C_L(α) with a linear lift curve, stall at ~22° and a plateau of 70 % after the stall. Induced drag is C_L²/(πΛ).

| Surface | Area | Position |
|---|---|---|
| Rudder (vertical) | 10 m² | −27 m |
| Stern planes (horizontal) | 10 m² | −26.5 m |
| The sail | 30 m² | +8 m, 5.4 m above the centreline |

- **Local inflow:** the velocity of the fin is ν₁ + ν₂ × r_fin, which gives the local angle of attack.
- **Movable fins:** the hull coefficients already contain the contribution of fixed fins, so only the increase from the deflection is added: ΔC_L = C_L(δ + α_f) − C_L(α_f).
- **The wave-making resistance** (`waveResistance`, `hydro.waves`): a submarine near the surface makes waves of its own, and they cost power. X = ½ρL²·X′ww·x⁶/(1 + x⁶)·f·u|u| with X′ww = −0.0066 (6 times the hull's X′uu) and x = Fr/0.257, Fr = u/√(gL). f is 1 until the back of the hull is under water and then e^(−2gz/u²) at the depth z below that, as the square of the waves' height, and it is faded out so that the resistance is exactly zero from 18.6 m (three diameters). The curve is fitted (APPROX) to the surfaced top speed of boats of the same size: Type 209/1200 11–11.5, Gotland 11 and Type 212 12 knots, against 20–22 submerged (figures from encyclopedias). The speeds surfaced become 8 knots at 0.37 MW, 10 at 1.3 MW and 11.4 at most at 2.9 MW; earlier the top speed was 18.9 there too. At 13 m Full fram makes 17.2 knots, and at periscope speed (6 knots at most) nothing is noticed. `rpsForSpeed` includes the resistance at the submarine's depth. The depth is counted from still water, and the water ahead and astern of the submarine is not changed.
- **The roll on the surface:** the period is ~8 s. The linear roll damping without way is 6·10⁵ Nm/(rad/s) with the sail dry (`lowSpeed.KpSurfaced`), 5 % of critical, and 2·10⁶ submerged, in between by the wet part of the sail. 5 % is the viscous roll damping that Hermanski and Kim (2010) used for a surfaced submarine, according to the Journal of Ocean Engineering and Technology (2022); the original has not been read (APPROX). In a rough beam sea (H_s 3 m) the submarine rolls ~20° at most, since the waves' period (8.5 s) is near its own. In a moderate sea ~5°.
- **The yaw damping without way** (`lowSpeed.Nr`, 4·10⁷ Nm/(rad/s), APPROX) fades ahead with (u/1 m/s)² and is gone from 1 m/s; from there N′r damps. It used to act at every speed, and 180° at 4 knots took 334 s. Astern it stays: without it a surfaced submarine stands only 0.1–0.2°/s before it swings round.
- **The sail** is not in the hull coefficients and contributes its whole lift. That gives the typical heel into the turn.
- **Astern:** when the water comes from aft the deflection is counted with the opposite sign (−δ), since the trailing edge of the fin then meets the water first. A rudder deflection to starboard then turns the bow to port, and planes to dive lift the bow.
- **The deflections** follow the set-point at no more than 4°/s, and the maximum is ±30°.
- **Signs:** positive rudder = starboard, positive stern planes = dive.

## Propeller

```
2π J_shaft ṅ = Q_motor − Q_prop
T = ρD⁴(a n|n| − b V_a|n|/D),   Q = ρD⁵(c n|n| − d V_a|n|/D),   V_a = u(1 − w)
```
- **The propeller:** D = 3.0 m, w = 0.25 and t = 0.15. The form above is linear K_T(J) and K_Q(J) [WB] written so that they are smooth through n = 0.
- **Astern (n < 0):** all four coefficients are multiplied by 0.6. The blades meet the water with their backs, and a fixed-pitch propeller gives roughly 55–70 % of the ahead thrust at the same shaft speed [C12] (APPROX). Both terms are zero at n = 0, so force and torque are continuous. The form also holds when the shaft turns against the direction of travel, i.e. when braking.
- **The motor:** speed-controlled, with torque feedforward and P feedback, limited to 160 kNm and 2.9 MW. Astern the drive allows at most 1.8 rev/s (108 rpm) (APPROX). The submarine is directionally unstable stern first, and astern is used only for manoeuvring.
- **The reaction torque** −Q acts on the hull and gives a small heel.
- **Braking:** while the submarine is moving ahead through the water (u > 0.3 m/s) the drive allows astern revolutions up to 3.0 rev/s (180 rpm), since the stability reason behind 108 rpm applies to going stern first. The torque and power of the motor limit. Stopp (Stop, speed target 0) backs at full power until u < 0.5 m/s and then hands over to the speed autopilot, which is reset. From 8 knots: stopped after ~58 s and 156 m (previously 205 s and 293 m).
- **Result:** ~19 knots at 240 rpm ahead submerged, ~11.4 knots surfaced (the wave-making resistance, 2.9 MW at 223 rpm) and ~6.5 knots at 108 rpm astern.
- **The hull astern:** the same coefficients as ahead. The terms that depend on u change sign with the speed, and the fins get the water from aft (see Rudder, stern planes and sail). How well a ship model for ahead speed describes going stern first has not been checked (APPROX).

## Periscope, snorkel and bridge

- **The snorkel** is a thicker mast (D = 0.5 m) next to the periscope, with its foot at x = 6.4 m. It is raised 7.2 m in 10 s, and the head reaches above still water down to ~14 m depth. The mast gives drag in the same way as the periscope (`systems/masts.ts`, one class for both). The head valve is open as long as the head is at least 0.15 m above the local wave surface.
- **The periscope** is a telescopic mast with its foot at the top of the sail (x = 8.6 m, 7.7 m above the centreline). It is raised 7.5 m in 8 s. When up, the head is 15.2 m above the centreline, so it reaches above still water down to ~14 m depth (CO), with the keel at ~17 m. Periscope depth in the game is 13 m.
- **Drag of the mast:** the wetted part of the mast gives cross-flow drag ½ρC_D·D·L·u|u| (C_D = 1.0, D = 0.35 m) in the fore-and-aft and sideways directions, with a moment about its middle. At 8 knots that is a few kN.
- **The bridge:** the eye point is 8.6 m above the centreline, the bridge deck at 7.4 m and the bridge coaming 1.1 m above the deck. If the water reaches over the coaming the bridge is cleared.

## Battery and diesels (`systems/electrics.ts`)

A subsystem that is updated once per time step, after the flooding.

```
load        = P_shaft / η + P_hotel + P_bilge         η = 0.92,  P_hotel = 60 kW,  P_bilge = 25 kW
generators  = min(P_gen, load + P_gen · a(SoC))        P_gen = 1.2 MW (two diesels), ramps up 80 kW/s
battery     = load − generators                        (positive = discharge)
SoC        ← SoC − battery · dt / E                    E = 6 MWh (21.6 GJ)
a(SoC)      = 1 below 80 %, then linearly down to 0.1 at 100 %   (charge acceptance of the lead-acid battery)
```

- **The shaft power** is the torque of the motor times the angular velocity of the shaft in the current state (`propellerForces`). A motor that brakes recovers nothing.
- **The diesels** run when they are ordered and get air: surfaced (the bridge deck at least 0.3 m above the water) or with the snorkel head above the water. Diesels that are already running manage 4 s without air, when a wave washes over the head. Then they stop. Stopped diesels start only with air.
- **The power limit of the motor** is 2.9 MW as long as the battery has more than 2 %. Below that the limit falls linearly towards what the generators give beyond the hotel load and the bilge pump (times η). An empty battery without diesels gives no power at all. The limit goes into `propellerForces` and into the telemetry cache.
- **A flooded engine room** (over 30 %) stops the diesels, and a flooded motor room stops the motor.
- **The values** (APPROX) are typical of the class: 4–8 MWh of lead-acid cells and two generators of 0.5–0.8 MW. The battery lasts ~50 h at 4 knots, ~16 h at 8 knots and under 2 h at full speed. Snorkelling charges ~1.1 MW.
- **The crew** (src/control) starts the diesels below 95 % and stops them at 99 %, but only the player raises the snorkel.

## Flooding (`systems/flooding.ts`)

The five compartments of the pressure hull can take in water through holes.

```
Q = C_d · A · √(2 Δp / ρ)        C_d = 0.6,  Δp = the pressure at the middle of the compartment − atmospheric pressure
A ← A · e^(−dt/τ)                τ = 150 s (the crew plugs the hole), except below crush depth
bilge pump = 20 l/s · max(0, 1 − depth/250 m)    the wettest compartment first
```

- **The volume** that can be flooded is 75 % of π·R²·L for the compartment (machinery and decks take the rest, APPROX).
- **The mass:** the water is a point mass in the middle of the compartment, at the height R·(1 − f), where f is the fill fraction. It is added to the mass properties (`computeMassProperties`, `extra`). The buoyancy does not change, since the volume of the hull is the same. Free surface is neglected.
- **Holes:**
  - Hard grounding, over 1 m/s: A = 4 cm² · (v / 1 m/s)². In the bow if the submarine was going ahead, in the stern if it was going astern, under the accommodation if it was sinking more steeply than it was moving ahead. Touches of the bottom less than 5 s apart are one and the same grounding and give one hole, sized by the hardest of them (`damage.groundingEpisode`): a keel that runs up a shelving bottom at 3–5 m/s lifts and strikes again after 1–4 s, and every touch above 1 m/s used to open a hole of its own (with the old damping five touches in 20 s, 155 cm² against 36 cm² for one; with the damping near critical two touches and twice the hole).
  - Collision with a ship: according to the energy of the impact, in the compartment where the impact lands (see Collision with ships).
  - Below the crush depth of 300 m a hole in the engine room grows by 10⁻⁵ m² per second and metre below crush depth.
  - At 360 m the hull collapses: all compartments get large holes, and the game ends.
- **Events** (leak, plugged, pumped dry, collapse) are collected in the subsystem and written to the log by the controller. The safety net blows the main ballast when more than 15 m³ has come in.

## Acoustics (`acoustics.ts`, `config/acoustics.ts`, src/control/sonar.ts)

The sonar equation for broadband sound, in dB re 1 µPa [U83]:

```
SE = SL − TL − NL + AG − DT          (> 0: heard)
TL = 20·log₁₀ r + α·r + 20 dB per layer between source and receiver        α = 1 dB/km
```

- **Source level of the ships** (SL): cargo ship 172, ferry 168 and fishing boat 150 dB at 12 knots, plus 50·log₁₀(v/v₀) [R04] (APPROX).
- **Source level of the submarine:** 112 dB at 4 knots, plus 30·log₁₀(v/4 knots). Above 6 knots + 1 knot per 10 m of depth the propeller cavitates (+18 dB). The diesels give +24 dB (APPROX).
- **The layers:** each layer in the water profile (thermocline, halocline, the bottom of the fresh water) whose middle lies between the depths of the source and the receiver gives 20 dB extra loss (for an echo, twice). It is a rough picture of how the layer refracts the sound.
- **Noise:** the sea 55 dB + 4 dB per metre of wave height, and the submarine's own flow noise 48 dB at 4 knots, plus 40·log₁₀(v/4 knots), added as powers. The submarine's bow sonar has AG = 18 and DT = 6 dB.
- **Sailing boats** have no propeller: 118 dB at 12 knots, target strength 5 dB, mast height 14 m for the radar (APPROX).
- **The shadow of the terrain** (`seabed.ts`, `terrainBlocks`): the sound between two points is shadowed when the ground on a straight line between them reaches more than 2 m above the line. The line is sampled every 60 metres against a coarse grid with 50 m cells (`areaAcousticGround`, since the 4 m grid of the contact model would fill thousands of cells along a sound path), and the search is skipped when the shallowest point in the cells lies deeper than both ends. A shadowed path gets 35 dB extra loss (what gets round by diffraction and bottom bounces, APPROX [U83]), an echo twice. It applies to the passive sonar and to the echoes of the ping. The deep ocean never shadows, so the Atlantic test scenarios are computed exactly as before.
- **Bottom type** (`seabed.ts`, `bottomType`): rock where the slope is over 0.3 (1 − n_up) or above the water, rock or gravel between 0.12 and 0.3, and otherwise by terrain: in the archipelago sand and gravel to 18 m and clay deeper, in the fjord gravel and sand to 90 m, on the shelf sand and gravel to 260 m (sand dunes) and clay deeper, in the deep ocean clay (ooze).
- **The bottom echo:** a ping against something that is less than 50 m above the bottom drowns in the reverberation of the bottom. The echo is reduced by (S_b + 45)·(1 − h/50) dB, where S_b is the scattering strength of the bottom: clay −40, sand −31, gravel −27 and rock −21 dB (Lambert's law at 10–20° grazing angle, APPROX [U83 ch. 8]). Over rock near the bottom that is 24 dB, over clay 5 dB. Higher up it is exactly 0.
- **The scattering layer** (DSL): zooplankton and small fish in a layer that stands at 400 m by day and 50 m by night (night and dusk), ±35 m, where the water is deeper than 300 m. The submarine's own ping gets a diffuse echo from the layer. The light (night, dusk) thus affects the simulation here and in the depth and sound of the herring: `World.night` is set by the session and by the tests' `ScenarioRunner`.
- **Life** (`sim/life.ts`): whales and herring schools are kinematic like the ships and follow a route in a loop. A whale dives to its depth (sperm whale 500 m, humpback whale 60 m, minke whale 40 m, killer whale 30 m) at 1.5 m/s, stays and comes up in time to breathe at the surface (sperm whale 40 min down, 8 min up). A school stands at its day depth or night depth and keeps at least half its size + 5 m above the bottom. Source levels while they are sounding (APPROX): the sperm whale's clicks 175 dB (only when down), the humpback's song 168, the minke whale's pulse trains 158, the killer whales' whistles 160 and the ticking of the herring (FRT) 118 dB, only at night [Møhl 2003, Wilson 2004]. The whales sound for part of each period. Target strength: whale 12 dB, school 22 dB. The sonar classifies them as biological after 20 s, and loses them only after 320 s without sound, so that a whale between its calls does not become a new contact every time.
- **Wrecks** lie in the terrain (`SHELF_TERRAIN.wrecks`): the shape of the hull is laid on the height function, so that the submarine can run aground on it. Target strength 20 dB for a ping.
- **The bearing** to a contact deviates by 4/(1 + SE/4) degrees times a deterministic sine. No random number is used.

## Trawls

- **The trawl** (`systems/snag.ts`, `config/hazards.ts`): a trawler tows its trawl `distance` m astern of itself, `width` wide, between `top` and `bottom` m depth. The mouth of the trawl is pulled after the trawler on a line of that length (`Vessel.mouth`): it follows the trawler's track, cuts the inside of a turn and never moves faster than the trawler. Before, it sat on a rigid arm along the heading and swept round the outside of the turn at 12 m/s. The mouth is in the ship's state (`VesselState.mouth`), so the snapshot carries it to the page and the net is drawn where it catches (`trawlPose`, `VesselView.placeTrawl`): before, it was drawn straight astern, and after a turn the net that was seen was not the one that caught. If a point on the submarine's axis (every 4 metres, plus the hull radius) is inside the trawl's 40 m long opening, the submarine is caught. Then F = 4·10⁵·u² + 1.5·10⁵·u N acts against speed ahead (u > 0 over the ground, relative to the trawler: the net hangs on the trawler and not in the water, so a current does not carry a held submarine off ahead), and the trawler stops. If the submarine has moved more than 150 m from where it lay in the net when it was caught (`SNAG.slip`; carried sideways or astern by the current, or torn through), the trawl lets go as well. Going astern faster than 0.2 m/s for 12 s makes the trawl let go, and the same trawl cannot catch the submarine again for 600 s. The force is included in the telemetry cache (`snag`).

## Active sonar and radar (src/control/sonar.ts, src/control/radar.ts, `config/sensors.ts`)

- **The ping:** the echo from a ship is heard if SE = 215 − 2·TL + TS − NL + 18 − 10 > 0, with TL between the submarine's depth and half the ship's draught and NL the submarine's own noise. The target strength TS is 25 dB for cargo ships and ferries, 10 for fishing boats and 5 for sailing boats (APPROX [U83]). Echoes come from at most 12 km. The range has an error of 0.4 % and the bearing 1° (fixed functions of time). At least 10 s pass between two pings.
- **The radar horizon:** d = 4.12·(√h₁ + √h₂) km for the antenna heights in metres (standard refraction, k = 4/3). The antenna sits on the radar mast (`config/submarine.ts`, `radar`, 7.0 m extension), and its height above the local wave surface is `−Simulation.bodyPointDepth(radarHead())`. The mast height of the ships is 25 m (cargo ship), 28 m (ferry), 6 m (fishing boat) and 14 m (sailing boat). The radar shows at most 24 km. In a sea with Hs > 1.5 m the sea clutter hides fishing boats within 2.5 km. A sweep every 3 s gives range (0.3 %) and bearing (0.5°).
- **Other submarines** (in a shared world): the passive sonar hears them with `subSourceLevel` (speed, depth, diesels) and classifies them as a submarine with 7 propeller blades (APPROX) and the shaft speed. The ping gives an echo with a target strength of 15 dB (10–25 dB from bow-on to beam-on, APPROX [U83]), with the masking of the bottom echo. The radar sees the sail when surfaced and the masts that are up (at least 0.5 m above the water), and the sea clutter hides them close in like small boats. An ascent from depth holds for a submarine close by as for a ship.
- **The radar mast** gives drag in the water like the periscope and the snorkel (`systems/masts.ts`): a cylinder with a diameter of 0.4 m and Cd = 1.0.

## Bulkheads and the world at sea

- **Watertight doors** (`systems/flooding.ts`): one per bulkhead, 0.6 m², 10 s to shut or open, sill 0.4 m. The water surface in a compartment is taken as level, at the height 2R·fill above the bottom of the compartment at its middle. Through an open door Q = Cd·A·(1 − shut)·√(2g·Δh) flows from the compartment where the surface stands higher, over the sill, to its neighbour (Δh to the neighbour's surface or the sill, whichever is higher). It is computed only when some compartment has water in it. The bilge pump takes `drainTarget` first if it is wet, otherwise the wettest.
- **The world at sea** (src/control/patrol.ts, once per second): besides the civilian traffic of the area there is the depot ship, which lies at anchor (90 m, no propeller) where the buoy stands (`patrolShips`). The clock (`conditionsAt`) runs 7,200 s day, 1,200 s dusk, 7,200 s night and 1,200 s dawn from the chosen light; night and dusk set `World.night`. New traffic: a cargo ship of 110–150 m at 9–13 knots every 1,200 s, at most 3, on the shipping lanes of the area (`AreaInfo.patrol.lanes`). The game has no missions and measures no results.

## Grounding

- **The terrain** is a deterministic height function (`terrain.ts`, parameters in `config/terrain.ts`). It describes the transition from open sea (280–375 m) to an archipelago in the style of Bohuslän, with rounded granite slabs, skerries and sounds along north–south fracture valleys. The simulation reads it through a cached grid with 4 m resolution and bilinear interpolation.
- **Contact points:** ~80 points around the hull, plus the top of the sail, the bow and the stern.
- **Contact force:** a point below the ground surface gets a force along the normal of the ground, computed from the gradient of the height field, plus Coulomb friction:

  ```
  F_n = max(0, k·penetration − c·v_n),   k = 2·10⁷ N/m,   c = 10⁷ Ns/m,   μ = 0,4
  ```

  The friction is smoothed with tanh at low sliding speed. The damping is close to critical for one point against the submarine's mass (2·√(k·m) ≈ 1.1·10⁷), as in the collision with ships: with the earlier value 2·10⁶ a submarine that ran head-on into a steep rock face (steeper than 2:1) bounced back at 55 % of its speed, now at ~15 %. The penetration at rest depends only on k.
- **The echo sounder** shows the bottom depth minus the depth of the keel.

## Collision with ships (`src/sim/vesselHull.ts`, `systems/shipContact.ts`, `config/collision.ts`)

Previously a ship drove straight through the submarine and made a fixed hole of 15 cm² in the control room. Now it is a contact between the hulls, from the Swift port (milestone 10).

- **The hull of the ship** is a prism: a box L × B from the freeboard (0.8·T, at least 1.5 m) down to the draught, with a wedge-shaped bow (the forward 15 % of the length) where the breadth goes from B to 0. The shape is convex, so the penetration of a point is the smallest distance to one of the planes, and the normal is that plane's.
- **The contact force** is that of grounding: the submarine's contact points, spring and damper along the normal of the ship's hull and smoothed Coulomb friction against the relative sliding velocity, where the velocity of the ship at the point is included. The damping is close to critical (10⁷ N s/m per point, plastic impact), as that of grounding. Stiffness and damping are scaled per ship with m_v/(m_s + m_v): against a large ship as against the bottom, against a sailing boat softer, so that the explicit step of the ship is stable with 1/100 s. The positions and velocities of the ships are frozen during a time step, like the mass properties (`World.obstacles`).
- **Both ways:** the submarine also feels, with the sign reversed, the ship's own points inside its hull and sail (`vesselContactPoints`: the stem, the bows, the quarters and the transom, at most 1.5 m apart from the waterline to the keel; `subPenetration` as between two submarines). The submarine's rings of points are 4.75 m apart, and a 3.6 m wide sailing boat used to pass straight through the hull between them in one crossing out of four. A stem that strikes squarely therefore pushes along the submarine's own normal, not along the oblique normal of the bow wedge. A sinking ship slows towards rest from either side and is not held in place against the impact.
- **The reaction force:** the force on each ship is summed with the RK4 weights (1, 2, 2, 1)/6 over the four force evaluations of the step, i.e. the impulse that changed the submarine's momentum, and is applied with the opposite sign to the ship (`Vessel.push`). The ship has mass and added mass in surge, sway and yaw: ∇ = L·B·T·C_B (C_B per ship type [Barrass 2004]), −X_u̇ = 2.7·ρ·∇^(5/3)/L² [Söding 1982], Y_v̇, N_ṙ, Y_v and N_r from Clarke's formulas [Clarke 1983], I_z = m·(0.25·L)². The sway speed and the yaw rate die out with the damping, and the ship then follows its route again. The momentum (the submarine plus the ship) is conserved during the impact to within 5 %.
- **The damage:** a new impact (no contact in the last 2 s) has as its energy the work the normal forces take out of the closing motion, E = ∫ Σ f_n·max(0, −v_n) dt over all points in contact (`ShipContactResult.work`, summed with RK4's weights). It is counted from the first touch until it has stood still for 0.2 s, at most 1 s (`COLLISION.blowQuiet`, `blowTime`): the hulls close in 0.1–0.5 s, and the event, the hole and the log line come when the energy has been counted. The ship's crew stops already at the first touch. The work is the kinetic energy the impact actually costs, however many points share it, and never more than ½·m_red·v² for the closing motion, with the added masses in m_red (`tests/collisionEnergy.test.ts`), apart from what a force that keeps driving the hulls together adds while they close (a blown submarine rising under a keel at 2.5 m/s: about a tenth more). Before, the energy was ½·m_red·v_n² with the speed of the fastest point in the first time step of the contact and the masses without added mass. That counted nothing twice, but it was wrong both ways: a touch with no speed along the normal (the keel brushing the top of the sail) gave 0 J even when the impact came a tenth of a second later, an impact far from the centre of gravity counted as one amidships, and a submarine struck on its side counted without its added mass in sway (as large as the displacement). Below 60 kJ the hull holds ("Skrovet höll. Ingen läcka.", "The hull held. No leak."), after that the hole is 15 cm² per MJ, at most 500 cm², one hole per impact, in the compartment where the impact lands (the work's centre along the submarine: the bow in the fore compartment, the sail in the control room, the stern in the motor room). A ship lighter than 500 t sinks when the energy per kilogram of its mass is over 5 J/kg: the fishing boat sinks when the submarine rams it at ~3 m/s, the sailing boat at ~2.5 m/s.
- **Measured** (a freighter of 120 m and 12,700 t at 10 knots against a submarine lying still; in brackets the energy when only the submarine's points were tested against the ship's prism, and then with the ship's own points but the old formula): square amidships on the surface 26 MJ and 390 cm² (3.1 and 15.5 MJ; ½·m_red·v² is 30 MJ with the submarine's added mass, 15.7 MJ without), square on the bow 8.4 MJ (the submarine yaws away; 3.1 and 14.5 MJ), from astern along the submarine 1.7 MJ (3.1 and 3.1 MJ), the keel across the sail at 14 m 1.0 MJ (the submarine rolls away; 3.6 MJ and 0 J), the stem against the sail along the submarine at 14 m 15 MJ (3.6 and 18 MJ). The submarine's bow at 3 m/s into the freighter's side: 6.2 MJ and 92 cm² (5.7 MJ). The oblique normal of the bow wedge used to take four fifths of a square impact's energy, so that the same hole of ~50 cm² came out of almost any run-down.
- **The crew of the ship** backs at 0.3 m/s² until the ship lies still, lies still for 2 minutes and then carries on (`Vessel.collided`), but not while a submarine its hull would strike lies in the way (`Vessel.blocked`, `World.inTheWay`): the top of the sail no more than 1 m under the keel, and the hull, as it lies, inside the lane the ship's beam sweeps from the stern to 150 m ahead of the stem, 3 m wider on each side from the shoulders of the bow and ahead (`COLLISION.clearBelow`, `clearAhead`, `clearAbeam`). A submarine under the keel, beside the lane or alongside the ship does not hold it; the first version of the lane was the submarine's half length + 15 m wider than the ship however the submarine lay, and reached 15 m below the keel, so that a submarine at periscope depth beside a fishing boat held it for good. Before that, the ship ran into the same submarine again every two minutes. If it gets under way while the hulls still touch, it stops again. With the submarine still in the way 5 minutes after the wait (`blockedWait`) the ship backs away 100 m at 1.5 m/s and goes round it: at no more than 3 m/s for a point abeam of the submarine, 40 m clear of it on the side away from its middle, and then on along its route (`Vessel.detour`, `World.wayRound`). While it backs it watches the lane 100 m further ahead, so that a submarine lying 50–150 m ahead of the stem is still the one to go round; otherwise the ship lost it out of the lane while backing, took up its route and struck it again at full speed. The ships do not know the terrain, so the way round is not tested against it.
- **The control room** shakes according to the energy, √(E / 5 MJ), from 0.08 for a light touch to 1 (`collisionShake`).
- A ship that runs over the submarine at periscope depth pushes it down and drags it along, and a light submarine under a ship that lies still is pressed in a few centimetres and rests against it without bouncing.

## Collision between submarines (`systems/subContact.ts`, `src/sim/world.ts`)

In a shared world (`SharedWorld`, see `docs/multiplayer.md`) the submarines can collide with each other.

- **The hull of the other submarine** is the body of revolution from `hullRadius` (the outer hull) and the sail as a box. The normal tilts with the slope of the radius r′(x), so that an impact against the bow or the stern pushes along the submarine too; the penetration is (r − d)/√(1 + r′²). The foot of the sail lies inside the hull and has no surface.
- **The contact force** is that of the ship contact (spring, near-critical damper and friction), with the velocity of the other submarine at the point. Both submarines have the same mass, so stiffness and damping are scaled by ½.
- **No impulse is handed over:** the other submarine is a whole simulation, not a kinematic ship. Each submarine sees the others frozen as they were before the time step (`World.frozenSub`) and feels its own contact force. The forces are equal and opposite apart from the shapes (points against a body of revolution), i.e. Newton's third law closely enough for an impact, and RK4 and the determinism hold.
- **The damage** is computed for each submarine separately, as against a ship: the work the normal forces take out of the closing motion (`SubContactResult.work`), the hole from `collisionHole` in the compartment where the impact lands, and a new impact after 2 s without contact. Both submarines count the same pairs of points and so the whole impact's work, and each hull takes half of it: before, both got a hole from the whole energy, together more than the kinetic energy in the impact. A submarine that rams another on its side at 6 knots loses 4.0 MJ of the 4.3 MJ in the closing motion: 1.9–2.1 MJ and ~30 cm² in each (3.4–3.7 MJ each before), and it pushes the other ~10 m.
- **With one submarine** no contact is set up at all (`subContact.obstacles` is empty and `version` stands still), so the computation is exactly as before.

## Autopilot (src/control)

- **Depth:** cascade. A depth PID gives a set-point for the pitch angle (at most ±12°), and a pitch PID controls the stern planes. The depth loop has kp = 0.02 rad/m, ki = 0.0001 rad/(m·s) and kd = 0.3 rad/(m/s): 40 → 13 m at 4 knots takes ~4.5 min with less than 1 m overshoot. The integral works within 1.5 m of the target, and outside that only when the depth is standing still (below 0.005 m/s), otherwise a submarine resting 2 m from the target stays there. With a zone of 8 m it collected a bow-up set-point during the approach, and an ascent from 40 m to periscope depth at 4 knots overshot by ~6 m and broke the surface. With the earlier values (kp 0.012, ki 0.0004, kd 0.45, still below 0.02 m/s) the last 5 m took 2–3 minutes, and the integral, faster than the loop, made the submarine oscillate ±2–3 m around periscope depth after an ascent, so that the snorkel was dunked. The integral stands still while the stern planes are at (almost) full deflection, so that it does not wind up. Downwards the crew limits the pitch angle to asin(1.0 m/s ÷ u), between 5° and 12° (`Conn.diveLimit`): 12 knots gives 9.3° and ~0.9 m/s, and 13 → 100 m takes ~146 s instead of ~128 s. Full fram (Full ahead) is the exception (12°, ~1.9 m/s). Closer to the bottom than 30 m or 30 s of sinking, and deeper than 250 m (the hull collapses at 360 m), 5° applies, also at Full fram. Measured before the limit, overshoot 0.6–2.6 m (8–19 knots), so it is there for the sink rate towards the bottom and the depth, not for the overshoot. Going ahead below 1.3 m/s (~2.5 knots) the pitch set-point has the opposite sign, and between 1.3 and 1.5 m/s it passes through zero (`AUTOPILOT_TUNING.slowPlanes`, APPROX): below the reversal speed of the stern planes their lift moves the whole submarine more than the pitch they give it (the pitch they can hold goes with u², the sink rate it gives with u³). With the usual sign the loop fed its own error: from a neutral, level submarine at 2 knots the planes went to 24° dive while the submarine rose 2.3 m, and the crew ended at 4 knots for good. Now 1.5–2.5 knots holds the depth within 0.2 m, and a depth change at 2 knots borrows 4 knots once and then goes back.
- **The pitch loop at high speed:** the gain from pitch error to stern planes grows with the speed above 4 m/s, on top of the scaling with 1/U², at most twofold (`maxPitchBoost`). Without it the submarine lay a few degrees off the pitch set-point, and 50 → 80 m took 165 s at 12 knots and 384 s at 19; now 82 and 83 s with less than 0.4 m overshoot.
- **Heading:** PID with the shortest way round 360°. Submerged the rudder is at most 25° up to 5 m/s and above it 25°·(5/u)² (`Conn.rudderLimit`, `CONN.fullRudderSpeed`), the same side force at every speed: in a hard turn the sail heels the submarine, and heeled the rudder and the yaw take it down. 175° at 19 knots lowered it 23 m, at 250 m into the safety net's emergency blow; now 1.9 m, and the turn takes 120 s.
- **Speed:** PI on the shaft speed, with feedforward from the equilibrium shaft speed (also astern). The correction is allowed to reach full shaft speed, so that the propeller brakes at stop and when changing between ahead and astern. The shaft speed is limited to the limits of the shaft inside the controller, so the integral stops growing there. A target that cannot be reached, such as Full fram (19 knots, just above the top speed), then leaves nothing behind to disturb the next, lower target.
- **Astern:** with the water from aft a rudder deflection turns the submarine the other way, and a submarine with the bow down rises. The depth and heading controllers therefore reverse the sign of their deflections and of the pitch set-point, which is limited to ±5°. The direction is switched with hysteresis when the speed through the water has passed ±0.2 m/s, and the controllers are reset at the switch, since the integrals hold deflections for the old direction. The gain of the heading controller is doubled astern (`headingAsternGain`), since the Munk moment then makes the submarine unstable in yaw. Submerged, the crew goes at most 3 knots astern (`CONN.asternSubmerged`, the reason "back neddykt", "astern submerged"): faster than that the stern planes cannot hold the depth. Surfaced the sail is dry, and then nothing holds the course astern: the rudder that turns the bow back pushes the stern the way it already slides, so with only the heading to steer by the slide grew until the rudder lay hard over and the submarine went round in a circle. Within 4° of the course the helmsman therefore steers by how the hull slides sideways 10.7 m forward of midships (`Autopilot.asternRudder`, v + 10.7·r, smoothed over 4 s; the point and the gain come from a linear model of v and r). In a calm that holds the course within 5° full astern. A turn of more than 5° the crew makes at 3 knots at most ("gir akterut", "turning astern", `Conn.asternTurn`), ~0.2°/s, and ends within ~10° of the course. In a beam sea from moderate up the rudder is not enough: the bow falls off until the stern points at the sea, and the crew says so.
- **The stern planes need speed:** when the depth autopilot has had the stern planes at (almost) full deflection (at least 85 % of 25°; the depth integral stops at 90 %, so a submarine that has stuck rests there) for 30 s, more than 1 m from the target and with a depth change below 0.05 m/s (and not while the main ballast is flooding during a dive from the surface, when it is the air that holds the submarine up), the crew increases the speed to at least 4 knots (if it is handling the speed) until the depth has been within 0.5 m for 30 s or the player orders a new speed (a new speed order applies instead, so that Stopp after Full fram becomes full astern). If the planes still cannot cope after that, on the same depth target and speed, the crew keeps 4 knots until the player changes depth or speed. An example is periscope depth at 3 knots with the periscope up, where the drag of the mast lifts the bow. The player's speed target is not changed. The depth and pitch integrals are reset when the speed changes, and the trim assistant does not trim during the speed increase or the first 120 s after it, since the plane angle then depends on the speed and not on the trim. If the crew is not handling the speed a message is written to the log, at most every other minute. The braking of Stopp (full astern above 0.5 m/s) does not apply during the speed increase.
- **Ascent from depth** (src/control/ascent.ts): towards a target shallower than 35 m from deeper than 40 m the crew runs at least 8 knots with at most 10° pitch (~0.6 m/s rise), levels off at 35 m at 4 knots, turns 60° and listens for 60 s (stays at a contact with SE > 25 dB) and goes up the last part at 6 knots. The main ballast is blown only for surfacing, at 15 m. From 200 m to periscope depth it takes ~11 min. A new speed ahead during the ascent keeps the phases: it is a floor during the rise to 35 m and applies when the submarine is up. Stopp, astern and Full fram cancel, and the log says "Stigningen avbruten." ("Ascent cancelled.") With Stopp at 150 m the crew then hovers up to 13 m in ~18 min. With astern ordered, or without power to the motor (an empty battery), no ascent starts; if the power runs out on the way it is cancelled, and the crew hovers up.
- **Blowing:** a blow deeper than 20 m is carried through to the surface (depth orders are refused). A shallow blow is stopped and vented on a depth order.
- **The compensating pump:** 6 l/s at the surface; out times max(0.25, 1 − d/400), in times min(1.5, 1 + d/400) (APPROX, the flow of the centrifugal pump falls with the delivery head). Hovering lowers its desired sink rate in the same proportion, so that the pump has time to stop the submarine.
- **Hovering without way** (`src/control/hover.ts`): with a speed target of at most 1 knot the crew does not increase the speed. It changes the depth with the compensating tank instead. Without way the vertical speed is determined by the hull's drag across the flow. Measured in the model, 500 kg overweight gives roughly 0.13 m/s and 700 kg 0.17 m/s, i.e. heaviness ≈ 3.3·10^4 kg·s²/m² · w·|w| around the speeds of hovering. That agrees with the cross-flow drag of a 60 m long hull of 6.2 m diameter (C_D 0.8). The control has two loops. The depth error divided by 120 s gives the desired vertical speed downwards (at most 0.12 m/s, ~7 m a minute; slower deeper, since the pump takes the heaviness out against the sea pressure), and divided by 150 s upwards (at most 0.2 m/s and 1,000 kg light: on the way up the submarine brakes by pumping in, which the sea pressure helps, so 200 → 100 m takes ~13 minutes against ~17 before; the same ceiling downwards overshot 13 → 60 m by 15 m), and the desired speed gives the desired heaviness (the drag plus 6,000 kg per m/s of speed error, plus the integral of the speed error, 110 kg per m/s and second, the last 3 m and only when the submarine hangs still: the mean of the vertical speed over 20 s below 0.02 m/s). The difference from the measured buoyancy is pumped in or out, at most 500 kg heavy or light (with 100 s and 700 kg, 13 → 30 m overshot by 7 m: the pump did not have time to take the heaviness back). While the way is being taken off, the stern planes hold the depth where the braking began. Below the planes' reversal speed the lift of the stern planes moves the whole submarine, and full planes towards the target took it 7 m the wrong way first. The pump takes 6 l/s, so the submarine is made neutral while it is still moving, and the outer loop asks for less speed over the last metres. The layers of the water (denser below the pycnocline, where a heavy submarine becomes neutral after ~10 m) and the compression of the hull (heavier at depth) need no model of their own, since both loops work on the measured buoyancy and speed. The integral takes care of vertical forces that the buoyancy does not show, such as the suction effect of the waves. Without the integral the submarine hung 1.5–2.5 m above the target, as heavy as the speed error asked for. Farther than 3 m from the target the integral decays (time constant 60 s, `HOVER.biasDecay`): what a leak had taught it otherwise held the submarine 3.5 m above the target for good. **The seaway:** if the suction effect at the depth target is greater than 200 kg (`HOVER.maxSuction`; a moderate or rough sea at periscope depth) the crew cannot stop. It holds 4 knots (`CONN.seawaySpeed`, `Conn.seawayHeld`), and the log says so and from which depth it is possible. The limit was 1 t: with Stopp in a moderate sea the submarine then rose to 3.5 m or sank to 19 m in several of the trials. On the way up the submarine hovers at most 500 kg light when the target is shallower than 20 m (`HOVER.maxLightShallow`, `HOVER.nearSurface`): Stopp at 78 m on the way to 13 m used to end up at 5–7 m, now 12 m at the shallowest. The stern planes are held at zero while the submarine hovers. The pitch angle stays below 0.3°, so the trim does not need changing.
- **Diving from the surface to a standstill:** the submarine is trimmed heavy for diving (the compensating tank 0.6 m³ above the design condition), which the stern planes take care of with way on. Without way it sank with ~600 kg overweight, and hovering took over only at 8 m with the submarine already on its way down at 0.12 m/s. The pump needs ~100 s for 600 l, so in the Baltic the submarine went to 25 m before it turned, and it was at periscope depth only after ~11 min. Now two things happen:
  - If the crew is handling the speed and the speed target is below 6 knots, the engine runs at 6 knots during the dive (`Conn.onDive`, `CONN.diveSpeed`; the same speed increase as when the stern planes cannot cope, but there 4 knots is enough). When the depth has been within 0.5 m for 30 s the engine goes back to the ordered speed. With 4 knots the last metres to periscope depth took ~2 min in a calm and ~4 min in a rough sea; with 6 knots the submarine is within 0.5 m after ~2.3 min in a calm and ~3 min in a rough sea.
  - If the submarine is to stand still at depth (speed target at most 1 knot, or the propeller stopped by the player) the crew computes, while the main ballast is flooding, how heavy the submarine will be at the target depth: submerged, with full main ballast and with the compression of the hull and the density of the water there (`Simulation.heavinessAt`, a pure function). That is pumped out, except 250 kg (`ASSIST.diveHeavy`), which makes the submarine sink at ~0.09 m/s down to 8 m where hovering takes over (`TrimAssist.watchDive`, once per dive). From 2 m significant wave height the crew does not pump out the 250 kg on the way down but keeps them until hovering takes over (`TrimAssist.divingToStop`): trimmed neutral, the submarine rose in a rough sea from 12.9 to 10.6 m when the way came off, faster than the pump could make it heavy. In a calm it sank with the overweight 2 m past the target, so there it is trimmed neutral as before.
  
  In the Baltic the submarine is now at its deepest 13.7 m and within 1 m of periscope depth after 3.5–4 min. If the player stands still with the crew on the trim, the planesman does not report that the stern planes cannot cope, since the submarine is then sinking slowly on purpose.
- **Periscope depth in a seaway** (`TrimAssist.compensateSea`, `Conn.watchSeaLift`): the suction effect of the waves does not show in the buoyancy, and how large it is depends on the course relative to the waves. In a rough sea at 4 knots the submarine therefore lay at 3.8 m on average instead of 13 on the worst courses. From 100 kg of computed suction the crew takes in water according to what is noticed: the smoothed depth error (30 s) and the mean angle of the stern planes, integrated slowly, at most 1.2 times the computed suction. Adding the whole computed effect made the submarine too heavy on the courses where it held its depth anyway. If the submarine lies more than 2 m too shallow the engine runs 8 knots (`CONN.seaLift`, `seaLiftSpeed`) until the depth has been right for 60 s, and the log says "The seaway lifts the boat …"; a player who handles the speed gets advice. Measured in a rough sea at 4 knots: 11.7–13.1 m on average on nine courses, without breaking the surface. Tests: `tests/long/seaway*.long.test.ts` (eight courses in a rough sea, four in a moderate one).
- **Surfaced:** with empty main ballast, a depth target shallower than 5 m and the centreline shallower than 6 m, the submarine floats. The depth autopilot then holds the stern planes at zero instead of trying to push down ~200 t of reserve buoyancy.
- **Officer of the watch** (`src/control/conn.ts`): alone in giving the stern planes, the rudder and the shaft speed their commands, and chooses between the modes above. Besides those:
  - **Slowing down without going astern:** to a lower speed target ahead the submarine coasts down in speed with the propeller at the lowest stopped (the lower limit of the speed controller 0) while it is going more than 0.5 m/s too fast. From 12 to 4 knots at 60 m it takes around a minute to get below 9 knots. Stopp still backs at full power, and with shoal water ahead (the safety net's warning) the propeller may go astern at a lower speed target too.
  - **Near periscope depth:** with periscope depth (5–16 m) as the depth target, over the last 25 m up and with the periscope up, the crew runs at most 6 knots (not at Full fram). Shallower than 20 m, submerged, the rudder gets at most 15° (the controller's own limit, so the integral stops there).
  - **Trim before the depth change:** on a depth order from below 8 m, with way on, full main ballast and the crew on the trim, it is computed how much heavier the submarine will be at the new depth (`Simulation.heavinessChange`: the difference in hydrostatic buoyancy with the compression of the hull and the density of the water, minus the water of the main ballast with the density there). 80 % of that is pumped at once (at most 2,000 l, not below 150 kg). From 40 to 90 m in the Baltic the submarine becomes several tonnes lighter below the halocline: the crew takes in the water while it dives instead of hanging above the layer. The rest is compensated as before when the depth is still.
- **Common:** all controllers have conditional integration (anti-windup) and an integration zone. The gain for rudder and stern planes is scaled with 1/U², since the lift of the fins grows with U².

## Trim assistant and safety net (the crew, src/control)

Both work only while the crew is handling the trim and the safety net respectively (see `crew.ts` and the README, "Besättningen och du", The crew and you).

The assistant changes nothing in the physics. It gives the same orders as the player can give, and the capacity of the pumps limits it.

- **Compensation:** when the submarine is fully submerged below 8 m, the main ballast is full and the depth has been still for 15 s (vertical speed below 0.15 m/s), the excess buoyancy is filtered with a time constant of 10 s. If it deviates by more than 50 kg, the difference is pumped in portions of at most 200 l, and 500 l when the error is over 1,000 kg (below the halocline several tonnes otherwise took many minutes). The assistant waits 10 s after each pumping. The requirement for a still depth exists because the remaining air in the main ballast and the hull are compressed while the submarine changes depth. A submarine that hangs still above its depth target, because it is too light for the stern planes, counts as still. That is exactly when it needs water.
- **Low speed:** below 1.9 m/s (~3.7 knots) and more than 1 m from the depth target the compensation aims at 150 kg heavy or light per metre of depth error, at most 450 kg, instead of neutral (`slowDepthBias`). Near the planes' reversal speed the stern planes do not move the submarine: at 3 knots at periscope depth the planes stood 20° down with −4° pitch while the submarine stayed 3 m too shallow.
- **Trim:** the mean deflection of the stern planes over 20 s, while the depth autopilot is holding the depth (within 1 m and with a vertical speed below 0.05 m/s; while the depth oscillates the planes follow the oscillation and not the trim), gives the pitch moment that the planes stand for: ½ρU²·A·C_Lα·δ·|x_fin|. Half the amount of water that gives the same moment is moved between the trim tanks, at most 200 l at a time.
- **Surfacing and emergency blow:** deeper than 20 m the crew blows the main ballast forward first (and the player's Blås (Blow) on both groups likewise; the planesman then takes the surface as the target) and aft 0.075 s per metre of depth later (3–15 s). With 15 s from 50 m in the Baltic the forward tanks were empty while the aft tanks were still 84 % full, since the air expands fast near the surface, and the bow rose 31–36°; now 11°. Shutting off the forward blow when the bow stood high did not help, because the air already in the tank expands anyway. If both were blown at the same time the aft one emptied faster once the bow dipped (it then lay shallower), the lift of the hull ahead of the centre of gravity reinforced it, and the submarine tipped bow down 40–60° and rose stern first. Forward first gives the bow-up ascent (+10…+25°) that a real emergency blow has, and surfaced after ~1 min from 100 m at 4–19 knots. An order of one's own on the main ballast, or Dyk (Dive), cancels the staged blow. The player who handles the ballast personally blows as they wish.
- **Safety net:** emergency blow when the submarine has taken in more than 15 m³ of water (flooding), and below 255 m, or if the submarine sinks faster than 2 m/s below 250 m. The depth set-point is limited to the bottom depth minus the hull radius minus 10 m, under the submarine and up to 150 m in the direction of travel (astern when the submarine is going astern). If the limit reaches the surface while the submarine is submerged, the log says so. If the submarine then lies stopped under the surface with the surface as its depth target and the main ballast flooded (stopped for land, where the crew does not run the engine up for the planes), the crew blows the main ballast after 20 s, from no deeper than 15 m (`Controller.watchStoppedBelow`); from deeper it first hovers up to there. Earlier a submarine stopped for land after a dive sank from 8 to 18 m with the depth target at 0 m. If the submarine sinks past its depth target (10 m, faster than 0.1 m/s for 10 s) and land ahead rules out the 6 knots that would otherwise carry it, the crew blows the main ballast (`Conn.watchSinking`), when the submarine is more than 1.5 t heavy and makes less than 4 knots (a sound submarine still on its way down when the depth target is lifted for the land is not blown): with a leak it used to reach the bottom at 240 m before the emergency blow at 255 m came. During such a blow the crew goes on backing for the land, although the engine otherwise stands still in the fast rise.
- **Drifting:** if the submarine is almost stationary (below 0.3 m/s through the water) and drifting towards shoal water, the crew goes ahead or astern at 2 knots for 60 s, but only in a direction that is clear: from the leading end, along the centreline and 8 m to the sides, with 40 m margin (`clearDistance`). Every second it stops when less than 30 m is clear. If it is shoal both ahead and astern there is a warning, and it tries again every 10 s. In Kanjonen (the Canyon) the crew used to back into the wall it was drifting away from. The depth that clears the ground it drifts onto becomes the depth limit (`driftLimit`, in steps of 10 m, kept for 120 s), so that the submarine rises clear while it works its way off, and no speed increase starts meanwhile. Stop from astern brakes with the engine ahead until the speed is below 0.5 m/s: earlier the submarine glided on 60–100 m astern.
- **Land dead ahead at low speed** (`TrimAssist.watchLandClose`, `landHolds`): at no more than 5 knots on the surface, astern, and from rest at any depth, the crew looks for land along the submarine's track within the stopping distance for the way it has, at least 3 knots (50 s · (u − 1 m/s) + 60 m: 87 m from rest, 113 m at 4 knots; measured stop from 4 knots 55 m, plus the bow and a margin). With land farther off than that but within 113 m the crew goes that way at no more than 2 knots (`landSlows`) and stops at 87 m: with 113 m from rest a submarine lying across a sound 200 m wide could go neither ahead nor astern. With land within 87 m both ways only the way with less room is held, if the other has more than 60 m, and neither way for 120 s after a grounding (otherwise a submarine set onto a rock by the current lay there for good). The track is the way the submarine goes, bent by its present rate of turn (radius at least 100 m); when the crew itself turns to an ordered course the turn eases into that course (exponentially, starting from the present rate) and the track is straight from there. It is sampled every 10 m on the centreline and 7 and 14 m to each side, against ground the keel does not clear by 3 m (and that is shallower than under the submarine). With land there the crew orders Stop, and from rest `Conn.runSpeed` holds the speed at zero that way (`crewSpeed()` says "land förut" or "land akterut") and a speed order that way is refused with a log line. Earlier the crew only warned ("grunt förut") and ran aground at 4 knots where from 8 knots it stopped. Submerged at more than 1 m/s the ordinary watch below applies. The drift watch now looks from the middle, the bow and the stern every 10 m along the drift (earlier one line from the middle every 25 m, which missed a rock 20 m away).
- **Land ahead:** the turn towards deeper water is not made in the direction where the stern swings in towards shoal water within 15 m of the hull, and if the submarine is stationary before the turn is complete the rudder is put amidships: without way the rudder only moves the stern sideways. While the submarine stops for land only shoal water within the stopping distance counts, and a depth limit for shoals further on is given back at once (`wallStopping`): earlier the target stayed at the surface for 20 s and the sail came out of the water.

## Manoeuvring trials

Trials as a shipyard runs them, in deep calm water without current (`tests/manoeuvres.ts`, `tests/long/manoeuvres.long.test.ts` and `crewManoeuvres.long.test.ts`). The tests have wide limits for what a submarine of this size can do, and also check that the values are the ones measured below (within 5 %), so that every change in the physics or the crew is seen. The measured values are no requirement: when they are moved on purpose they are written in here, in `fysikmodell.md` and in the tests.

**Turning circle**, 25° of starboard rudder at a constant shaft speed (4, 10 and 18 knots at 100 m, 6, 8 and 11 knots surfaced). Lengths in hull lengths (60 m), the speed loss in the steady circle, the largest heel into the turn and the loss of depth during the first 180° with the crew at the stern planes. In brackets the value before the sail was dry on the surface and the yaw damping of a boat lying still faded with the speed.

| Trial | Advance at 90° | Tactical diameter | Steady diameter | Speed loss | 180° | Heel | Depth loss |
|---|---|---|---|---|---|---|---|
| 4 knots | 2.8 | 3.8 | 3.8 (6.4) | 17 % | 211 s (334) | 0.6° | 0.1 m |
| 10 knots | 2.9 | 3.6 | 3.6 (4.6) | 21 % | 84 s (103) | 4.7° | 1.9 m |
| 18 knots | 3.1 | 3.5 | 3.5 (4.2) | 24 % | 48 s (53) | 15.6° | 20.5 m |
| Surfaced 6 knots | 2.8 | 3.9 | 3.9 | 15 % | 142 s | 0.3° | |
| Surfaced 8 knots | 2.9 | 3.9 | 3.8 | 11 % | 105 s | 0.4° | |
| Surfaced 11 knots | 3.0 | 3.8 | 3.8 | 5 % | 74 s | 0.3° | |

**Stopp** (Stop: the crew's full astern until the speed is below 0.1 m/s), at 100 m:

| From | Distance | Time |
|---|---|---|
| 4 knots | 55 m | 40 s |
| 8 knots | 147 m | 58 s |
| 12 knots | 256 m | 72 s |
| 19 knots | 461 m | 90 s |

**The crew turns 175°** at 100 m, and **changes the depth from 50 to 80 m** (the time until the depth stays within 0.5 m). In brackets the value before the rudder was limited and the pitch loop sharpened at high speed:

| Speed | Depth loss of the turn | Time of the turn | Time of the depth change | Overshoot |
|---|---|---|---|---|
| 8 knots | 1.0 m | 112 s | 111 s | 0.3 m |
| 12 knots | 2.0 m (4.8) | 105 s (110) | 82 s (165) | 0.4 m (1.3) |
| 16 knots | 1.8 m (15.0) | 115 s (106) | 92 s (261) | 0.3 m (1.9) |
| 19 knots | 1.9 m (22.8) | 120 s (106) | 83 s (384) | 0.4 m (1.0) |

## Simplifications and known limitations

- **Hydrodynamic coefficients:** the hull coefficients, the roll damping, the lift slope of the fins and the data of the motor are estimates (APPROX). They have not been checked against published tables.
- **The tanks:** the momentum flux from water flowing in and out is neglected. The water in the tanks is point masses; the free surface gives only the moment from the shift (see Hydrostatics).
- **The compressed air** is treated as isothermal. A real blow is closer to adiabatic and cools the air.
- **Surfaced and the waves:**
  - The waves act hydrostatically (strip by strip), through the orbital velocity and through Morison's inertia force. Diffraction is not modelled, the wave-making resistance is a fitted curve, and the inertia force treats the hull as slender (strips without mutual interaction).
  - The radiation damping is a simple linear model.
  - The hydrodynamic coefficients are not reduced when the submarine is surfaced.
- **The current** is constant in time and has the same direction everywhere. It does not follow the sounds and the shape of the fjord.
- **Added mass** is constant and diagonal and does not depend on depth or on proximity to the surface or the bottom.
- **The battery** has no internal resistance, temperature or voltage curve, and the charging follows only a simple acceptance curve. The fuel of the diesels does not run out.
- **The acoustics** are broadband and without frequencies, directivity, bottom bounce or surface ducts. The layers give a fixed loss instead of ray paths.
- **Planes:** stern planes only. The submarine has no bow or sail planes.
- **Collision between submarines:** no impulse is handed over between the submarines (each feels its own force against the other one frozen), and the sail is a box without rounding.
- **Collision with ships:** the ships have no heave, roll or pitch, and the hull is a prism without a rounded bottom. The submarine does not damage the ship except that a small ship can sink.
- **Grounding:** the contact model is a penalty method. It is intended to make the submarine stop and come to rest realistically, not to compute damage.
