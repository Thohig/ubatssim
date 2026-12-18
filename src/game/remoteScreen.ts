/**
 * A shared screen's connection to the world (docs/multiplayer.md, "Delad skärm"): it says `screen` instead of
 * `hello`, shows a code for each free place, and gets each paired boat's snapshots, log lines and view, marked with the
 * boat's place. Each place has its own `RemoteSession`, made from the place's first snapshot with a boat, as
 * `RemoteGame` makes the player's. The screen sends no orders. No DOM beyond the WebSocket, which the tests replace.
 */
import { RemoteSession } from '../net/mirror';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage, type Slot, type ViewInfo, type WorldInfo } from '../net/protocol';
import { NO_SERVER, type Connect, type WebSocketLike } from './remoteGame';

/** One place on the screen. */
export interface ScreenPlace {
  /** The player's boat name, or null while no phone is paired here. */
  name: string | null;
  /** The boat to show, from its first snapshot; null without a boat (none yet, lost and gone, left the world). */
  session: RemoteSession | null;
  /** The player's view, as the phone last said it. */
  view: ViewInfo | null;
}

export interface ScreenHandlers {
  /** New codes for the phones, by place ('' for a place with a player). */
  code(codes: readonly [string, string]): void;
  /** A place got or lost a player or a boat. */
  place(slot: Slot): void;
  /** A place's view changed. */
  view(slot: Slot): void;
  /** The server cannot be reached, or refused the screen. */
  failed(text: string): void;
  /** The connection dropped and is being made again (true; the phones pair again with the new code), or is back. */
  reconnecting(on: boolean): void;
}

type Entries = Extract<ServerMessage, { type: 'log' }>['entries'];

/** How long the screen tries to come back after a dropped connection [ms]. */
const RECONNECT_FOR = 55_000;
const RECONNECT_EVERY = 2_000;

export class RemoteScreen {
  info: WorldInfo | null = null;
  /** Each place's code for the phones ('' for a place with a player). */
  codes: [string, string] = ['', ''];
  readonly places: [ScreenPlace, ScreenPlace] = [
    { name: null, session: null, view: null },
    { name: null, session: null, view: null },
  ];
  private ws: WebSocketLike | null = null;
  /** Places waiting for their boat's first snapshot. */
  private readonly waiting = [false, false];
  /** A place's log lines that came before its first snapshot. */
  private readonly early: [Entries, Entries] = [[], []];
  /** The server has answered once (else a drop means it is not there). */
  answered = false;
  private closed = false;
  private droppedAt: number | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly url: string,
    private readonly h: ScreenHandlers,
    private readonly connect: Connect = (u) => new WebSocket(u) as unknown as WebSocketLike,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {
    this.open();
  }

  /** The connection closed for good (the page leaves the screen). */
  close(): void {
    this.closed = true;
    if (this.retry) clearTimeout(this.retry);
    this.ws?.close();
    this.ws = null;
  }

  /** Every frame: each boat's drawn state between its snapshots. */
  frame(): void {
    const t = this.now();
    for (const p of this.places) p.session?.frame(t);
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
    ws.onopen = () => ws.send(JSON.stringify({ type: 'screen', version: PROTOCOL_VERSION } satisfies ClientMessage));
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

  /** The connection is gone: the server forgot the screen and its places. Try again for a while. */
  private dropped(): void {
    this.ws = null;
    if (this.closed) return;
    if (!this.answered) {
      this.closed = true;
      this.h.failed(NO_SERVER);
      return;
    }
    const t = this.now() * 1000;
    if (this.droppedAt === null) {
      this.droppedAt = t;
      this.h.reconnecting(true);
      for (const slot of [0, 1] as const) this.clear(slot);
    }
    if (t - this.droppedAt > RECONNECT_FOR) {
      this.closed = true;
      this.h.failed(NO_SERVER);
      return;
    }
    this.retry = setTimeout(() => this.open(), RECONNECT_EVERY);
  }

  /** A place with no one in it. */
  private clear(slot: Slot): void {
    const p = this.places[slot];
    p.name = null;
    p.session = null;
    p.view = null;
    this.waiting[slot] = false;
    this.early[slot] = [];
    this.h.place(slot);
  }

  private receive(m: ServerMessage): void {
    switch (m.type) {
      case 'screenCode':
        if (!this.answered || this.droppedAt !== null) {
          this.answered = true;
          if (this.droppedAt !== null) {
            this.droppedAt = null;
            this.h.reconnecting(false);
          }
        }
        this.codes = m.codes;
        this.h.code(m.codes);
        return;
      case 'world': {
        const generation = this.info?.generation;
        this.info = m;
        for (const slot of [0, 1] as const) {
          const s = this.places[slot].session;
          if (!s) continue;
          // A new environment: new boats, made again from the next snapshots.
          if (m.generation !== generation) this.waiting[slot] = true;
          else s.setVessels(m);
        }
        return;
      }
      case 'screenBoat': {
        if (m.name === null) {
          this.clear(m.slot);
          return;
        }
        const p = this.places[m.slot];
        p.name = m.name;
        p.session = null;
        this.waiting[m.slot] = m.boat;
        this.early[m.slot] = [];
        this.h.place(m.slot);
        return;
      }
      case 'snap': {
        if (m.slot === undefined) return;
        const slot = m.slot;
        const p = this.places[slot];
        if (this.waiting[slot] && m.own && this.info) {
          this.waiting[slot] = false;
          // The screen sends nothing: the orders and the expert mode are the phone's.
          const s = new RemoteSession(this.info, () => {}, () => {});
          s.receive(m, this.now());
          s.frame(this.now());
          p.session = s;
          s.ctrl.receiveLog(this.early[slot].splice(0));
          this.h.place(slot);
          return;
        }
        p.session?.receive(m, this.now());
        return;
      }
      case 'log': {
        if (m.slot === undefined) return;
        const s = this.places[m.slot].session;
        if (this.waiting[m.slot] || !s) this.early[m.slot].push(...m.entries);
        else s.ctrl.receiveLog(m.entries);
        return;
      }
      case 'view':
        this.places[m.slot].view = m.view;
        this.h.view(m.slot);
        return;
      case 'error':
        // Refused (another protocol version, too many screens from the address): give up with the reason.
        this.close();
        this.h.failed(m.text);
        return;
      default:
        return;
    }
  }
}
