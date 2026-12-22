/** The boat of the tests of backing on the surface (asternBand.long.test.ts, asternBandSpeed.long.test.ts). */
import { Controller } from '../../src/control/controller';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';

export const KN = 1852 / 3600;
export const DEG = Math.PI / 180;
export const boat = (init: InitialConditions = {}): Controller => {
  const c = new Controller(new Simulation({ area: 'atlantic', sea: 'calm', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, ...init }));
  c.crewTakesAll();
  return c;
};
export const off = (c: Controller, to: number) => Math.abs(((c.sim.kinematics().heading / DEG - to + 540) % 360) - 180);
export const run = (c: Controller, seconds: number, each?: () => void) => {
  for (let i = 1; i <= seconds * 100; i++) {
    c.step();
    if (each && i % 100 === 0) each();
  }
};
export const kicks = (c: Controller) => c.log.filter((e) => e.text.startsWith('Akterut i ytläge vänder rodret inte ubåten')).length;
