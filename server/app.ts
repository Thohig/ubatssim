// The world service: HTTP for the health and WebSocket for the shared world, in one process. The common rules of
// the shared server (docs/gemensam-server.md in the server repo): only the given Origin, limits per IP address
// (IPv6 per /64), X-Forwarded-For only from 127.0.0.1, no accounts, drawn names, no free text between players,
// and IP addresses only in memory.
import { T } from '../src/i18n/mark';
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Environment } from '../src/control/sharedWorld';
import { parseClientMessage, type ServerMessage } from '../src/net/protocol';
import { WorldHost } from './host';

export interface Limits {
  /** Largest message in bytes. */
  maxPayload: number;
  /** Messages per second and connection (an order a frame while dragging stays under it). */
  msgsPerSec: number;
  /** Connections at once per IP. */
  perIp: number;
  /** New connections per IP and minute. */
  connectsPerMin: number;
  /** Boats in the world per IP, so that one address cannot take every place. */
  boatsPerIp: number;
  /** Proposals to change the environment per IP and hour (the world has its own five minutes per player). */
  proposalsPerHour: number;
  /** Connections at once for the whole service. */
  maxConnections: number;
  /** A connection that has not said `hello` within this many ms is closed. */
  handshakeMs: number;
  /** Tries to pair a phone with a shared screen per IP and minute (guessing codes gets nowhere). */
  pairsPerMin: number;
  /** Shared screens at once per IP. */
  screensPerIp: number;
  /** New boats per IP and minute: joining and leaving in a loop fills the others' logs. */
  joinsPerMin: number;
}

export const DEFAULT_LIMITS: Limits = {
  maxPayload: 2048,
  msgsPerSec: 40,
  perIp: 6,
  connectsPerMin: 30,
  boatsPerIp: 2,
  proposalsPerHour: 20,
  maxConnections: 200,
  handshakeMs: 10_000,
  pairsPerMin: 10,
  screensPerIp: 2,
  joinsPerMin: 12,
};

export interface ServerConfig {
  port: number;
  /** Address to listen on: 127.0.0.1 behind Caddy. */
  hostname: string;
  /** The WebSocket's path, /ubatssim. The health is at <path>/halsa. */
  path: string;
  /** Allowed Origin, https://thohig.github.io. */
  origins: string[];
  env: Environment;
  limits: Limits;
  /** How long a dropped player's boat waits [ms]. */
  reconnectMs?: number;
  /** Players at most (the end-to-end tests share one world). */
  maxPlayers?: number;
  /** Bots while someone plays and there is room. */
  bots?: number;
  /** How often the world is stepped [ms] (it catches up the real time between). */
  tickMs?: number;
  pingMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}

export interface RunningServer {
  port: number;
  host: WorldHost;
  /** Breaks every WebSocket connection (the boats wait for their players). */
  dropConnections(): void;
  close(): Promise<void>;
}

export const TOO_MANY = T`För många förbindelser från samma adress.`;
export const BOATS_PER_IP = T`Högst två ubåtar från samma adress.`;
export const PROPOSALS_PER_IP = T`För många förslag från samma adress. Försök igen senare.`;
export const BAD_MESSAGE = T`Meddelandet förstods inte.`;
export const SLOW_DOWN = T`För många meddelanden.`;
export const JOINS_PER_IP = T`För många nya ubåtar från samma adress. Vänta en minut.`;
export const PAIRS_PER_IP = T`För många försök att koppla till en skärm. Vänta en minut.`;
export const SCREENS_PER_IP = T`Högst två delade skärmar från samma adress.`;

/** Counts events per key within a window. */
function limiter(windowMs: number, now: () => number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return {
    /** Counts an event; false when more than `max` were counted in the window. */
    hit(key: string, max: number): boolean {
      const t = now();
      const h = hits.get(key);
      if (!h || t >= h.resetAt) {
        hits.set(key, { count: 1, resetAt: t + windowMs });
        return true;
      }
      h.count++;
      return h.count <= max;
    },
    prune() {
      const t = now();
      for (const [k, h] of hits) if (t >= h.resetAt) hits.delete(k);
    },
  };
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** The client's address: X-Forwarded-For only when the connection comes from Caddy on the same machine. */
function clientIp(req: http.IncomingMessage): string {
  const remote = req.socket.remoteAddress ?? 'okänd';
  const forwarded = req.headers['x-forwarded-for'];
  if (LOOPBACK.has(remote) && typeof forwarded === 'string' && forwarded.trim()) {
    const parts = forwarded.split(',');
    return ipKey(parts[parts.length - 1]!.trim());
  }
  return ipKey(remote);
}

/** The key for the limits per IP: IPv4 as it is, IPv6 as its first four groups (/64). */
export function ipKey(ip: string): string {
  const addr = ip.replace(/^\[|\]$/g, '').replace(/%.*$/, '').toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(addr);
  if (mapped) return mapped[1]!;
  if (!addr.includes(':')) return addr;
  const [head, tail] = addr.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':')}::/64`;
}

/** The path of a request, without the query. Not `new URL`: it throws for a target such as `//x:y/`, and that ended the process. */
export function requestPath(url: string | undefined): string {
  return (url ?? '/').split(/[?#]/)[0]!;
}

export function startServer(config: ServerConfig): Promise<RunningServer> {
  const now = config.now ?? Date.now;
  const log = config.log ?? (() => {});
  const limits = config.limits;
  const host = new WorldHost({ env: config.env, now, reconnectMs: config.reconnectMs, maxPlayers: config.maxPlayers, bots: config.bots, newKey: () => randomBytes(18).toString('base64url') });
  const allowed = (origin: string | undefined) => !!origin && config.origins.includes(origin);
  const connects = limiter(60_000, now);
  const proposals = limiter(3_600_000, now);
  const pairs = limiter(60_000, now);
  const joins = limiter(60_000, now);
  /** Shared screens per IP. */
  const screens = new Map<string, number>();
  /** Connections per IP, and which IP each visitor came from (only in memory). */
  const conns = new Map<string, number>();
  const visitorIp = new Map<string, string>();
  const sockets = new Set<WebSocket>();

  const health = () => JSON.stringify({ ok: true, rum: host.boats, anslutningar: host.connections });
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && requestPath(req.url) === `${config.path}/halsa`) {
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(health());
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Hittades inte.');
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: limits.maxPayload,
    // The snapshots are JSON with the same names ten times a second: they pack well.
    perMessageDeflate: { threshold: 512, zlibDeflateOptions: { level: 3 } },
  });

  server.on('upgrade', (req, socket, head) => {
    const ip = clientIp(req);
    const refuse = (code: number, text: string) => {
      socket.write(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`);
      socket.destroy();
    };
    if (requestPath(req.url) !== config.path) return refuse(404, 'Not Found');
    if (!allowed(req.headers.origin)) return refuse(403, 'Forbidden');
    if (sockets.size >= limits.maxConnections) return refuse(503, 'Service Unavailable');
    if ((conns.get(ip) ?? 0) >= limits.perIp || !connects.hit(ip, limits.connectsPerMin)) return refuse(429, 'Too Many Requests');
    wss.handleUpgrade(req, socket, head, (ws) => connected(ws, ip));
  });

  function connected(ws: WebSocket, ip: string): void {
    sockets.add(ws);
    conns.set(ip, (conns.get(ip) ?? 0) + 1);
    let visitor: string | null = null;
    /** The connection is a shared screen (it sends nothing after its first message). */
    let screen: string | null = null;
    /** Another connection came with this one's key and took over the visitor. */
    let superseded = false;
    let alive = true;
    let window = { start: now(), count: 0 };
    const send = (msg: ServerMessage) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    };
    const fail = (text: string) => {
      send({ type: 'error', text });
      ws.close(1008, 'policy');
    };
    const handshake = setTimeout(() => {
      if (visitor === null) ws.close(1008, 'hello');
    }, limits.handshakeMs);
    ws.on('pong', () => {
      alive = true;
    });
    (ws as WebSocket & { isAlive?: () => boolean }).isAlive = () => {
      const was = alive;
      alive = false;
      return was;
    };

    ws.on('message', (data, isBinary) => {
      if (superseded) return;
      const t = now();
      if (t - window.start >= 1000) window = { start: t, count: 0 };
      if (++window.count > limits.msgsPerSec) return fail(SLOW_DOWN);
      if (isBinary) return fail(BAD_MESSAGE);
      const msg = parseClientMessage(data.toString());
      if (!msg) return send({ type: 'error', text: BAD_MESSAGE });
      if (screen !== null) return fail(BAD_MESSAGE);
      if (visitor === null && msg.type === 'screen') {
        if ((screens.get(ip) ?? 0) >= limits.screensPerIp) return fail(SCREENS_PER_IP);
        const r = host.openScreen(msg.version, send);
        if (!r.ok) return fail(r.text);
        screen = r.screen;
        screens.set(ip, (screens.get(ip) ?? 0) + 1);
        clearTimeout(handshake);
        return;
      }
      if (visitor === null) {
        if (msg.type !== 'hello') return fail(BAD_MESSAGE);
        const r = host.hello(msg.version, msg.key, send, () => {
          superseded = true;
          ws.terminate();
        });
        if (!r.ok) return fail(r.text);
        visitor = r.visitor;
        visitorIp.set(visitor, ip);
        clearTimeout(handshake);
        return;
      }
      if (msg.type === 'join' && !host.hasBoat(visitor)) {
        const boats = [...visitorIp].filter(([v, i]) => i === ip && host.hasBoat(v)).length;
        if (boats >= limits.boatsPerIp) return send({ type: 'error', text: BOATS_PER_IP });
        if (!joins.hit(ip, limits.joinsPerMin)) return send({ type: 'error', text: JOINS_PER_IP });
      }
      if (msg.type === 'propose' && !proposals.hit(ip, limits.proposalsPerHour)) return send({ type: 'error', text: PROPOSALS_PER_IP });
      if (msg.type === 'pair') {
        if (!pairs.hit(ip, limits.pairsPerMin)) return send({ type: 'error', text: PAIRS_PER_IP });
        host.pair(visitor, msg.code);
        return;
      }
      host.receive(visitor, msg);
    });

    ws.on('close', () => {
      clearTimeout(handshake);
      sockets.delete(ws);
      const n = (conns.get(ip) ?? 1) - 1;
      if (n > 0) conns.set(ip, n);
      else conns.delete(ip);
      if (screen !== null) {
        host.closeScreen(screen);
        const k = (screens.get(ip) ?? 1) - 1;
        if (k > 0) screens.set(ip, k);
        else screens.delete(ip);
      }
      if (visitor !== null && !superseded) {
        host.drop(visitor, send);
        if (!host.known(visitor)) visitorIp.delete(visitor);
      }
    });
    ws.on('error', () => ws.terminate());
  }

  // The world's clock: real time between the ticks, at most `MAX_STEPS` steps a tick (host.ts).
  let last = performance.now();
  const tick = setInterval(() => {
    const t = performance.now();
    host.advance((t - last) / 1000);
    last = t;
    for (const v of [...visitorIp.keys()]) if (!host.known(v)) visitorIp.delete(v);
  }, config.tickMs ?? 20);
  const ping = setInterval(() => {
    for (const ws of sockets) {
      const s = ws as WebSocket & { isAlive?: () => boolean };
      if (s.isAlive && !s.isAlive()) ws.terminate();
      else ws.ping();
    }
    connects.prune();
    proposals.prune();
    pairs.prune();
    joins.prune();
  }, config.pingMs ?? 10_000);

  return new Promise((resolve) => {
    server.listen(config.port, config.hostname, () => {
      const port = (server.address() as AddressInfo).port;
      log(`lyssnar på ${config.hostname}:${port}${config.path}`);
      resolve({
        port,
        host,
        dropConnections() {
          for (const ws of sockets) ws.terminate();
        },
        close() {
          clearInterval(tick);
          clearInterval(ping);
          for (const ws of sockets) ws.terminate();
          wss.close();
          return new Promise<void>((done) => server.close(() => done()));
        },
      });
    });
  });
}
