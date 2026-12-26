// Starts the world service with settings from the environment.
//
//   UBATSSIM_PORT        8801
//   UBATSSIM_HOST        127.0.0.1
//   UBATSSIM_PATH        /ubatssim
//   UBATSSIM_ORIGINS     https://thohig.github.io (comma-separated)
//   UBATSSIM_AREA        westCoast (the environment the world starts in)
//   UBATSSIM_SEA         moderate
//   UBATSSIM_BOTS        0 (bots, at most 3, while someone plays and there is room)
//   Only for the end-to-end tests, which run several pages from one address at once:
//   UBATSSIM_MAX_PLAYERS 4, UBATSSIM_BOATS_PER_IP 2, UBATSSIM_RECONNECT_S 60
import { AREAS, type AreaId } from '../src/sim/config/areas';
import { SEA_STATES, type SeaStateId } from '../src/sim/config/seaStates';
import { SHARED } from '../src/control/sharedWorld';
import { DEFAULT_LIMITS, startServer } from './app';

const env = process.env;
const num = (key: string, fallback: number) => {
  const v = Number(env[key]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};
const area = (env.UBATSSIM_AREA && Object.hasOwn(AREAS, env.UBATSSIM_AREA) ? env.UBATSSIM_AREA : 'westCoast') as AreaId;
const sea = (env.UBATSSIM_SEA && Object.hasOwn(SEA_STATES, env.UBATSSIM_SEA) ? env.UBATSSIM_SEA : 'moderate') as SeaStateId;

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

const server = await startServer({
  port: num('UBATSSIM_PORT', 8801),
  hostname: env.UBATSSIM_HOST || '127.0.0.1',
  path: env.UBATSSIM_PATH || '/ubatssim',
  origins: (env.UBATSSIM_ORIGINS || 'https://thohig.github.io').split(',').map((o) => o.trim()).filter(Boolean),
  env: { area, sea, conditions: 'day' },
  limits: { ...DEFAULT_LIMITS, boatsPerIp: num('UBATSSIM_BOATS_PER_IP', DEFAULT_LIMITS.boatsPerIp), perIp: Math.max(DEFAULT_LIMITS.perIp, num('UBATSSIM_BOATS_PER_IP', 0) * 2), joinsPerMin: Math.max(DEFAULT_LIMITS.joinsPerMin, num('UBATSSIM_BOATS_PER_IP', 0) * 6) },
  maxPlayers: num('UBATSSIM_MAX_PLAYERS', SHARED.maxPlayers),
  bots: num('UBATSSIM_BOTS', 0),
  reconnectMs: num('UBATSSIM_RECONNECT_S', 60) * 1000,
  log,
});

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  await server.close();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
