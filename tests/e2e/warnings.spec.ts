import { expect, test } from '@playwright/test';
import { box, open, overlaps, toSea, watchErrors } from './helpers';

/**
 * A warning ("grunt förut") must show whatever panel is open. The lines are put in the log as `bindLog` makes them:
 * the real warnings need minutes of sailing.
 */
async function lines(page: import('@playwright/test').Page, warning: boolean) {
  await page.evaluate((w) => {
    // A copy: the game's own lines go on in the old element and do not touch these.
    const old = document.getElementById('log')!;
    const log = old.cloneNode(false) as HTMLElement;
    old.replaceWith(log);
    log.innerHTML = `<div class="log-entry info live">Vanlig rad.</div>${w ? '<div class="log-entry error live">Varning: grunt förut! Besättningen saktar in.</div>' : ''}`;
    log.classList.toggle('urgent', w);
    log.classList.remove('idle');
  }, warning);
}

for (const size of [{ width: 375, height: 812 }, { width: 812, height: 375 }]) {
  test.describe(`phone (${size.width}×${size.height})`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test('a warning shows over the open chart and the instrument panel, an ordinary line does not', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page);
      await toSea(page);
      for (const panels of [['chart'], ['instruments'], ['instruments', 'chart']]) {
        const chart = panels.includes('chart');
        const instruments = panels.includes('instruments');
        if (instruments) await page.locator('#status').click();
        if (chart) await page.keyboard.press('k');
        if (instruments) await expect(page.locator('#instruments')).toBeVisible();
        if (chart) await expect(page.locator('#nav')).toBeVisible();
        await lines(page, true);
        await expect(page.locator('#log .error')).toBeVisible();
        await expect(page.locator('#log .info')).toBeHidden();
        const log = (await box(page, '#log'))!;
        expect(log.x).toBeGreaterThanOrEqual(0);
        expect(log.x + log.width).toBeLessThanOrEqual(size.width);
        expect(log.y).toBeGreaterThanOrEqual(0);
        expect(log.y + log.height).toBeLessThanOrEqual(size.height);
        // On top of everything there, and the panel's buttons stay free.
        expect(await page.evaluate(({ x, y }) => {
          const log = document.getElementById('log')!;
          log.style.pointerEvents = 'auto';
          const hit = log.contains(document.elementFromPoint(x, y));
          log.style.pointerEvents = '';
          return hit;
        }, { x: log.x + log.width / 2, y: log.y + log.height / 2 })).toBe(true);
        if (chart) expect(overlaps(log, (await box(page, '#nav .helm-panel-head'))!)).toBe(false);
        await lines(page, false);
        await expect(page.locator('#log')).toBeHidden();
        if (chart) await page.keyboard.press('k');
        // The chart may cover the status bar's row sideways: it is closed first.
        if (instruments) await page.locator('#status').click();
      }
      // The instrument panel left open closes when the cutaway gets the screen: the warning lay behind it.
      await page.locator('#status').click();
      await expect(page.locator('#instruments')).toBeVisible();
      await page.keyboard.press('c');
      await expect(page.locator('body')).toHaveClass(/cutaway/);
      await expect(page.locator('#instruments')).toBeHidden();
      await lines(page, true);
      await expect(page.locator('#log .error')).toBeVisible();
      const log = (await box(page, '#log'))!;
      expect(log.x).toBeGreaterThanOrEqual(0);
      expect(log.x + log.width).toBeLessThanOrEqual(size.width);
      const info = await box(page, '#cutaway-info');
      if (info) expect(overlaps(log, info)).toBe(false);
      errors.check();
    });
  });
}

test('a warning shows in the cutaway, an ordinary line does not', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await toSea(page);
  await page.keyboard.press('c');
  await expect(page.locator('body')).toHaveClass(/cutaway/);
  await lines(page, true);
  await expect(page.locator('#log .error')).toBeVisible();
  await expect(page.locator('#log .info')).toBeHidden();
  await lines(page, false);
  await expect(page.locator('#log')).toBeHidden();
  errors.check();
});
