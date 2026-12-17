import { describe, expect, it } from 'vitest';
import { Controller } from '../src/control/controller';
import type { Order } from '../src/control/orders';
import { Simulation, type InitialConditions } from '../src/sim/simulation';

const KN = 1852 / 3600;
const NO_CURRENT = { speed: 0, toward: 0, decay: 1 };

function start(initial: InitialConditions) {
  const c = new Controller(new Simulation({ area: 'atlantic', current: NO_CURRENT, ...initial }));
  c.crewTakesAll();
  c.setpoints.depth = Math.round(c.sim.y[2]!);
  const send = (o: Order) => c.submit(o, 'touch');
  const run = (seconds: number, until?: () => boolean) => {
    for (let i = 0; i < seconds * 100; i++) {
      c.step();
      if (i % 10 === 0 && until?.()) return;
    }
  };
  return { c, send, run };
}

const fwdBlowing = (c: Controller) => c.sim.tankDefs.some((d, i) => d.kind === 'mainBallast' && d.position[0] > 0 && c.sim.tanks[i]!.blowOpen);
const aftBlowing = (c: Controller) => c.sim.tankDefs.some((d, i) => d.kind === 'mainBallast' && d.position[0] < 0 && c.sim.tanks[i]!.blowOpen);

describe('depth orders under an emergency blow', () => {
  it('an arrow key (adjustDepth deeper) is refused and does not stop the blow', () => {
    const { c, send, run } = start({ depth: 200, speed: 0, neutral: true, heading: 0 });
    send({ kind: 'surface' });
    run(20);
    expect(c.blowCommitted).toBe(true);
    send({ kind: 'adjustDepth', deltaMetres: 5 });
    run(1);
    expect(c.log.some((e) => /Nödblåsning pågår/.test(e.text))).toBe(true);
    expect(c.log.some((e) => /Blåsningen stoppas/.test(e.text))).toBe(false);
    expect(c.setpoints.depth).toBe(0);
    expect(fwdBlowing(c)).toBe(true);
    expect(c.blowCommitted).toBe(true);
  });

  it('holding course keeps the surface as the depth target', () => {
    const { c, send, run } = start({ depth: 200, speed: 0, neutral: true, heading: 0 });
    send({ kind: 'surface' });
    run(20);
    send({ kind: 'holdCourse' });
    run(1);
    expect(c.setpoints.depth).toBe(0);
    expect(c.blowCommitted).toBe(true);
    expect(fwdBlowing(c)).toBe(true);
  });
});

describe('the player handling the ballast', () => {
  it("a depth order between the forward and the after blow leaves the player's staged Blås alone", () => {
    const { c, send, run } = start({ depth: 100, speed: 4 * KN, neutral: true, heading: 0 });
    send({ kind: 'setSpeed', knots: 4 });
    run(5);
    send({ kind: 'mainBallast', action: 'blow', group: 'all' });
    run(1);
    expect(c.options.crew.ballast).toBe(false);
    expect(c.aftBlowAt).not.toBeNull();
    send({ kind: 'setDepth', depth: 13 });
    run(1);
    expect(c.aftBlowAt).not.toBeNull();
    run(16);
    expect(aftBlowing(c)).toBe(true);
    expect(c.log.some((e) => /akter blåses/.test(e.text))).toBe(true);
  });
});

describe('arrow keys during the ascent', () => {
  it('a course change while listening ends the listening turn, as setHeading does', () => {
    const { c, send, run } = start({ depth: 48, speed: 0, neutral: true, heading: 0 });
    run(5);
    send({ kind: 'setDepth', depth: 13 });
    run(120, () => c.ascent.phase === 'listen');
    expect(c.ascent.phase).toBe('listen');
    expect(c.ascent.headingGoal()).not.toBeNull();
    send({ kind: 'adjustHeading', deltaDegrees: -30 });
    run(1);
    expect(c.ascent.phase).toBe('final');
    expect(c.ascent.headingGoal()).toBeNull();
    expect(c.setpoints.heading).toBe(330);
  });

  it('a depth change while listening goes on up, as setDepth does', () => {
    const { c, send, run } = start({ depth: 48, speed: 0, neutral: true, heading: 0 });
    run(5);
    send({ kind: 'setDepth', depth: 13 });
    run(120, () => c.ascent.phase === 'listen');
    expect(c.ascent.phase).toBe('listen');
    send({ kind: 'adjustDepth', deltaMetres: 10 });
    run(1);
    expect(c.setpoints.depth).toBe(23);
    expect(c.ascent.phase).toBe('final');
    expect(c.log.some((e) => /Går upp till 23 m/.test(e.text))).toBe(true);
  });
});
