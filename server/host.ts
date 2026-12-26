// The shared world on the server, without the network: who is connected, their boats, the reconnection within a
// minute, the acknowledgements, a lost boat, and what each is sent. `server/app.ts` puts WebSocket around it; the
// tests drive it directly with made-up clients.
import { T } from '../src/i18n/mark';
import type { LogEntry } from '../src/control/controller';
import { BOAT_LOST, HULL_COLLAPSED } from '../src/control/plantWatch';
import { SharedWorld, type Environment, type Player } from '../src/control/sharedWorld';
import type { Controller } from '../src/control/controller';
import { MANOEUVRE_SYSTEMS } from '../src/control/crew';
import { CODE_CHARS, CODE_LENGTH, PROTOCOL_VERSION, type ClientMessage, type ServerMessage, type Slot } from '../src/net/protocol';
import { snapshotFor, worldInfo } from '../src/net/snapshot';
import { randomInt } from 'node:crypto';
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
  /** A shared screen's code (random letters and digits unless a test gives its own). */
  newCode?: () => string;
}

/** Boats on one shared screen. */
export const SCREEN_SLOTS = 2;

export const NO_SCREEN = T`Ingen ledig plats på en delad skärm har den koden. Skanna koden i en ledig halva igen.`;
export const PAIR_NO_BOAT = T`Gå till sjöss innan ubåten kopplas till skärmen.`;

/** Random code characters, hard to guess. */
function randomCode(): string {
  let c = '';
  for (let i = 0; i < CODE_LENGTH; i++) c += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return c;
}

/** A shared screen: a connection with no boat that is sent what up to two players' boats are sent. */
interface Screen {
  readonly id: string;
  readonly send: (msg: ServerMessage) => void;
  /** Each free place's code ('' while a player is there): a phone with it gets that place, from any network. */
  readonly codes: string[];
  /** The visitors shown, by place. */
  readonly slots: (string | null)[];
}

/** Steps between two snapshots: ten a second. */
export const SNAP_STEPS = 10;
/** How long a lost boat stays in the world, going down, before it is taken away [s, world time]. */
export const LOST_STAYS = 30;
/** The crew takes over what a player had by hand when the connection has been gone this long [ms]: a short gap is not noticed. */
export const CREW_AFTER = 2500;
export const CREW_TOOK_OVER = T`Besättningen tog över medan förbindelsen var bruten. Ta över igen när du vill.`;
/** Steps the server catches up at most in one call (a slow machine makes the world go slower, not jump). */
const MAX_STEPS = 25;

export const OLD_PAGE = T`Sidan är äldre än servern. Ladda om sidan.`;
export const NEW_PAGE = T`Servern är äldre än sidan. Försök igen om en stund.`;
const LOST_TEXT: Record<string, string> = {
  [HULL_COLLAPSED]: T`Skrovet kollapsade under krossdjupet.`,
  [BOAT_LOST]: T`Ubåten tog in mer vatten än huvudballasten kan bära upp och sjönk.`,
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
  /** The crew took over what the player had by hand while the connection was gone: said when they come back. */
  crewTook: boolean;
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
  /** The shared screen showing the boat, its place there and the code it came with, or null. */
  screen: { id: string; slot: Slot; code: string } | null;
  /** Log lines not yet sent to the shared screen. */
  screenLog: (LogEntry & { seq?: number })[];
  /** The shared screen closed while the connection was gone: said when the phone comes back. */
  unpairedAway: boolean;
}

/** What the server does with a shared screen's first message. */
export type ScreenHello = { ok: true; screen: string } | { ok: false; text: string };

/** What the server does with a connection: the visitor, or why it was refused (the connection then closes). */
export type Hello = { ok: true; visitor: string } | { ok: false; text: string };

export class WorldHost {
  readonly world: SharedWorld;
  private readonly visitors = new Map<string, Visitor>();
  private readonly screens = new Map<string, Screen>();
  private nextScreen = 1;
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
      if (back.player && back.lostAt === null) {
        send({ type: 'joined', name: back.name });
        if (back.crewTook) back.player.ctrl.addLog(CREW_TOOK_OVER, 'info');
      }
      back.crewTook = false;
      back.voteSent = '';
      this.sendVote(back);
      if (stale && back.lostText === null && back.lostSaid !== null && (back.lostAt !== null || !back.player)) back.lostText = back.lostSaid;
      this.tellLost(back);
      // The screen may have closed while the phone was away: it must not stay a control desk.
      if (back.screen) send({ type: 'paired', slot: back.screen.slot });
      else if (back.unpairedAway) send({ type: 'unpaired' });
      back.unpairedAway = false;
      return { ok: true, visitor: back.id };
    }
    const taken = new Set([...[...this.visitors.values()].map((v) => v.name), ...this.world.players.map((p) => p.name)]);
    const name = (this.config.newName ?? randomBoatName)(taken);
    const v: Visitor = { id: `v${this.nextId++}`, key: this.config.newKey(), name, send, close: close ?? null, droppedAt: null, crewTook: false, player: null, log: [], seqs: [], lostAt: null, lostText: null, lostSaid: null, voteSent: '', screen: null, screenLog: [], unpairedAway: false };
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
        this.tellVote();
        return;
      }
      case 'answer':
        this.world.answer(v.id, msg.yes);
        this.tellVote();
        return;
      case 'expert':
        if (v.player) setExpert(v.player.ctrl, msg.on);
        return;
      case 'view': {
        const s = v.screen && this.screens.get(v.screen.id);
        if (s && v.screen) s.send({ type: 'view', slot: v.screen.slot, view: msg.view });
        return;
      }
      case 'unpair':
        this.unpair(v, true);
        return;
      case 'hello':
      case 'screen':
      case 'pair':
        // `pair` needs the address: `pair()`, from server/app.ts.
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
      this.unpair(v, false);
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
    this.handOver();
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

  /** The courses' best times as last sent (`SharedWorld.bestVersion`). */
  private bestSent = 0;

  /** One step of the world, and a snapshot every `SNAP_STEPS`. */
  step(): void {
    this.world.step();
    this.steps++;
    if (this.world.generation !== this.generationSent) this.changed();
    if (this.world.bestVersion !== this.bestSent) {
      this.bestSent = this.world.bestVersion;
      this.sendWorldToAll();
    }
    this.watchLost();
    if (this.steps % SNAP_STEPS === 0) this.flush();
  }

  /** The vote and the log lines about it, at once. Not the snapshots: a visitor answering in a loop made everyone's picture stutter. */
  private tellVote(): void {
    for (const v of this.visitors.values()) {
      if (!v.send) continue;
      if (v.log.length) v.send({ type: 'log', entries: v.log.splice(0) });
      this.sendVote(v);
    }
  }

  /** Sends what has gathered: the ships when they changed, the log lines, the vote and the snapshots. */
  flush(): void {
    const vessels = this.world.world.vessels;
    if (vessels.length !== this.vesselsSent.length || vessels.some((x, i) => x !== this.vesselsSent[i])) {
      this.vesselsSent = vessels.slice();
      this.sendWorldToAll();
    }
    for (const v of this.visitors.values()) {
      if (!v.send) continue;
      if (v.log.length) v.send({ type: 'log', entries: v.log.splice(0) });
      this.sendVote(v);
      v.send(snapshotFor(this.world, v.lostAt === null ? v.player : null));
    }
    for (const s of this.screens.values()) this.flushScreen(s);
  }

  // ------------------------------------------------------------ shared screens

  /** Shared screens connected. */
  get screenCount(): number {
    return this.screens.size;
  }

  /**
   * A shared screen connects: it gets a code for each place and the world's facts. It is no player: not in
   * `boats`, not in the world's places, and it sends no orders.
   */
  openScreen(version: number, send: (msg: ServerMessage) => void): ScreenHello {
    if (version < PROTOCOL_VERSION) return { ok: false, text: OLD_PAGE };
    if (version > PROTOCOL_VERSION) return { ok: false, text: NEW_PAGE };
    const s: Screen = { id: `s${this.nextScreen++}`, send, codes: Array<string>(SCREEN_SLOTS).fill(''), slots: Array<string | null>(SCREEN_SLOTS).fill(null) };
    for (let i = 0; i < SCREEN_SLOTS; i++) s.codes[i] = this.newCode();
    this.screens.set(s.id, s);
    send(worldInfo(this.world, null));
    this.sendCodes(s);
    return { ok: true, screen: s.id };
  }

  /** The screen's connection closed: the phones are told, and their boats go on as before. */
  closeScreen(id: string): void {
    const s = this.screens.get(id);
    if (!s) return;
    this.screens.delete(id);
    for (const vid of s.slots) {
      const v = vid ? this.visitors.get(vid) : undefined;
      if (!v) continue;
      v.screen = null;
      v.screenLog = [];
      if (v.send) v.send({ type: 'unpaired' });
      else v.unpairedAway = true;
    }
  }

  /**
   * A player's boat to the place on a shared screen whose code is `code`. Null when it is paired, else why not
   * (also sent to the visitor).
   */
  pair(id: string, code: string): string | null {
    const v = this.visitors.get(id);
    if (!v?.send) return null;
    const refuse = (text: string) => {
      v.send?.({ type: 'error', text });
      return text;
    };
    if (!v.player) return refuse(PAIR_NO_BOAT);
    if (v.screen?.code === code) {
      // The same phone again with the same code (a new boat, the page asked once more): it keeps its place.
      v.send({ type: 'paired', slot: v.screen.slot });
      return null;
    }
    const s = [...this.screens.values()].find((x) => x.codes.includes(code));
    if (!s) return refuse(NO_SCREEN);
    const slot = s.codes.indexOf(code) as Slot;
    this.unpair(v, false);
    s.slots[slot] = v.id;
    s.codes[slot] = '';
    v.screen = { id: s.id, slot, code };
    // The lines so far, so that the screen's half starts with the boat's recent log.
    v.screenLog = v.player.ctrl.log.slice(-2).map((e) => ({ ...e }));
    v.send({ type: 'paired', slot });
    this.sendBoat(s, slot);
    this.sendCodes(s);
    return null;
  }

  /** The visitor's boat off its screen (`tell`: the phone asked, and is told it is done). */
  private unpair(v: Visitor, tell: boolean): void {
    const at = v.screen;
    if (!at) return;
    v.screen = null;
    v.screenLog = [];
    if (tell) v.send?.({ type: 'unpaired' });
    const s = this.screens.get(at.id);
    if (!s) return;
    s.slots[at.slot] = null;
    // A new code for the free place: the old one may have been seen by anyone.
    s.codes[at.slot] = this.newCode();
    s.send({ type: 'screenBoat', slot: at.slot, name: null, boat: false });
    this.sendCodes(s);
  }

  private newCode(): string {
    const taken = new Set([...this.screens.values()].flatMap((s) => s.codes));
    const make = this.config.newCode ?? randomCode;
    for (;;) {
      const c = make();
      if (c && !taken.has(c)) return c;
    }
  }

  private sendCodes(s: Screen): void {
    s.send({ type: 'screenCode', codes: [s.codes[0] ?? '', s.codes[1] ?? ''] });
  }

  /** Tells a screen who is in a place and whether that player has a boat now. */
  private sendBoat(s: Screen, slot: Slot): void {
    const id = s.slots[slot];
    const v = id ? this.visitors.get(id) : undefined;
    s.send({ type: 'screenBoat', slot, name: v?.name ?? null, boat: !!v?.player });
  }

  /** What has gathered for a screen: each place's log lines and snapshot, exactly as the player's own. */
  private flushScreen(s: Screen): void {
    s.slots.forEach((id, slot) => {
      const v = id ? this.visitors.get(id) : undefined;
      if (!v?.player) return;
      if (v.screenLog.length) s.send({ type: 'log', entries: v.screenLog.splice(0), slot: slot as Slot });
      s.send({ ...snapshotFor(this.world, v.lostAt === null ? v.player : null), slot: slot as Slot });
    });
  }

  /** A screen's place changed boat (joined, left, a new environment): the screen makes the place again. */
  private boatChanged(v: Visitor): void {
    const at = v.screen;
    const s = at && this.screens.get(at.id);
    if (s && at) {
      v.screenLog = [];
      this.sendBoat(s, at.slot);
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
    this.boatChanged(v);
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
    this.boatChanged(v);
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
      if (v.screen) v.screenLog.push(entry);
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
      v.crewTook = false;
      v.lostAt = null;
      v.lostText = null;
      v.lostSaid = null;
      this.listen(v);
      this.boatChanged(v);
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
        this.boatChanged(v);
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

  /** The crew takes every system the player had by hand, `CREW_AFTER` ms after the connection dropped. */
  private handOver(): void {
    const t = this.now();
    for (const v of this.visitors.values()) {
      if (v.droppedAt === null || v.crewTook || !v.player || v.lostAt !== null || t - v.droppedAt < CREW_AFTER) continue;
      const c = v.player.ctrl;
      if (Object.values(c.pendingDuties()).every(Boolean)) continue;
      c.submit({ kind: 'crew', system: 'all', crew: true }, 'assist');
      v.crewTook = true;
    }
  }

  /** Players gone longer than `reconnectMs` lose their boats. */
  private expire(): void {
    const t = this.now();
    for (const v of [...this.visitors.values()]) {
      if (v.droppedAt === null || t - v.droppedAt < this.reconnectMs) continue;
      if (v.player) this.world.leave(v.id);
      this.unpair(v, false);
      this.visitors.delete(v.id);
      this.sendWorldToAll();
    }
  }

  private worldFor(v: Visitor): ServerMessage {
    return worldInfo(this.world, v.player);
  }

  private sendWorldToAll(): void {
    for (const v of this.visitors.values()) v.send?.(this.worldFor(v));
    if (this.screens.size) {
      const info = worldInfo(this.world, null);
      for (const s of this.screens.values()) s.send(info);
    }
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
