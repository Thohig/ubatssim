import { describe, expect, it } from 'vitest';
import { Controller } from '../src/control/controller';
import { Simulation } from '../src/sim/simulation';
import type { VesselDef } from '../src/sim/vessel';

const KN = 1852 / 3600;

describe('a trawl let go because its trawler sinks', () => {
  it('gives the freed event: the crew is told and stops going astern', () => {
    const sim = new Simulation({ area: 'atlantic', depth: 40, speed: 6 * KN, neutral: true, heading: 0, current: { speed: 0, toward: 0, decay: 1 } });
    const c = new Controller(sim);
    c.setpoints.depth = 40;
    c.crewTakesAll();
    c.submit({ kind: 'setSpeed', knots: 6 }, 'console');
    const trawler: VesselDef = {
      id: 'trawl', name: 'fartyget trawl', kind: 'fishing', length: 72, beam: 10, draft: 3.5, speed: 1.8, turnRate: 0.04,
      route: [[900, 0], [-5000, 0]], repeat: 'loop', propellerRps: 4, blades: 5, trawl: { distance: 350, width: 35, top: 25, bottom: 55 },
    };
    c.world.add([trawler]);
    for (let i = 0; i < 400 * 100 && sim.systems.snag.holder === null; i++) c.step();
    expect(sim.systems.snag.holder).toBe('trawl');
    for (let i = 0; i < 100; i++) c.step();
    expect(c.setpoints.speed).toBe(-3);
    c.world.vessels.find((v) => v.def.id === 'trawl')!.sink();
    for (let i = 0; i < 100; i++) c.step();
    expect(sim.systems.snag.holder).toBeNull();
    expect(c.log.some((e) => e.text === 'Trålen har släppt. Vi är loss.')).toBe(true);
    expect(c.setpoints.speed).toBe(6);
  });
});

describe('the compressors need power', () => {
  const emptied = (soc: number) => {
    const sim = new Simulation({ area: 'atlantic', battery: soc });
    sim.air.bottlePV *= 0.5;
    return sim;
  };

  it('with a flat battery and the diesels stopped they stand still', () => {
    const sim = emptied(0);
    const pv = sim.air.bottlePV;
    for (let i = 0; i < 500; i++) sim.step();
    expect(sim.systems.electrics.soc).toBe(0);
    expect(sim.systems.compressor.running).toBe(false);
    expect(sim.air.bottlePV).toBe(pv);
  });

  it('with charge in the battery they run', () => {
    const sim = emptied(0.5);
    const pv = sim.air.bottlePV;
    for (let i = 0; i < 500; i++) sim.step();
    expect(sim.systems.compressor.running).toBe(true);
    expect(sim.air.bottlePV).toBeGreaterThan(pv);
  });

  it('on a flat battery with the diesels running, the compressors’ power is not also given to the motor', () => {
    const sim = emptied(0);
    sim.commands.diesel = true;
    for (let i = 0; i < 3000; i++) sim.step();
    const e = sim.systems.electrics;
    const cfg = sim.cfg;
    expect(e.dieselRunning).toBe(true);
    expect(sim.systems.compressor.running).toBe(true);
    // Below `lowCharge` the motor gets the generators' power beyond the hotel load and the compressors, plus a part
    // of the rest in proportion to the charge.
    const fromGenerators = (e.generator - cfg.electrics.hotelLoad - cfg.air.compressorPower) * cfg.electrics.motorEfficiency;
    const f = Math.min(1, e.soc / cfg.electrics.lowCharge);
    expect(e.powerLimit).toBeCloseTo(fromGenerators + f * (cfg.propulsion.maxPower - fromGenerators), 3);
  });
});
