// Starts the world service with settings from the environment.
//
//   UBATSSIM_PORT        8801
//   UBATSSIM_HOST        127.0.0.1
//   UBATSSIM_PATH        /ubatssim
//   UBATSSIM_ORIGINS     https://thohig.github.io (comma-separated)
//   UBATSSIM_AREA        westCoast (the environment the world starts in)
import { AREAS, type AreaId } from '../src/sim/config/areas';
import { DEFAULT_LIMITS, startServer } from './app';

const env = process.env;
const num = (key: string, fallback: number) => {
  const v = Number(env[key]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
};
const area = (env.UBATSSIM_AREA && Object.hasOwn(AREAS, env.UBATSSIM_AREA) ? env.UBATSSIM_AREA : 'westCoast') as AreaId;

const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);

const server = await startServer({
  port: num('UBATSSIM_PORT', 8801),
  hostname: env.UBATSSIM_HOST || '127.0.0.1',
  path: env.UBATSSIM_PATH || '/ubatssim',
  origins: (env.UBATSSIM_ORIGINS || 'https://thohig.github.io').split(',').map((o) => o.trim()).filter(Boolean),
  env: { area, sea: 'moderate', conditions: 'day' },
  limits: DEFAULT_LIMITS,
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
