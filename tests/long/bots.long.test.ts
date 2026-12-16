import { describe, expect, it } from 'vitest';
import { BOT } from '../../src/control/bot';
import { SharedWorld, type Environment } from '../../src/control/sharedWorld';
import { DT, areaGround } from '../../src/sim/simulation';

const ENV: Environment = { area: 'westCoast', sea: 'calm', conditions: 'day' };
const bots = (w: SharedWorld) => w.players.filter((p) => p.bot);

describe('bots at sea', () => {
  it('go their own ways in deep water, near the player', () => {
    const w = new SharedWorld(ENV, { bots: 3 });
    w.join('a', 'U Sälen');
    // Past every bot's first leg (20 s, then 15 s apart), and under way.
    for (let i = 0; i < Math.round(90 / DT); i++) w.step();
    const ground = areaGround(ENV.area);
    const me = w.players[0]!.sim;
    for (const b of bots(w)) {
      const tel = b.sim.telemetry();
      expect(b.ctrl.setpoints.speed, b.name).toBeGreaterThanOrEqual(Math.min(...BOT.speeds));
      expect(tel.u, b.name).toBeGreaterThan(1);
      expect(tel.grounded, b.name).toBe(false);
      expect(ground(b.sim.y[0]!, b.sim.y[1]!), b.name).toBeGreaterThan(20);
      expect(Math.hypot(b.sim.y[0]! - me.y[0]!, b.sim.y[1]! - me.y[1]!), b.name).toBeLessThan(BOT.stayWithin + 500);
    }
    // Not all on one course.
    expect(new Set(bots(w).map((b) => b.ctrl.setpoints.heading)).size).toBeGreaterThan(1);
  });
});
