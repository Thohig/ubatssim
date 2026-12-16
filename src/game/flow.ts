/**
 * The game's states and the allowed transitions between them.
 *
 *   menu ──Till sjöss──▶ connecting ──the boat is ready──▶ playing ◀──resume── paused
 *     ▲                     │                                 │  └──menu──────────▲
 *     ├─────cancel, full────┘                                 └──boat lost──▶ ended ──join again──▶ playing
 *     └──── leave the world (from paused or ended), or the server is gone (from any)
 *
 * The world goes on in `paused`: it is the menu over the game, not a pause. `paused` also shows the introduction
 * to the crew and the controls before the first game, so a start may go connecting → paused.
 */
export type GameState = 'menu' | 'connecting' | 'playing' | 'paused' | 'ended';

const ALLOWED: Record<GameState, readonly GameState[]> = {
  menu: ['menu', 'connecting', 'playing', 'paused'],
  connecting: ['playing', 'paused', 'menu'],
  playing: ['paused', 'ended', 'playing', 'menu'],
  paused: ['playing', 'paused', 'menu', 'ended'],
  ended: ['menu', 'playing', 'paused'],
};

export class GameFlow {
  private s: GameState = 'menu';
  private listeners: ((s: GameState) => void)[] = [];

  get state(): GameState {
    return this.s;
  }

  /** The demo behind the start page runs (the shared world never stops). */
  get simRunning(): boolean {
    return this.s !== 'paused';
  }

  /** A game is shown (HUD visible). */
  get inGame(): boolean {
    return this.s !== 'menu' && this.s !== 'connecting';
  }

  canGo(to: GameState): boolean {
    return ALLOWED[this.s].includes(to);
  }

  /** Changes state if the transition is allowed; returns false (and changes nothing) otherwise. */
  go(to: GameState): boolean {
    if (!this.canGo(to)) return false;
    this.s = to;
    for (const fn of this.listeners) fn(to);
    return true;
  }

  onChange(fn: (s: GameState) => void): void {
    this.listeners.push(fn);
  }
}
