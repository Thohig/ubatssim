import { expect, test, type Page } from '@playwright/test';
import { open, overlaps, toSea, watchErrors, type Box } from './helpers';

interface Shown {
  /** The warning's line shows, and the ordinary one beside it. */
  warning: boolean;
  ordinary: boolean;
  /** The log shows with only an ordinary line in it. */
  ordinaryAlone: boolean;
  /** The warning lies on top of whatever else is there. */
  onTop: boolean;
  log: Box;
  /** The chart's row of buttons and the cutaway's box, when shown. */
  head: Box | null;
  info: Box | null;
}

/**
 * A warning ("grunt förut") must show whatever panel is open. The lines are put in a copy of the log as `bindLog`
 * makes them (the real warnings need minutes of sailing, and the game's own lines go on in the old element). All is
 * measured in one call: on CI, with the view drawn in software, every call to the page waits for a slow frame.
 */
const measure = (page: Page): Promise<Shown> =>
  page.evaluate(() => {
    const old = document.getElementById('log')!;
    const log = old.cloneNode(false) as HTMLElement;
    old.replaceWith(log);
    log.classList.remove('idle');
    const line = (kind: string, text: string) => `<div class="log-entry ${kind} live">${text}</div>`;
    const put = (warning: boolean) => {
      log.innerHTML = line('info', 'Vanlig rad.') + (warning ? line('error', 'Varning: grunt förut! Besättningen saktar in.') : '');
      log.classList.toggle('urgent', warning);
    };
    const box = (el: Element | null) => {
      const r = el?.getBoundingClientRect();
      return r && r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
    };
    put(false);
    const ordinaryAlone = box(log) !== null;
    put(true);
    const b = box(log) ?? { x: -1, y: -1, width: 0, height: 0 };
    log.style.pointerEvents = 'auto';
    const onTop = log.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
    log.style.pointerEvents = '';
    return {
      warning: box(log.querySelector('.error')) !== null,
      ordinary: box(log.querySelector('.info')) !== null,
      ordinaryAlone,
      onTop,
      log: b,
      head: box(document.querySelector('#nav .helm-panel-head')),
      info: box(document.getElementById('cutaway-info')),
    };
  });

/** `usual`: the log lies in its usual place with all its lines (an upright phone with only the chart open, at the bottom). */
function check(s: Shown, size: { width: number; height: number }, usual = false): void {
  expect(s).toMatchObject({ warning: true, ordinary: usual, ordinaryAlone: usual, onTop: true });
  expect(s.log.x).toBeGreaterThanOrEqual(0);
  expect(s.log.x + s.log.width).toBeLessThanOrEqual(size.width);
  expect(s.log.y).toBeGreaterThanOrEqual(0);
  expect(s.log.y + s.log.height).toBeLessThanOrEqual(size.height);
  if (s.head) expect(overlaps(s.log, s.head)).toBe(false);
  if (s.info) expect(overlaps(s.log, s.info)).toBe(false);
}

for (const size of [{ width: 375, height: 812 }, { width: 812, height: 375 }]) {
  test.describe(`phone (${size.width}×${size.height})`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test('a warning shows over the open chart and the instrument panel', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page);
      await toSea(page);
      const body = page.locator('body');
      await page.keyboard.press('k');
      await expect(body).toHaveClass(/nav-open/);
      // Upright the chart is a sheet at the bottom and the log keeps its place; sideways the chart takes it.
      check(await measure(page), size, size.height > size.width);
      // Both open: sideways the warning lay half outside the screen.
      await page.locator('#status').dispatchEvent('click');
      await expect(body).toHaveClass(/inst-open/);
      check(await measure(page), size);
      await page.keyboard.press('k');
      await expect(body).not.toHaveClass(/nav-open/);
      check(await measure(page), size);
      errors.check();
    });

    // A test of its own: together with the one above it ran out of its two minutes on a slow CI machine.
    test('a warning shows in the cutaway, opened with the instrument panel open', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page);
      await toSea(page);
      const body = page.locator('body');
      await page.locator('#status').dispatchEvent('click');
      await expect(body).toHaveClass(/inst-open/);
      // The instrument panel left open closes when the cutaway gets the screen: the warning lay behind it.
      await page.keyboard.press('c');
      await expect(body).toHaveClass(/cutaway/);
      await expect(body).not.toHaveClass(/inst-open/);
      check(await measure(page), size);
      errors.check();
    });
  });
}

test('a warning shows in the cutaway on a computer, an ordinary line does not', async ({ page }) => {
  const errors = watchErrors(page);
  const size = { width: 1000, height: 640 };
  await page.setViewportSize(size);
  await open(page);
  await toSea(page);
  await page.keyboard.press('c');
  await expect(page.locator('body')).toHaveClass(/cutaway/);
  check(await measure(page), size);
  errors.check();
});
