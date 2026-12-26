/**
 * Screen buttons (the helm and its panels). Steering buttons act on
 * pointerdown and can repeat while held, faster and faster; each press
 * submits ordinary orders with source 'touch'.
 */
import type { BoatView } from '../control/boatView';
import type { Order } from '../control/orders';

export interface ScreenButton {
  label: string;
  title: string;
  order?: Order;
  /** Submits orders that depend on the controller's state. */
  run?: (ctrl: BoatView) => void;
  /** Repeat the order while held. */
  repeat?: boolean;
  action?: () => void;
  className?: string;
}

/** Hold this long before repeating [ms]. */
export const HOLD_DELAY = 450;
/** First repeat interval, and the shortest it speeds up to [ms]. */
export const REPEAT_FIRST = 350;
export const REPEAT_FASTEST = 120;

/** The delay before repeat number `n` (0, 1, …) of a held button [ms]: it speeds up while held. */
export const repeatDelay = (n: number): number => Math.max(REPEAT_FASTEST, Math.round(REPEAT_FIRST * 0.8 ** n));

/** A short buzz on devices that support it (Android; not Safari on iOS). */
export function haptic(): void {
  try {
    navigator.vibrate?.(8);
  } catch {
    // Not supported or not allowed: no feedback.
  }
}

/**
 * Whether the player moves between the controls with Tab: Enter and the space bar then press the button in
 * focus. After a tap or a click the space bar is the game's own key (hold course and depth), though the
 * button just pressed still has the focus.
 */
let tabbing = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => (tabbing ||= e.key === 'Tab'), true);
  window.addEventListener('pointerdown', () => (tabbing = false), true);
}

/** Whether a key goes to the button in focus and not to the game (keyboard.ts). */
export function keyPressesButton(e: KeyboardEvent): boolean {
  return tabbing && (e.key === ' ' || e.key === 'Enter') && e.target instanceof Element && e.target.closest('button, a, input, select, summary') !== null;
}

/**
 * A screen button. Steering buttons act on pointerdown (and repeat while
 * held when `repeat` is set); buttons with an `action` act on click, since
 * iOS only shows the on-screen keyboard for focus() inside a click handler.
 * A click without a press before it comes from the keyboard or a screen reader and acts too, once.
 */
export function makeButton(b: ScreenButton, fire: (b: ScreenButton) => void): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `touch-btn ${b.className ?? ''}`;
  el.textContent = b.label;
  el.title = b.title;
  el.setAttribute('aria-label', b.title);
  let timer: number | undefined;
  const stop = () => {
    window.clearTimeout(timer);
    el.classList.remove('pressed');
  };
  if (b.action) {
    el.addEventListener('click', () => fire(b));
    return el;
  }
  let pressed = false;
  // A held Enter would click up to 30 times a second.
  el.addEventListener('keydown', (e) => {
    // After a tap the space bar is the game's (keyboard.ts): no press here, whatever the browser makes of it.
    pressed = e.key === ' ' && !tabbing;
    if (e.repeat && e.key === 'Enter') e.preventDefault();
  });
  el.addEventListener('click', () => {
    if (!pressed) fire(b);
    pressed = false;
  });
  el.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    e.preventDefault();
    pressed = true;
    el.classList.add('pressed');
    haptic();
    fire(b);
    if (b.repeat) {
      // A second finger on the button: its repeat replaces the first, or that one went on for ever (one timer id).
      window.clearTimeout(timer);
      let n = 0;
      const again = () => {
        fire(b);
        timer = window.setTimeout(again, repeatDelay(++n));
      };
      timer = window.setTimeout(again, HOLD_DELAY);
    }
  });
  el.addEventListener('pointerup', stop);
  el.addEventListener('pointercancel', stop);
  el.addEventListener('pointerleave', stop);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  return el;
}

/** True on phones and tablets (coarse primary pointer). */
export const isTouchDevice = (): boolean =>
  window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
