/**
 * The page's connection to the shared world: `hello`, joining, the snapshots into a `RemoteSession`, the log, the
 * vote, a lost boat, and connecting again with the key when the connection drops (the boat waits a minute on the
 * server). No DOM beyond the WebSocket, which the tests replace.
 */
import type { Environment } from '../control/sharedWorld';
import { T } from '../i18n/mark';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage, type Slot, type ViewInfo, type WorldInfo } from '../net/protocol';
import { RemoteSession } from '../net/mirror';

/** The vote as the menu shows it. */
export type VoteInfo = Extract<ServerMessage, { type: 'vote' }>['vote'];

export interface RemoteHandlers {
  /** The boat's first snapshot came: a new session to show (on joining, and after a change of environment). */
  ready(s: RemoteSession): void;
  /** The world has its four players. */
  full(): void;
  /** The boat was lost, and why. */
  lost(text: string): void;
  /** The players, the environment or the vote changed (for the menu). */
  changed(): void;
  /** The server cannot be reached, or refused the page (the text says why). */
  failed(text: string): void;
  /** The connection dropped and is being made again (true), or is back (false). */
  reconnecting(on: boolean): void;
  /** The boat is on a shared screen (the phone becomes its control desk), or no longer is. */
  paired?(slot: Slot | null): void;
  /** The server would not put the boat on the shared screen (the text says why). */
  pairFailed?(text: string): void;
}

/** What opens a connection; the tests give their own. */
export type Connect = (url: string) => WebSocketLike;

/** The part of a WebSocket that is used. */
export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
}

export const NO_SERVER: string = T`Servern svarar inte. Försök igen om en stund.`;
/** How long the page tries to come back after a dropped connection [ms] (the server keeps the boat a minute). */
const RECONNECT_FOR = 55_000;
const RECONNECT_EVERY = 2_000;
const OPEN = 1;

export class RemoteGame {
  name = '';
  info: WorldInfo | null = null;
  vote: VoteInfo = null;
  session: RemoteSession | null = null;
  private ws: WebSocketLike | null = null;
  private key: string | undefined;
  /** Joined, waiting for the boat's first snapshot. */
  private waiting = false;
  /** The new boat's log lines that came before its first snapshot (the start, "Ny miljö"). */
  private early: Extract<ServerMessage, { type: 'log' }>['entries'] = [];
  private joined = false;
  /** The boat was lost and the player has not asked for a new one: a reconnect must not take one for them. */
  private lostBoat = false;
  /** A `join` was sent and neither `joined` nor `full` has come: an error now is the server refusing the boat. */
  private joining = false;
  private closed = false;
  private droppedAt: number | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  /** The shared screen's code to pair with when the boat is ready (`?skarm=`), or null. */
  private screenCode: string | null = null;
  /** A `pair` is out and not yet answered: an error now is its answer. */
  private pairing = false;
  /** The place on a shared screen, or null. */
  screenSlot: Slot | null = null;

  constructor(
    private readonly url: string,
    private readonly h: RemoteHandlers,
    private readonly connect: Connect = (u) => new WebSocket(u) as unknown as WebSocketLike,
    private readonly now: () => number = () => performance.now() / 1000,
    /** The player's expert mode, sent when the boat is ready. */
    private expert = false,
  ) {
    this.open();
  }

  get players(): WorldInfo['players'] {
    return this.info?.players ?? [];
  }

  /** Into the world with a new boat (also after it was lost). */
  join(): void {
    this.lostBoat = false;
    this.joining = true;
    this.send({ type: 'join' });
  }

  propose(env: Environment): void {
    this.send({ type: 'propose', env });
  }

  answer(yes: boolean): void {
    this.send({ type: 'answer', yes });
  }

  /** The boat to the shared screen with this code: now if it is in the world, else when it is ready. */
  pair(code: string): void {
    this.screenCode = code;
    if (this.session) this.sendPair(code);
  }

  private sendPair(code: string): void {
    this.pairing = true;
    this.send({ type: 'pair', code });
  }

  /** The boat off the shared screen. */
  unpair(): void {
    this.screenCode = null;
    this.send({ type: 'unpair' });
  }

  /** The player's view, for the shared screen (sent only while paired). */
  sendView(view: ViewInfo): void {
    if (this.screenSlot !== null) this.send({ type: 'view', view });
  }

  setExpert(on: boolean): void {
    this.expert = on;
    if (this.session) this.session.setExpert(on);
  }

  /** Out of the world, and the connection closed. */
  leave(): void {
    this.closed = true;
    if (this.retry) clearTimeout(this.retry);
    this.send({ type: 'leave' });
    this.ws?.close();
    this.ws = null;
  }

  /** Every frame: the drawn state between the snapshots. */
  frame(): void {
    this.session?.frame(this.now());
  }

  private send(m: ClientMessage): void {
    if (this.ws?.readyState === OPEN) this.ws.send(JSON.stringify(m));
  }

  private open(): void {
    let ws: WebSocketLike;
    try {
      ws = this.connect(this.url);
    } catch {
      this.dropped();
      return;
    }
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'hello', version: PROTOCOL_VERSION, ...(this.key ? { key: this.key } : {}) } satisfies ClientMessage));
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      let m: ServerMessage;
      try {
        m = JSON.parse(ev.data) as ServerMessage;
      } catch {
        return;
      }
      this.receive(m);
    };
    ws.onclose = () => {
      if (this.ws === ws) this.dropped();
    };
    ws.onerror = () => {};
  }

  /** The connection is gone: try again with the key for a while, else give up. */
  private dropped(): void {
    this.ws = null;
    if (this.closed) return;
    // Never welcomed: the server is not there.
    if (!this.key) {
      this.closed = true;
      this.h.failed(NO_SERVER);
      return;
    }
    const t = this.now() * 1000;
    if (this.droppedAt === null) {
      this.droppedAt = t;
      this.h.reconnecting(true);
    }
    if (t - this.droppedAt > RECONNECT_FOR) {
      this.closed = true;
      this.h.failed(NO_SERVER);
      return;
    }
    this.retry = setTimeout(() => this.open(), RECONNECT_EVERY);
  }

  private receive(m: ServerMessage): void {
    switch (m.type) {
      case 'welcome': {
        const back = this.key === m.key;
        this.key = m.key;
        this.name = m.name;
        if (this.droppedAt !== null) {
          this.droppedAt = null;
          this.h.reconnecting(false);
        }
        // A new key after a drop: the boat is gone (the minute passed); the player joins with a new one.
        if (!back && this.joined) {
          this.joined = false;
          this.session = null;
          // The server let go of the place on the shared screen with the old boat: no control desk for a screen that shows its code again.
          if (this.screenSlot !== null) {
            this.screenSlot = null;
            this.screenCode = null;
            this.h.paired?.(null);
          }
          this.join();
        } else if (!this.joined && !this.lostBoat) this.join();
        return;
      }
      case 'world': {
        const generation = this.info?.generation;
        this.info = m;
        if (this.session && m.generation !== generation) {
          // A new environment: new boats; the session is made again from the next snapshot.
          this.waiting = true;
        } else if (this.session) this.session.setVessels(m);
        this.h.changed();
        return;
      }
      case 'joined':
        this.joining = false;
        this.joined = true;
        this.waiting = true;
        this.early = [];
        return;
      case 'snap': {
        if (this.waiting && m.own && this.info) {
          this.waiting = false;
          this.session = new RemoteSession(
            this.info,
            (seq, order) => this.send({ type: 'order', seq, order }),
            // Off, the server hands the manoeuvre back to the crew (server/host.ts).
            (on) => this.send({ type: 'expert', on }),
          );
          this.session.receive(m, this.now());
          this.session.frame(this.now());
          if (this.session.ctrl.options.expert !== this.expert) this.send({ type: 'expert', on: this.expert });
          this.h.ready(this.session);
          this.session.ctrl.receiveLog(this.early.splice(0));
          // A new boat (also after a lost one, or a new environment) keeps its place; the first one asks for it.
          if (this.screenCode && this.screenSlot === null) this.sendPair(this.screenCode);
          return;
        }
        this.session?.receive(m, this.now());
        return;
      }
      case 'log':
        if (this.waiting || !this.session) this.early.push(...m.entries);
        else this.session.ctrl.receiveLog(m.entries);
        return;
      case 'vote':
        this.vote = m.vote;
        this.h.changed();
        return;
      case 'lost':
        this.joined = false;
        this.lostBoat = true;
        this.h.lost(m.text);
        return;
      case 'full':
        this.joining = false;
        this.h.full();
        return;
      case 'paired':
        this.pairing = false;
        this.screenSlot = m.slot;
        this.h.paired?.(m.slot);
        return;
      case 'unpaired':
        this.screenSlot = null;
        // The screen went, or the phone asked: not asked again with the old code.
        this.screenCode = null;
        this.h.paired?.(null);
        return;
      case 'error':
        // Refused before there is a boat to show it on (e.g. two boats from the same address): the page gives up
        // with the reason, instead of waiting for a `joined` that never comes.
        if (this.session && !this.joining) {
          this.session.ctrl.addLog(m.text, 'error');
          if (this.pairing) {
            this.pairing = false;
            this.h.pairFailed?.(m.text);
          }
        }
        else {
          this.joining = false;
          this.leave();
          this.h.failed(m.text);
        }
        return;
    }
  }
}

/**
 * The server's address: built into the page (`VITE_UBATSSIM_SERVER`), else the local one for development. `?server=`
 * may point the page at another server, but only on this machine (the end-to-end tests).
 */
export function serverUrl(search: string, built: string | undefined): string {
  const local = 'ws://127.0.0.1:8801/ubatssim';
  const asked = new URLSearchParams(search).get('server');
  if (asked) {
    try {
      const u = new URL(asked);
      if ((u.protocol === 'ws:' || u.protocol === 'wss:') && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return u.href;
    } catch {
      // not an address: the default
    }
  }
  return built || local;
}
