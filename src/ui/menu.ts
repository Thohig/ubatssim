/**
 * Start menu, pause menu and the screen when the boat is lost, as a DOM overlay. The screens
 * are in menuScreens.ts; this class shows them, keeps the menu's own
 * choices (the proposal's area, light, sea state) and calls back into the game. It owns no
 * game state.
 */
import type { CrewSystem } from '../control/crew';
import type { Settings } from './settings';
import type { ConditionsId } from '../control/areas';
import type { SeaStateId } from '../sim/config/seaStates';
import type { AreaId } from '../sim/config/areas';
import { tr } from '../i18n/lang';
import { html, mount } from './dom';
import { ORDERS, SCREENS, type MenuState, type PauseInfo, type Screen, type WorldView } from './menuScreens';

export type { PauseInfo, WorldView } from './menuScreens';

export interface MenuHandlers {
  /** Into the shared world ("Till sjöss", and again after "full" or no connection). */
  toSea(): void;
  /** Propose a change of environment to the others. */
  propose(area: AreaId, conditions: ConditionsId, sea: SeaStateId): void;
  /** Yes or no to the proposal standing. */
  vote(yes: boolean): void;
  resume(): void;
  /** Join again after the boat was lost (or start again after an error). */
  restart(): void;
  /** Out of the world, to the start page. */
  toMainMenu(): void;
  settingsChanged(s: Settings): void;
  /** ☰ → Besättning: hand a system (or all) to the crew, or take it over. */
  crewChange(system: CrewSystem | 'all', crew: boolean): void;
  /** Expert mode on or off (☰ → Besättning). */
  expertChange(on: boolean): void;
  /** The introduction was dismissed. */
  introDone(): void;
  /** Load the page again (after an error, or when the graphics did not come back). */
  reload(): void;
  /** The graphics came back and the player continues. */
  graphicsOk(): void;
  /** The start page becomes the shared screen (two phones steer, the big screen shows). */
  sharedScreen(): void;
  /** The boat off the shared screen (the phone shows the view again). */
  unpair(): void;
}


export class Menu {
  private screen: Screen = 'main';
  /** Where "Tillbaka" goes from settings/help/crew: the main or the pause menu. */
  private base: 'main' | 'pause' = 'main';
  /** Why the boat was lost, for the screen `lost`. */
  private lostMessage = '';
  private error: string | null = null;
  private logLines: MenuState['logLines'] = [];
  private graphicsBack = false;
  private pauseInfo: PauseInfo = { duties: null, expert: false };
  private world: WorldView | null = null;
  private notice = '';
  /** The shared screen's code the phone came with (`?skarm=`), and whether the boat is on a screen now. */
  private sharedScreen: MenuState['screen'] = { code: null, paired: false };
  /** The proposal being made: area, light/visibility and sea state. */
  private area: AreaId = 'westCoast';
  private conditions: ConditionsId = 'day';
  private sea: SeaStateId = 'calm';
  /** The start page's order, picked once per visit (fictional). */
  private readonly order = { text: ORDERS[Math.floor(Math.random() * ORDERS.length)]!, no: 100 + Math.floor(Math.random() * 900) };

  constructor(
    private readonly root: HTMLElement,
    private readonly h: MenuHandlers,
    private settings: Settings,
  ) {
    root.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (target) this.onAction(target.dataset.action!, target.dataset.arg);
    });
    root.addEventListener('change', (e) => {
      const input = e.target as HTMLInputElement;
      if (input.name === 'conditions') this.conditions = input.value as ConditionsId;
      else if (input.name === 'sea') this.sea = input.value as SeaStateId;
      else if (input.name) this.onSetting(input.name, input.type === 'checkbox' ? String(input.checked) : input.value);
    });
  }

  get visible(): boolean {
    return !this.root.hidden;
  }

  get current(): Screen {
    return this.screen;
  }

  show(screen: Screen): void {
    if (screen === 'main' || screen === 'pause') this.base = screen;
    this.screen = screen;
    this.root.hidden = false;
    this.root.dataset.screen = screen;
    const state: MenuState = {
      world: this.world,
      notice: this.notice,
      settings: this.settings,
      pauseInfo: this.pauseInfo,
      lostMessage: this.lostMessage,
      order: this.order,
      error: this.error,
      logLines: this.logLines,
      graphicsBack: this.graphicsBack,
      area: this.area,
      conditions: this.conditions,
      sea: this.sea,
      screen: this.sharedScreen,
    };
    mount(this.root, html`<div class="menu-card">${SCREENS[screen](state)}</div>`);
    this.root.querySelector<HTMLElement>('button, input')?.focus({ preventScroll: true });
    // The log book opens at its newest lines.
    const book = this.root.querySelector<HTMLElement>('.logbook');
    if (book) book.scrollTop = book.scrollHeight;
  }

  /** The boat was lost: why, and play again or a new area. */
  showLost(message: string): void {
    this.lostMessage = message;
    this.show('lost');
    this.base = 'main';
  }

  /** The server could not be reached, or refused the page: why, and try again. */
  showOffline(text: string): void {
    this.notice = text;
    this.show('offline');
    this.base = 'main';
  }

  /** The shared world (players, environment, vote); the menu showing it is drawn again. */
  setWorld(w: WorldView | null): void {
    const before = JSON.stringify(this.world);
    this.world = w;
    if (this.visible && (this.screen === 'pause' || this.screen === 'change') && JSON.stringify(w) !== before) this.show(this.screen);
  }

  /** After an unexpected error: what happened, with the report to copy. */
  showError(report: string): void {
    this.error = report;
    this.show('error');
  }

  /** The graphics were lost (`back` false) or came back (true). */
  showGraphics(back: boolean): void {
    this.graphicsBack = back;
    this.show('graphics');
  }

  /** Back to where the current screen was opened from (Esc, "Tillbaka"). */
  back(): void {
    this.show(this.base);
  }

  /** The log book's lines, for ☰ → Loggbok (call before showing the pause menu). */
  setLog(lines: MenuState['logLines']): void {
    this.logLines = lines;
  }

  /** Call before `show('pause')`. */
  setPauseInfo(p: PauseInfo): void {
    this.pauseInfo = p;
  }

  /** The shared screen: the code from the address, and whether the boat is shown there. */
  setScreen(s: MenuState['screen']): void {
    this.sharedScreen = s;
    if (this.visible && (this.screen === 'pause' || this.screen === 'main')) this.show(this.screen);
  }

  /** Keeps the menu's copy of the settings in step with changes made elsewhere. */
  setSettings(s: Settings): void {
    this.settings = s;
  }

  hide(): void {
    this.root.hidden = true;
  }

  private onAction(action: string, arg?: string): void {
    switch (action) {
      case 'nav':
        this.show(arg as Screen);
        break;
      case 'back':
        this.back();
        break;
      case 'area':
        this.area = arg as AreaId;
        this.show('change-area');
        break;
      case 'propose':
        this.h.propose(this.area, this.conditions, this.sea);
        break;
      case 'vote':
        this.h.vote(arg === '1');
        break;
      case 'toSea':
        this.h.toSea();
        break;
      case 'sharedScreen':
        this.h.sharedScreen();
        break;
      case 'unpair':
        this.h.unpair();
        break;
      case 'tipsReset':
        this.settings = { ...this.settings, tipsSeen: [] };
        this.h.settingsChanged(this.settings);
        this.show('settings');
        break;
      case 'resume':
        this.h.resume();
        break;
      case 'restart':
        this.h.restart();
        break;
      case 'main':
        this.h.toMainMenu();
        break;
      case 'crew': {
        const [system, crew] = (arg ?? '').split(':');
        this.h.crewChange(system as CrewSystem | 'all', crew === '1');
        break;
      }
      case 'expert':
        this.h.expertChange(arg === '1');
        break;
      case 'introDone':
        this.h.introDone();
        break;
      case 'reload':
        this.h.reload();
        break;
      case 'graphicsOk':
        this.h.graphicsOk();
        break;
      case 'copyError':
        this.copyError();
        break;
    }
  }

  /** Copies the report; where the clipboard is not allowed, selects the text instead. */
  private copyError(): void {
    const area = this.root.querySelector<HTMLTextAreaElement>('.error-report');
    const button = this.root.querySelector<HTMLButtonElement>('[data-action="copyError"]');
    const done = (ok: boolean) => {
      if (button) button.textContent = ok ? tr`Kopierad` : tr`Markera och kopiera texten`;
      if (!ok) area?.select();
    };
    try {
      navigator.clipboard.writeText(this.error ?? '').then(() => done(true), () => done(false));
    } catch {
      done(false);
    }
  }

  private onSetting(name: string, value: string): void {
    const s = { ...this.settings };
    if (name === 'particles') s.particles = value === 'true';
    if (name === 'lightRays') s.lightRays = value === 'true';
    if (name === 'tips') s.tips = value === 'true';
    if (name === 'volume') s.volume = Number(value) / 100;
    if (name === 'soundEffects') s.soundEffects = value === 'true';
    if (name === 'soundAmbience') s.soundAmbience = value === 'true';
    if (name === 'voice') s.voice = value === 'true';
    if (name === 'music') s.music = value === 'true';
    if (name === 'musicVolume') s.musicVolume = Number(value) / 100;
    if (name === 'language' && (value === 'auto' || value === 'sv' || value === 'en')) s.language = value;
    this.settings = s;
    this.h.settingsChanged(s);
  }
}
