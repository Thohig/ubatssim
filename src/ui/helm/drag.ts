/** Tap-or-drag on the screen controls (scales, gauges, the telegraph lever) and the chart. */

/** How far beside a control [px] a drag is let go without an order. */
export const DRAG_CANCEL = 60;

export interface DragOptions {
  onStart?: () => void;
  enabled?: () => boolean;
  /**
   * The way the control is dragged: 'x' along a band, 'y' along a scale, 'both' on the chart. Let go more than
   * `DRAG_CANCEL` px to the side of it (for 'both': outside it), the drag gives no order.
   */
  along?: 'x' | 'y' | 'both';
}

/**
 * Tap-or-drag on an element: `pick` maps the pointer to a value shown while
 * the finger is down; `commit` gets the value on release. A drag is undone
 * with Esc or by letting go far to the side; the preview is gone while the
 * pointer is there. Only the main button (or the first finger) acts: the
 * right button opens the browser's menu and must not give an order.
 */
export function bindDrag<T>(
  el: HTMLElement,
  pick: (fx: number, fy: number) => T | null,
  preview: (v: T | null) => void,
  commit: (v: T) => void,
  { onStart, enabled = () => true, along = 'x' }: DragOptions = {},
): void {
  let active = false;
  let pointer: number | undefined;
  let value: T | null = null;
  const at = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    const fx = r.width > 0 ? (e.clientX - r.left) / r.width : 0.5;
    const fy = r.height > 0 ? (e.clientY - r.top) / r.height : 0.5;
    const beside = (v: number, from: number, to: number) => Math.max(from - v, v - to);
    const dx = r.width > 0 ? beside(e.clientX, r.left, r.left + r.width) : 0;
    const dy = r.height > 0 ? beside(e.clientY, r.top, r.top + r.height) : 0;
    const off = along === 'x' ? dy > DRAG_CANCEL : along === 'y' ? dx > DRAG_CANCEL : Math.max(dx, dy) > 0;
    value = off ? null : pick(fx, fy);
    preview(value);
  };
  const end = () => {
    active = false;
    value = null;
    window.removeEventListener('keydown', escape, true);
    preview(null);
  };
  // Before the page's own Esc (which would fold a panel or pause).
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    end();
  };
  /** Another finger than the one that began the drag. */
  const other = (e: PointerEvent) => pointer !== undefined && e.pointerId !== undefined && e.pointerId !== pointer;
  el.addEventListener('pointerdown', (e) => {
    if (!enabled() || active || e.button > 0) return;
    e.preventDefault();
    active = true;
    pointer = e.pointerId;
    window.addEventListener('keydown', escape, true);
    onStart?.();
    try {
      el.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic events (tests) have no active pointer to capture.
    }
    at(e);
  });
  el.addEventListener('pointermove', (e) => {
    if (active && !other(e)) at(e);
  });
  el.addEventListener('pointerup', (e) => {
    if (!active || other(e)) return;
    const v = value;
    end();
    if (v !== null) commit(v);
  });
  el.addEventListener('pointercancel', (e) => {
    if (active && !other(e)) end();
  });
}
