/**
 * The simulation is deterministic: the same start and the same orders give
 * exactly the same result (CLAUDE.md). This runs "Läckan" with a freighter
 * crossing and the Atlantic's whales — a leak, the crew, the trim assistant,
 * the sonar and a ping — with a fixed program of orders, and hashes the state.
 *
 * - Two runs must give the same hashes. That catches Math.random(), the wall
 *   clock and anything that depends on the order of a Map or a Set filled
 *   from outside.
 * - The hashes are compared with REFERENCE. They change, on purpose, when the
 *   physics, the crew or a scenario changes: then run `npm run
 *   update-determinism` (it writes the new values for this platform into this
 *   file) or copy the values printed by the failing test, and say so in the
 *   commit message.
 *   An optimisation must not change them (CLAUDE.md, "Optimeringar ska vara exakta").
 *   Floating point may differ in the last bit between platforms (macOS on
 *   ARM and Linux on x64 give different hashes after a minute, with the same
 *   Node), and a long simulation makes that visible: there is one reference
 *   per platform, and the test is skipped on a platform without one.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AREA_INFO, freighter } from '../../src/control/areas';
import type { Order } from '../../src/control/orders';
import { SCENARIOS, ScenarioSession, type Scenario } from '../scenarios';

/** FNV-1a over the bytes of the numbers and the characters of the strings. */
function hash(values: readonly (number | string)[]): string {
  let h = 0x811c9dc5;
  const f = new Float64Array(1);
  const b = new Uint8Array(f.buffer);
  const mix = (x: number) => {
    h ^= x;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const v of values) {
    if (typeof v === 'number') {
      f[0] = v;
      for (const x of b) mix(x);
    } else {
      for (let i = 0; i < v.length; i++) {
        mix(v.charCodeAt(i) & 0xff);
        mix(v.charCodeAt(i) >> 8);
      }
    }
  }
  return h.toString(16).padStart(8, '0');
}

function snapshot(s: ScenarioSession): string {
  const c = s.ctrl;
  const values: (number | string)[] = [s.sim.t, ...s.sim.y];
  for (const v of c.world.vessels) values.push(v.def.id, v.state.north, v.state.east, v.state.heading, v.state.speed);
  for (const a of c.world.creatures) values.push(a.def.id, a.state.north, a.state.east, a.state.depth);
  for (const k of c.sonar.contacts) values.push(k.label, k.bearing, k.excess);
  for (const e of c.sonar.echoes) values.push(e.bearing, e.range);
  values.push(c.sim.systems.flooding.water);
  for (const e of c.log) values.push(e.t, e.kind, e.text);
  values.push(s.runner.status, s.runner.progress.index);
  return hash(values);
}

/** Orders at fixed times [s]. */
const PROGRAM: [number, Order][] = [
  [1, { kind: 'setDepth', depth: 40 }],
  [1, { kind: 'setSpeed', knots: 8 }],
  [40, { kind: 'setHeading', heading: 250 }],
  [70, { kind: 'crew', system: 'heading', crew: false }],
  [71, { kind: 'rudder', angle: 10 }],
  [90, { kind: 'setSpeed', knots: 4 }],
  [100, { kind: 'crew', system: 'heading', crew: true }],
  [110, { kind: 'ping' }],
  [120, { kind: 'setHeading', heading: 120 }],
  [150, { kind: 'setDepth', depth: 80 }],
];
// (in time order)
const CHECKPOINTS = [60, 120, 180, 240];

function run(): string[] {
  const leak = SCENARIOS.find((s) => s.id === 'leak')!;
  const sc: Scenario = {
    ...leak,
    traffic: [{ ...freighter('korsaren', 'M/S Korsaren', [[2500, -5000], [2500, 6000]]), speed: 7 * (1852 / 3600) }],
    life: AREA_INFO.atlantic.life ?? [],
  };
  const s = new ScenarioSession(sc);
  const out: string[] = [];
  let next = 0;
  for (const at of CHECKPOINTS) {
    while (s.sim.t < at - 1e-9) {
      while (next < PROGRAM.length && PROGRAM[next]![0] <= s.sim.t) s.ctrl.submit(PROGRAM[next++]![1], 'keyboard');
      s.step();
    }
    out.push(snapshot(s));
  }
  return out;
}

/** Update deliberately (see the comment at the top), per platform: `linux-x64` is what CI runs. */
const REFERENCE: Record<string, string[]> = {
  'darwin-arm64': ['073248b1', '10917ca1', 'adfd852a', '1314a63c'],
  'linux-x64': ['be7b8247', '4d337eaa', '87e727f8', 'b5e542d4'],
};
const PLATFORM = `${process.platform}-${process.arch}`;

describe('determinism', () => {
  const first = run();

  it('the same start and orders give exactly the same state', () => {
    expect(run()).toEqual(first);
  });

  it.skipIf(!REFERENCE[PLATFORM])(`the state matches the reference for ${PLATFORM} (changes only when the simulation is meant to)`, () => {
    // `npm run update-determinism` writes the new values into this file instead (no copying by hand).
    if (process.env.UPDATE_DETERMINISM === '1' && JSON.stringify(first) !== JSON.stringify(REFERENCE[PLATFORM])) {
      const file = fileURLToPath(import.meta.url);
      const line = new RegExp(`(  '${PLATFORM}': )\\[[^\\]]*\\]`);
      writeFileSync(file, readFileSync(file, 'utf8').replace(line, `$1[${first.map((h) => `'${h}'`).join(', ')}]`));
      console.log(`Determinism reference for ${PLATFORM} updated: ${JSON.stringify(first)}`);
      return;
    }
    expect(first, `new reference for ${PLATFORM}: ${JSON.stringify(first)}`).toEqual(REFERENCE[PLATFORM]);
  });
});
