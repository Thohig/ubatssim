import { expect, test } from '@playwright/test';
import { open, toSea, watchErrors } from './helpers';

/** Swedish letters or common Swedish words in what the page shows (the game's and the boats' names apart). */
const swedish = (text: string): string[] =>
  text
    .replace(/ubåtssim/gi, '')
    // The boats' names are Swedish in every language ("U Gösen").
    .replace(/\bU [A-ZÅÄÖ][a-zåäö]+/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /[åäöÅÄÖ]|\b(och|är|inte|från|ja)\b/.test(l) && l !== 'Svenska');

test.describe('a browser that is not set to Swedish', () => {
  test.use({ locale: 'en-GB' });

  test('gets the game in English: the start page, the helm, the log and the panels', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('[data-action="toSea"]')).toHaveText('Put to sea');
    await toSea(page);
    await expect(page.locator('#instruments')).toContainText('Depth (m)');
    await expect(page.locator('.helm-plan').first()).toContainText(/surface/i);
    // An order is acknowledged in English.
    await page.locator('.helm-mode', { hasText: 'Periscope' }).first().click();
    await expect(page.locator('#log')).toContainText(/aye/, { timeout: 30_000 });
    // The panel under the plan line.
    await page.locator('.helm-plan').first().click();
    expect(swedish(await page.locator('body').innerText())).toEqual([]);
    errors.check();
  });

  // A test of its own: together with the one above it ran out of its two minutes on a slow CI machine.
  test('gets the pause menu, the settings and the help in English', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page);
    await toSea(page);
    await page.locator('#menu-btn').click();
    await expect(page.locator('#menu')).toBeVisible();
    expect(swedish(await page.locator('#menu').innerText())).toEqual([]);
    for (const screen of ['settings', 'help']) {
      await page.locator(`#menu [data-action="nav"][data-arg="${screen}"]`).click();
      await expect(page.locator(`#menu[data-screen="${screen}"]`)).toBeVisible();
      expect(swedish(await page.locator('#menu').innerText()), screen).toEqual([]);
      await page.locator('#menu button', { hasText: '‹' }).first().click();
      await expect(page.locator('#menu[data-screen="pause"]')).toBeVisible();
    }
    errors.check();
  });

  test.describe('on an upright phone', () => {
    test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

    test('gets the tab bar, the chips, the sheets and the chart in English', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page);
      await toSea(page);
      await expect(page.locator('.tabbar-tab')).toHaveText(['Steer', 'Chart', 'Sonar', 'Views']);
      await expect(page.locator('.helm-axis-label')).toHaveText(['Depth', 'Course', 'Speed']);
      for (const axis of ['depth', 'course', 'speed']) {
        await page.locator(`.helm-axis[data-axis="${axis}"]`).click();
        await expect(page.locator(`.helm-sheet[data-axis="${axis}"]`)).toBeVisible();
        expect(swedish(await page.locator('body').innerText()), axis).toEqual([]);
      }
      // The speed under an astern position fits its cell on one line.
      const kn = await page.locator('.helm-bell.astern .helm-bell-kn').evaluateAll((els) => els.map((e) => ({ text: e.textContent, fits: e.scrollWidth <= (e.parentElement?.clientWidth ?? 0) })));
      expect(kn.map((k) => k.text)).toEqual(['ast. 7 kn', 'ast. 4 kn', 'ast. 2 kn']);
      for (const k of kn) expect(k.fits, k.text ?? '').toBe(true);
      for (const tab of ['views', 'chart']) {
        await page.locator(`.tabbar-tab[data-tab="${tab}"]`).click();
        await expect(page.locator(`.tabbar-tab[data-tab="${tab}"]`)).toHaveClass(/\bon\b/);
        expect(swedish(await page.locator('body').innerText()), tab).toEqual([]);
      }
      errors.check();
    });
  });

  test('gets Swedish by the setting', async ({ page }) => {
    await open(page, { crewIntroSeen: true, language: 'sv' });
    await expect(page.locator('html')).toHaveAttribute('lang', 'sv');
    await expect(page.locator('[data-action="toSea"]')).toHaveText('Till sjöss');
  });
});

test('a browser set to Swedish gets the game in Swedish', async ({ page }) => {
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('lang', 'sv');
  await expect(page.locator('[data-action="toSea"]')).toHaveText('Till sjöss');
});
