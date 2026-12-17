import { describe, expect, it } from 'vitest';
import { Controller } from '../src/control/controller';
import { ASSIST } from '../src/control/trimAssist';
import type { Order } from '../src/control/orders';
import { Simulation } from '../src/sim/simulation';

const KN = 1852 / 3600;

describe('the trim assistant: regressions', () => {
  // A compensation still being pumped when the main ballast vents for a dive to a stop: the order replaces it,
  // and `heavinessAt` sees only the water in the tanks now. Adding the pending amount counted it twice.
  it('the dive to a stop does not count the compensation under way twice', () => {
    const c = new Controller(new Simulation({ area: 'baltic' }));
    c.crewTakesAll();
    c.sim.requestCompensation(0.3);
    const goal = 30;
    const seen: { litres: number; expected: number }[] = [];
    const submit = c.submit.bind(c);
    c.submit = ((order: Order, source: Parameters<Controller['submit']>[1]) => {
      if (order.kind === 'compensate' && source === 'assist' && seen.length === 0) {
        const heavy = c.sim.heavinessAt(goal) - ASSIST.diveHeavy;
        const litres = Math.round(-heavy / (c.sim.water.rhoSurface / 1000) / 10) * 10;
        seen.push({ litres: order.litres, expected: Math.max(-ASSIST.anticipateMaxLitres, Math.min(ASSIST.anticipateMaxLitres, litres)) });
      }
      return submit(order, source);
    }) as Controller['submit'];
    c.submit({ kind: 'setDepth', depth: goal }, 'keyboard');
    for (let i = 0; i < 60 * 100 && seen.length === 0; i++) c.step();
    expect(c.log.some((e) => e.text === `Trimmet förbereds för att stå still på ${goal} m.`)).toBe(true);
    expect(seen.length).toBe(1);
    expect(seen[0]!.litres).toBe(seen[0]!.expected);
  });

  // Handed to the player during a warning, the flags stayed as they were, and the conn kept reading them.
  it('land and shoal ahead end when the player takes the safety net over', () => {
    const c = new Controller(new Simulation({ area: 'atlantic', designTrim: true, depth: 60, speed: 8 * KN }));
    c.crewTakesAll();
    c.assist.wallAhead = true;
    c.assist.shoalDanger = true;
    c.submit({ kind: 'crew', system: 'safetyNet', crew: false }, 'touch');
    c.step();
    expect(c.options.crew.safetyNet).toBe(false);
    expect(c.assist.wallAhead).toBe(false);
    expect(c.assist.shoalDanger).toBe(false);
  });

  // Ground: 500 m everywhere, but 20 m (a wall) beyond 150 m on one side and to one flank. Backing, the wall is
  // astern, and the turn away has to look there, not off the bow.
  const turnAway = (speed: number, wallNorth: boolean) => {
    const ground = (n: number, e: number) => ((wallNorth ? n > 150 : n < -150) && e > -50 ? 20 : 500);
    const c = new Controller(new Simulation({ area: 'atlantic', designTrim: true, depth: 50, heading: 0, speed, ground }));
    c.crewTakesAll();
    return (c.assist as unknown as { turnAway(reach: number): { side: string; heading: number } | null }).turnAway(500);
  };

  it('going ahead, the crew turns away from land ahead to the deeper side', () => {
    expect(turnAway(3 * KN, true)).toEqual({ side: 'babord', heading: 300 });
  });

  it('backing, the crew turns the stern away from land astern, not by what lies off the bow', () => {
    expect(turnAway(-3 * KN, false)).toEqual({ side: 'styrbord', heading: 60 });
  });
});
