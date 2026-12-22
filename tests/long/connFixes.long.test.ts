import { describe, expect, it } from 'vitest';
import { Controller } from '../../src/control/controller';
import { GameSession, freePlaySpec } from '../../src/game/session';
import { Simulation, type InitialConditions } from '../../src/sim/simulation';

const KN = 1852 / 3600;
const DEG = Math.PI / 180;
const boat = (init: InitialConditions): Controller => {
  const c = new Controller(new Simulation({ area: 'atlantic', current: { speed: 0, toward: 0, decay: 50 }, ground: () => 1000, ...init }));
  c.crewTakesAll();
  return c;
};
const run = (c: Controller, seconds: number) => {
  for (let i = 0; i < seconds * 100; i++) c.step();
};
const said = (c: Controller, start: string) => c.log.some((e) => e.text.startsWith(start));

describe('the boost for the planes on the way to the surface', () => {
  it('ends when the boat floats: Stopp is not 4 knots on the surface', () => {
    const c = boat({ depth: 20, neutral: true, speed: 0 });
    c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: 20 }, 'keyboard');
    run(c, 20);
    c.submit({ kind: 'setDepth', depth: 0 }, 'keyboard');
    run(c, 100);
    expect(c.depthBoost).toBe(true);
    run(c, 200);
    expect(c.surfaceHold).toBe(true);
    expect(c.depthBoost).toBe(false);
    expect(c.crewSpeed()).toBeNull();
    expect(Math.abs(c.sim.kinematics().u)).toBeLessThan(1 * KN);
    expect(said(c, 'Djupet nått. Maskinen går tillbaka till 0 knop.')).toBe(true);
  });
});

describe('a grounding stops whatever drives the shaft', () => {
  it("the crew's own speed over an ordered Stopp (the dive at 6 knots)", () => {
    const c = boat({ ground: () => 22 });
    c.submit({ kind: 'crew', system: 'safetyNet', crew: false }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: 30 }, 'keyboard');
    let s = 0;
    while (!said(c, 'Grundstötning!') && s++ < 200) run(c, 1);
    const north = c.sim.y[0]!;
    run(c, 1);
    expect(said(c, 'Stopp i maskin efter grundstötningen.')).toBe(true);
    expect(c.depthBoost).toBe(false);
    run(c, 60);
    expect(Math.abs(c.sim.kinematics().u)).toBeLessThan(0.5 * KN);
    expect(c.sim.y[0]! - north).toBeLessThan(120);
  });

  it('an ordered speed astern', () => {
    const c = boat({ ground: (n: number) => (n < -80 ? 3 : 60) });
    c.submit({ kind: 'crew', system: 'safetyNet', crew: false }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: -4 }, 'keyboard');
    let s = 0;
    while (!said(c, 'Grundstötning!') && s++ < 200) run(c, 1);
    run(c, 30);
    expect(said(c, 'Stopp i maskin efter grundstötningen.')).toBe(true);
    expect(c.setpoints.speed).toBe(0);
    expect(Math.abs(c.sim.commands.rps)).toBeLessThan(0.5);
  });
});

describe('a new speed during a boost with the depth target far away', () => {
  it('+1 knop during the 8 knots for a large depth change keeps them', () => {
    const c = boat({ depth: 13, neutral: true, speed: 4 * KN });
    c.submit({ kind: 'setSpeed', knots: 4 }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: 13 }, 'keyboard');
    run(c, 10);
    c.submit({ kind: 'setDepth', depth: 200 }, 'keyboard');
    run(c, 20);
    expect(c.crewSpeed()).toEqual({ knots: 8, reason: 'djupbyte' });
    c.submit({ kind: 'adjustSpeed', deltaKnots: 1 }, 'keyboard');
    run(c, 2);
    expect(c.setpoints.speed).toBe(5);
    expect(c.crewSpeed()).toEqual({ knots: 8, reason: 'djupbyte' });
    expect(c.log.filter((e) => e.text.startsWith('Djupbyte på ')).length).toBe(1);
    // Stopp is still a stop.
    c.submit({ kind: 'setSpeed', knots: 0 }, 'keyboard');
    run(c, 2);
    expect(c.depthBoost).toBe(false);
  });

  it('Sakta fram during the dive from the surface: 8 knots once the boat is under', () => {
    const c = boat({});
    c.submit({ kind: 'setDepth', depth: 200 }, 'keyboard');
    run(c, 40);
    c.submit({ kind: 'setSpeed', knots: 4 }, 'keyboard');
    run(c, 60);
    expect(said(c, 'Djupbyte på ')).toBe(true);
    expect(c.crewSpeed()).toEqual({ knots: 8, reason: 'djupbyte' });
  });
});

describe('land comes inside the stopping distance while a boost runs', () => {
  /** Västerhavet, the periscope start moved into the sound, heading north towards the shore, with a speed and 13 m ordered. */
  const inTheSound = (north: number, knots: number) => {
    const spec = freePlaySpec('westCoast', 'periscope', 'day', 'calm', '')!;
    spec.initial = { ...spec.initial, north, east: 2560 };
    const s = new GameSession(spec);
    const c = s.ctrl;
    for (let i = 0; i < 300; i++) s.step();
    c.submit({ kind: 'setSpeed', knots }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: 13 }, 'keyboard');
    let boosted = false;
    for (let i = 0; i < 470 * 100; i++) {
      s.step();
      boosted ||= c.depthBoost;
    }
    return { c, boosted };
  };

  it('a boat ordered to stop in the sound is not driven ashore', () => {
    // Only Stopp and 13 m. The stop used to leave the boat with a little way on (the speed autopilot working
    // off the sternway of its own stop), the stern planes stalled as the depth limit rose, and the crew ran 4 knots
    // at the shore. Now the boat lies still after Stopp, no boost starts with the land that close, and the crew
    // blows for the surface instead (`watchStoppedBelow`): the boost that this test used to require was that way.
    const { c } = inTheSound(150, 0);
    expect(c.depthBoost).toBe(false);
    expect(said(c, 'Grundstötning!')).toBe(false);
    // Not going ahead: stopped, or backing 2 knots off the shore it drifts towards (`watchDrift`, which now also
    // looks from the bow and sees the shore a minute earlier).
    expect(c.sim.kinematics().u).toBeLessThan(1 * KN);
    expect(c.setpoints.speed).toBeLessThanOrEqual(0);
  });

  it('the 4 knots for the planes end: a boat creeping at 2 knots towards the shore is stopped, not driven ashore', () => {
    // From 100 m further out at 2 knots: the planes stall as the depth limit rises and the crew borrows 4 knots,
    // with the shore coming inside the stopping distance while it does.
    const { c, boosted } = inTheSound(50, 2);
    expect(boosted).toBe(true);
    expect(said(c, 'Varning: land rätt förut!')).toBe(true);
    expect(c.depthBoost).toBe(false);
    expect(said(c, 'Grundstötning!')).toBe(false);
    expect(c.sim.kinematics().u).toBeLessThan(1 * KN);
    expect(c.setpoints.speed).toBeLessThanOrEqual(0);
  });
});

describe('backing on the surface in a calm', () => {
  it('an ordered turn is not the sea turning the boat', () => {
    const c = boat({});
    c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
    c.submit({ kind: 'setSpeed', knots: -4 }, 'keyboard');
    run(c, 60);
    c.submit({ kind: 'setHeading', heading: 90 }, 'keyboard');
    let hardOver = 0;
    for (let s = 0; s < 200; s++) {
      run(c, 1);
      if (Math.abs(c.sim.commands.rudder) > 20 * DEG) hardOver++;
    }
    // The rudder lies hard over for the turn (which the crew now makes going ahead), far off the course.
    expect(hardOver).toBeGreaterThan(30);
    expect(said(c, 'Rodret räcker inte när ubåten backar')).toBe(false);
  });
});

describe('an emergency blow with the rudder held hard over', () => {
  it('is not called spent while the air in the tanks carries the boat, and the shaft stops in the rise', () => {
    const c = boat({ depth: 240, neutral: true, speed: 19 * KN });
    c.submit({ kind: 'setSpeed', knots: 19 }, 'keyboard');
    c.submit({ kind: 'setDepth', depth: 240 }, 'keyboard');
    c.submit({ kind: 'setHeading', heading: 0 }, 'keyboard');
    run(c, 30);
    c.submit({ kind: 'rudder', angle: -25 }, 'keyboard');
    let stopped = false;
    let s = 0;
    while (c.sim.y[2]! > 20 && s++ < 400) {
      run(c, 1);
      stopped ||= c.conn.blowStopped;
    }
    expect(said(c, 'Assistent: nödblåsning!')).toBe(true);
    expect(said(c, 'Tryckluften räcker inte')).toBe(false);
    expect(stopped).toBe(true);
    expect(c.sim.y[2]!).toBeLessThan(21);
  });
});
