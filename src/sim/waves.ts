/**
 * Deterministic irregular sea: a sum of regular deep-water waves
 * (ω² = g·k) with amplitudes from a Pierson–Moskowitz spectrum, spread in
 * frequency and direction. Fixed phases, so the same sea state gives the
 * same sea every time. Elevation is positive up; the physics, the views
 * and the rendered surface all use these functions.
 */
import { ENVIRONMENT as E } from './config/environment';
import type { SeaState } from './config/seaStates';
import type { Vec3 } from './math/vec3';

export interface WaveComponent {
  /** Amplitude [m], wave number [1/m], angular frequency [rad/s]. */
  a: number;
  k: number;
  omega: number;
  /** Unit direction of travel (north, east). */
  dn: number;
  de: number;
  phase: number;
}

/** Frequencies relative to the peak and direction offsets [rad] of the components. */
const SPREAD: readonly [number, number][] = [
  [0.75, -0.35],
  [0.9, 0.2],
  [1.0, 0],
  [1.1, -0.15],
  [1.25, 0.4],
  [1.45, -0.5],
  [1.7, 0.3],
];

/** Pierson–Moskowitz spectral shape S(ω) ∝ ω⁻⁵ exp(−1.25 (ωp/ω)⁴). */
const pm = (w: number, wp: number) => Math.pow(w, -5) * Math.exp(-1.25 * Math.pow(wp / w, 4));

export function waveComponents(sea: SeaState): WaveComponent[] {
  if (sea.hs <= 0) return [];
  const wp = (2 * Math.PI) / sea.tp;
  const weights = SPREAD.map(([f]) => pm(f * wp, wp));
  const sum = weights.reduce((s, w) => s + w, 0);
  // Hs = 4·σ and σ² = Σ a²/2  →  Σ a² = Hs²/8.
  const total = (sea.hs * sea.hs) / 8;
  return SPREAD.map(([f, dTheta], i) => {
    const omega = f * wp;
    const theta = sea.toward + dTheta;
    return {
      a: Math.sqrt((total * weights[i]!) / sum),
      k: (omega * omega) / E.g,
      omega,
      dn: Math.cos(theta),
      de: Math.sin(theta),
      phase: (i * 2.399963) % (2 * Math.PI), // golden-angle phases: fixed and well spread
    };
  });
}

/** Surface elevation [m, up] at (north, east) and time t. */
export function waveElevation(comps: readonly WaveComponent[], n: number, e: number, t: number): number {
  let h = 0;
  for (const c of comps) h += c.a * Math.cos(c.k * (c.dn * n + c.de * e) - c.omega * t + c.phase);
  return h;
}

/** Orbital velocity of the water [m/s, NED] at (north, east, depth) and time t (linear theory, deep water). */
export function waveVelocity(comps: readonly WaveComponent[], n: number, e: number, depth: number, t: number): Vec3 {
  let vn = 0;
  let ve = 0;
  let vd = 0;
  const d = Math.max(0, depth);
  for (const c of comps) {
    const arg = c.k * (c.dn * n + c.de * e) - c.omega * t + c.phase;
    const amp = c.a * c.omega * Math.exp(-c.k * d);
    const horiz = amp * Math.cos(arg);
    vn += horiz * c.dn;
    ve += horiz * c.de;
    vd -= amp * Math.sin(arg); // up when the surface is rising (sin > 0 ahead of the crest) → negative down
  }
  return [vn, ve, vd];
}

/** Largest possible elevation (sum of amplitudes) [m]. */
export const maxElevation = (comps: readonly WaveComponent[]): number => comps.reduce((s, c) => s + c.a, 0);

/**
 * `waveAcceleration(comps, n, e, depth, t)`: the water's acceleration [m/s², NED] at (north, east, depth) at time t
 * (linear theory, deep water): the time derivative of `waveVelocity` at a fixed point. From the Swift port
 * (milestone 9).
 */
export function waveAcceleration(comps: readonly WaveComponent[], n: number, e: number, depth: number, t: number): Vec3 {
  let an = 0;
  let ae = 0;
  let ad = 0;
  const d = Math.max(0, depth);
  for (const c of comps) {
    const arg = c.k * (c.dn * n + c.de * e) - c.omega * t + c.phase;
    const amp = c.a * c.omega * c.omega * Math.exp(-c.k * d);
    // d/dt cos(arg) = ω·sin(arg), d/dt (−sin(arg)) = ω·cos(arg).
    const horiz = amp * Math.sin(arg);
    an += horiz * c.dn;
    ae += horiz * c.de;
    ad += amp * Math.cos(arg);
  }
  return [an, ae, ad];
}

/**
 * `waveConvection(comps, n, e, depth, t)`: the convective part (u·∇)u of the water's acceleration [m/s², NED] at a
 * fixed point. With `waveAcceleration` it is the total acceleration Du/Dt that the pressure gradient gives (Euler:
 * −∇p/ρ = Du/Dt − g). It is of second order but has a mean: in deep water (u·∇)u = ∇(|u|²/2), which points up
 * towards the surface, and without it a neutral hull following the water slowly sinks [Newman 1977 §6.4].
 * From the Swift port (milestone 9).
 */
export function waveConvection(comps: readonly WaveComponent[], n: number, e: number, depth: number, t: number): Vec3 {
  return convection(comps, n, e, Math.max(0, depth), t);
}

function convection(comps: readonly WaveComponent[], n: number, e: number, d: number, t: number): Vec3 {
  // The velocity u and its gradient J[i][j] = ∂u_i/∂x_j, summed over the components.
  let un = 0, ue = 0, ud = 0;
  let jnn = 0, jne = 0, jnd = 0;
  let jen = 0, jee = 0, jed = 0;
  let jdn = 0, jde = 0, jdd = 0;
  for (const c of comps) {
    const arg = c.k * (c.dn * n + c.de * e) - c.omega * t + c.phase;
    const amp = c.a * c.omega * Math.exp(-c.k * d);
    const co = amp * Math.cos(arg);
    const si = amp * Math.sin(arg);
    un += co * c.dn;
    ue += co * c.de;
    ud -= si;
    // ∂/∂n and ∂/∂e of arg are k·dn and k·de; ∂/∂depth of amp is −k·amp.
    const kn = c.k * c.dn;
    const ke = c.k * c.de;
    jnn -= si * kn * c.dn; jne -= si * ke * c.dn; jnd -= c.k * co * c.dn;
    jen -= si * kn * c.de; jee -= si * ke * c.de; jed -= c.k * co * c.de;
    jdn -= co * kn; jde -= co * ke; jdd += c.k * si;
  }
  return [un * jnn + ue * jne + ud * jnd, un * jen + ue * jee + ud * jed, un * jdn + ue * jde + ud * jdd];
}

/**
 * `waveTotalAcceleration(comps, n, e, depth, t)`: `waveAcceleration` + `waveConvection` in one pass over the
 * components, sharing the trigonometry: the same terms summed in the same order, so the same numbers exactly
 * (tests/waveForces.test.ts).
 */
export function waveTotalAcceleration(comps: readonly WaveComponent[], n: number, e: number, depth: number, t: number): Vec3 {
  const d = Math.max(0, depth);
  let an = 0, ae = 0, ad = 0;
  let un = 0, ue = 0, ud = 0;
  let jnn = 0, jne = 0, jnd = 0;
  let jen = 0, jee = 0, jed = 0;
  let jdn = 0, jde = 0, jdd = 0;
  for (const c of comps) {
    const arg = c.k * (c.dn * n + c.de * e) - c.omega * t + c.phase;
    const ex = Math.exp(-c.k * d);
    const cs = Math.cos(arg);
    const sn = Math.sin(arg);
    const ampA = c.a * c.omega * c.omega * ex;
    const horiz = ampA * sn;
    an += horiz * c.dn;
    ae += horiz * c.de;
    ad += ampA * cs;
    const amp = c.a * c.omega * ex;
    const co = amp * cs;
    const si = amp * sn;
    un += co * c.dn;
    ue += co * c.de;
    ud -= si;
    const kn = c.k * c.dn;
    const ke = c.k * c.de;
    jnn -= si * kn * c.dn; jne -= si * ke * c.dn; jnd -= c.k * co * c.dn;
    jen -= si * kn * c.de; jee -= si * ke * c.de; jed -= c.k * co * c.de;
    jdn -= co * kn; jde -= co * ke; jdd += c.k * si;
  }
  return [an + (un * jnn + ue * jne + ud * jnd), ae + (un * jen + ue * jee + ud * jed), ad + (un * jdn + ue * jde + ud * jdd)];
}

/**
 * `waveSuction(comps, depth)`: the waves' suction per unit mass [m/s², up], the time mean of the convective
 * acceleration at a fixed point at the depth: −⟨(u·∇)u⟩_z = −∂z⟨|u|²/2⟩ = Σ k·a²·ω²·e^(−2kd), since
 * |u|² = a²ω²e^(−2kd) for each component and the cross terms have zero mean [Newman 1977 §6.4]. A boat near
 * the surface in a rough sea is pulled towards it with about (1 + C_a)·ρ·V times this.
 */
export function waveSuction(comps: readonly WaveComponent[], depth: number): number {
  const d = Math.max(0, depth);
  let s = 0;
  for (const c of comps) s += c.k * c.a * c.a * c.omega * c.omega * Math.exp(-2 * c.k * d);
  return s;
}
