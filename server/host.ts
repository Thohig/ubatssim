// The shared world on the server, without the network: who is connected, their boats, the reconnection within a
// minute, the acknowledgements, a lost boat, and what each is sent. `server/app.ts` puts WebSocket around it; the
// tests drive it directly with made-up clients.
import type { LogEntry } from '../src/control/controller';
import { BOAT_LOST, HULL_COLLAPSED } from '../src/control/plantWatch';
import { SharedWorld, type Environment, type Player } from '../src/control/sharedWorld';
import type { Controller } from '../src/control/controller';
import { MANOEUVRE_SYSTEMS } from '../src/control/crew';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '../src/net/protocol';
import { snapshotFor, worldInfo } from '../src/net/snapshot';
import { DT } from '../src/sim/simulation';
import { randomBoatName } from './names';

export interface HostConfig {
  env: Environment;
  /** Wall clock [ms], for the reconnection (the world's own time is the simulation's). */
  now?: () => number;
  /** How long a dropped player's boat waits for them [ms]. */
  reconnectMs?: number;
  /** A reconnection key, hard to guess. */
  newKey: () => string;
  /** A boat's name that no one has (`randomBoatName` unless a test gives its own). */
  newName?: (taken: ReadonlySet<string>) => string;
  /** Players at most (`SHARED.maxPlayers`; more only for the end-to-end tests). */
  maxPlayers?: number;
  /** Bots while someone plays and there is room (`SharedOptions.bots`). */
  bots?: number;
}

/** Steps between two snapshots: ten a second. */
export const SNAP_STEPS = 10;
/** How long a lost boat stays in the world, going down, before it is taken away [s, world time]. */
export const LOST_STAYS = 30;
/** Steps the server catches up at most in one call (a slow machine makes the world go slower, not jump). */
const MAX_STEPS = 25;

export const OLD_PAGE = 'Sidan är äldre än servern. Ladda om sidan.';
export const NEW_PAGE = 'Servern är äldre än sidan. Försök igen om en stund.';
const LOST_TEXT: Record<string, string> = {
  [HULL_COLLAPSED]: 'Skrovet kollapsade under krossdjupet.',
  [BOAT_LOST]: 'Ubåten tog in mer vatten än huvudballasten kan bära upp och sjönk.',
};

/** Expert mode on or off, as `GameSession.setExpert`: off, the crew takes the manoeuvre back with ordinary orders. */
function setExpert(c: Controller, on: boolean): void {
  c.options.expert = on;
  if (on) return;
  for (const s of MANOEUVRE_SYSTEMS) if (!c.duty(s)) c.submit({ kind: 'crew', system: s, crew: true }, 'assist');
}

/** One person: their name and key for the whole visit, the connection when there is one, and the boat. */
interface Visitor {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  send: ((msg: ServerMessage) => void) | null;
  /** Closes the current connection (when another connection comes with the key), or null. */
  close: (() => void) | null;
  /** When the connection dropped [ms], or null while connected. */
  droppedAt: number | null;
  player: Player | null;
  /** Log lines not sent yet. */
  log: (LogEntry & { seq?: number })[];
  /** The orders' `seq` waiting for their acknowledgement, in order. */
  seqs: number[];
  /** The world time the boat was lost, or null. */
  lostAt: number | null;
  /** Why the boat was lost, until the player has been told. */
  lostText: string | null;
  /** Why the boat was lost, once told, until the player joins again (sent again if the connection it went to was stale). */
  lostSaid: string | null;
  /** What was last sent of the vote (sent again only when it changes). */
  voteSent: string;
}

/** What the server does with a connection: the visitor, or why it was refused (the connection then closes). */
export type Hello = { ok: true; visitor: string } | { ok: false; text: string };

export class WorldHost {
  readonly world: SharedWorld;
  private readonly visitors = new Map<string, Visitor>();
  private readonly now: () => number;
  private readonly reconnectMs: number;
  private nextId = 1;
  private steps = 0;
  private acc = 0;
  /** What the world's ships were at the last `world` message: a new one, or one gone, sends it again. */
  private vesselsSent: readonly unknown[] = [];
  private generationSent = 0;

  constructor(private readonly config: HostConfig) {
    // The bots' names and the visitors' are drawn from the same: none has another's.
    const draw = config.newName ?? randomBoatName;
    this.world = new SharedWorld(config.env, {
      maxPlayers: config.maxPlayers,
      bots: config.bots,
      botName: (taken) => draw(new Set([...taken, ...[...this.visitors.values()].map((v) => v.name)])),
    });
    this.now = config.now ?? Date.now;
    this.reconnectMs = config.reconnectMs ?? 60_000;
    this.generationSent = this.world.generation;
    this.vesselsSent = this.world.world.vessels.slice();
  }

  /** Players' boats in the world (with a dropped player's waiting, without the bots): the health's `"rum"`, 0 when nobody plays. */
  get boats(): number {
    return this.world.humans.length;
  }

  /** The visitor has a boat in the world. */
  hasBoat(id: string): boolean {
    return this.visitors.get(id)?.player != null;
  }

  /** The visitor is still known (connected, or its boat waiting for it). */
  known(id: string): boolean {
    return this.visitors.has(id);
  }

  /** Connected visitors. */
  get connections(): number {
    let n = 0;
    for (const v of this.visitors.values()) if (v.send) n++;
    return n;
  }

  /**
   * A new connection's `hello`: a new visitor with a name and a key, or the one the key belongs to coming back
   * (within `reconnectMs`, its boat still in the world). The key is secret, so it also takes over from a
   * connection the server still holds (a page that changed network comes back before the old socket is found
   * dead): `close` of the old one is called. Refused for another protocol version.
   */
  hello(version: number, key: string | undefined, send: (msg: ServerMessage) => void, close?: () => void): Hello {
    if (version < PROTOCOL_VERSION) return { ok: false, text: OLD_PAGE };
    if (version > PROTOCOL_VERSION) return { ok: false, text: NEW_PAGE };
    const back = key !== undefined ? [...this.visitors.values()].find((v) => v.key === key) : undefined;
    if (back) {
      const old = back.close;
      // The connection is still held: what went to it lately may never have arrived (a dead socket not yet found).
      const stale = back.send !== null;
      back.send = send;
      back.close = close ?? null;
      back.droppedAt = null;
      old?.();
      send({ type: 'welcome', version: PROTOCOL_VERSION, name: back.name, key: back.key });
      send(this.worldFor(back));
      // A lost boat is not given back: the player is told (if not yet) and can join again.
      if (back.player && back.lostAt === null) send({ type: 'joined', name: back.name });
      back.voteSent = '';
      this.sendVote(back);
      if (stale && back.lostText === null && back.lostSaid !== null && (back.lostAt !== null || !back.player)) back.lostText = back.lostSaid;
      this.tellLost(back);
      return { ok: true, visitor: back.id };
    }
    const taken = new Set([...[...this.visitors.values()].map((v) => v.name), ...this.world.players.map((p) => p.name)]);
    const name = (this.config.newName ?? randomBoatName)(taken);
    const v: Visitor = { id: `v${this.nextId++}`, key: this.config.newKey(), name, send, close: close ?? null, droppedAt: null, player: null, log: [], seqs: [], lostAt: null, lostText: null, lostSaid: null, voteSent: '' };
    this.visitors.set(v.id, v);
    send({ type: 'welcome', version: PROTOCOL_VERSION, name, key: v.key });
    send(this.worldFor(v));
    this.sendVote(v);
    return { ok: true, visitor: v.id };
  }

  /** A message from a visitor, checked by `parseClientMessage` (a second `hello` is ignored). */
  receive(id: string, msg: ClientMessage): void {
    const v = this.visitors.get(id);
    if (!v?.send) return;
    switch (msg.type) {
      case 'join':
        return this.join(v);
      case 'leave':
        if (v.player) this.leaveWorld(v);
        return;
      case 'order':
        if (!v.player || v.lostAt !== null) return;
        v.seqs.push(msg.seq);
        v.player.ctrl.submit(msg.order, 'touch');
        return;
      case 'propose': {
        const refused = this.world.propose(v.id, msg.env);
        if (refused) v.send({ type: 'error', text: refused });
        this.flush();
        return;
      }
      case 'answer':
        this.world.answer(v.id, msg.yes);
        this.flush();
        return;
      case 'expert':
        if (v.player) setExpert(v.player.ctrl, msg.on);
        return;
      case 'hello':
        return;
    }
  }

  /**
   * The connection dropped: the boat waits `reconnectMs` with the crew on it. A visitor without a boat goes at once.
   * With `send`, only that connection's drop counts (a connection taken over by the key closes later).
   */
  drop(id: string, send?: (msg: ServerMessage) => void): void {
    const v = this.visitors.get(id);
    if (!v || (send !== undefined && v.send !== send)) return;
    v.send = null;
    v.close = null;
    if (!v.player) {
      this.visitors.delete(id);
      return;
    }
    v.droppedAt = this.now();
  }

  /**
   * Real time goes on by `elapsed` seconds: the world steps at 100 Hz (at most `MAX_STEPS` at a time), the
   * snapshots go out every `SNAP_STEPS`, and a player gone longer than `reconnectMs` loses the boat.
   */
  advance(elapsed: number): number {
    this.expire();
    if (this.world.players.length === 0) {
      this.acc = 0;
      return 0;
    }
    this.acc += Math.min(elapsed, MAX_STEPS * DT);
    let n = 0;
    while (this.acc >= DT - 1e-9 && n < MAX_STEPS) {
      this.step();
      this.acc -= DT;
      n++;
    }
    return n;
  }

  /** One step of the world, and a snapshot every `SNAP_STEPS`. */
  step(): void {
    this.world.step();
    this.steps++;
    if (this.world.generation !== this.generationSent) this.changed();
    this.watchLost();
    if (this.steps % SNAP_STEPS === 0) this.flush();
  }

  /** Sends what has gathered: the ships when they changed, the log lines, the vote and the snapshots. */
  flush(): void {
    const vessels = this.world.world.vessels;
    if (vessels.length !== this.vesselsSent.length || vessels.some((x, i) => x !== this.vesselsSent[i])) {
      this.vesselsSent = vessels.slice();
      for (const v of this.visitors.values()) v.send?.(this.worldFor(v));
    }
    for (const v of this.visitors.values()) {
      if (!v.send) continue;
      if (v.log.length) v.send({ type: 'log', entries: v.log.splice(0) });
      this.sendVote(v);
      v.send(snapshotFor(this.world, v.lostAt === null ? v.player : null));
    }
  }

  private join(v: Visitor): void {
    if (v.player && v.lostAt === null) return;
    // A lost boat still going down gives way at once: 'Gå med igen' comes within `LOST_STAYS`.
    if (v.player) this.leaveWorld(v);
    const p = this.world.join(v.id, v.name);
    if (!p) {
      v.send?.({ type: 'full' });
      return;
    }
    v.player = p;
    v.lostAt = null;
    v.lostText = null;
    v.lostSaid = null;
    v.log = [];
    v.seqs = [];
    this.listen(v);
    v.send?.({ type: 'joined', name: v.name });
    this.sendWorldToAll();
  }

  /** The boat goes out of the world (the visitor stays connected and can join again). */
  private leaveWorld(v: Visitor): void {
    this.world.leave(v.id);
    v.player = null;
    v.lostAt = null;
    v.lostText = null;
    v.lostSaid = null;
    v.seqs = [];
    this.sendWorldToAll();
  }

  /** The player's log lines gather for the next `log` message; an order's line takes its `seq`. */
  private listen(v: Visitor): void {
    const p = v.player!;
    const ctrl = p.ctrl;
    // What the new boat logged before it was listened to: the start, "Ny miljö".
    v.log.push(...ctrl.log.map((e) => ({ ...e })));
    ctrl.onLog((e) => {
      if (v.player?.ctrl !== ctrl) return;
      const entry: LogEntry & { seq?: number } = { ...e };
      // Every order gives exactly one line with its source: the acknowledgement or why it was refused.
      if (e.source === 'touch') {
        const seq = v.seqs.shift();
        if (seq !== undefined) entry.seq = seq;
      }
      v.log.push(entry);
      const lost = LOST_TEXT[e.text];
      if (lost && v.lostAt === null) {
        v.lostAt = this.world.t;
        v.lostText = lost;
      }
    });
  }

  /** A changed environment: new boats and crews for everyone, and the new world's facts. */
  private changed(): void {
    this.generationSent = this.world.generation;
    this.vesselsSent = this.world.world.vessels.slice();
    for (const v of this.visitors.values()) {
      if (!v.player) continue;
      v.seqs = [];
      v.lostAt = null;
      v.lostText = null;
      v.lostSaid = null;
      this.listen(v);
    }
    this.sendWorldToAll();
  }

  /** A lost boat: the player is told at once, and the boat goes down for `LOST_STAYS` s before it is taken away. */
  private watchLost(): void {
    for (const v of this.visitors.values()) {
      if (v.lostAt === null || !v.player) continue;
      this.tellLost(v);
      if (this.world.t - v.lostAt >= LOST_STAYS) {
        this.world.leave(v.id);
        v.player = null;
        v.lostAt = null;
        // A player who has not been told yet (dropped) is told when they come back with the key.
        this.sendWorldToAll();
      }
    }
  }

  /** Tells the player why the boat was lost, once, when connected (else when they come back). */
  private tellLost(v: Visitor): void {
    if (v.lostText === null || !v.send) return;
    if (v.log.length) v.send({ type: 'log', entries: v.log.splice(0) });
    v.send({ type: 'lost', text: v.lostText });
    v.lostSaid = v.lostText;
    v.lostText = null;
  }

  /** Players gone longer than `reconnectMs` lose their boats. */
  private expire(): void {
    const t = this.now();
    for (const v of [...this.visitors.values()]) {
      if (v.droppedAt === null || t - v.droppedAt < this.reconnectMs) continue;
      if (v.player) this.world.leave(v.id);
      this.visitors.delete(v.id);
      this.sendWorldToAll();
    }
  }

  private worldFor(v: Visitor): ServerMessage {
    return worldInfo(this.world, v.player);
  }

  private sendWorldToAll(): void {
    for (const v of this.visitors.values()) v.send?.(this.worldFor(v));
  }

  private sendVote(v: Visitor): void {
    if (!v.send) return;
    const vote = this.world.vote;
    const by = vote ? this.visitors.get(vote.by)?.name ?? '' : '';
    const msg: ServerMessage = {
      type: 'vote',
      vote: vote
        ? { by, env: vote.env, yes: vote.yes.length, no: vote.no.length, endsAt: vote.endsAt, changeAt: vote.changeAt, youAnswered: vote.yes.includes(v.id) || vote.no.includes(v.id) }
        : null,
    };
    const text = JSON.stringify(msg);
    if (text === v.voteSent) return;
    v.voteSent = text;
    v.send(msg);
  }
}
