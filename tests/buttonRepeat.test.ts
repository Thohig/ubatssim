// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeButton } from '../src/ui/button';

describe('a repeating screen button', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stops when two fingers that held it have both lifted', () => {
    let fired = 0;
    const b = makeButton({ label: '▲ 5', title: 'Upp 5 m', repeat: true, order: { kind: 'adjustDepth', deltaMetres: -5 } }, () => fired++);
    document.body.append(b);
    const send = (type: string) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { button: 0 });
      b.dispatchEvent(e);
    };
    send('pointerdown');
    vi.advanceTimersByTime(100);
    send('pointerdown'); // a second finger on the same button
    vi.advanceTimersByTime(700);
    expect(fired).toBeGreaterThan(2);
    send('pointerup');
    send('pointerup');
    const atRelease = fired;
    vi.advanceTimersByTime(3000);
    expect(fired).toBe(atRelease);
  });
});
