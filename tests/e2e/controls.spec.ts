import { expect, test } from '@playwright/test';
import { open, toSea, watchErrors } from './helpers';

test('expert mode: the controls stay where they are on Hand, and Tab and Enter press them', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, { crewIntroSeen: true, expert: true });
  await toSea(page);
  // All in one call each: every call waits for a slow frame when the view is drawn in software.
  const places = () =>
    page.evaluate(() => {
      const x = (s: string) => Math.round(document.querySelector(s)!.getBoundingClientRect().x);
      const labels = [...document.querySelectorAll('#instruments > div .inst-label')].map((e) => e.textContent);
      return { stop: x('.helm-bell.stop'), plan: x('.helm-plan'), course: x('.helm-course'), rows: labels };
    });
  await expect(page.locator('.helm.expert')).toBeVisible();
  await expect(page.locator('#instruments')).toContainText('Djuproder');
  const before = await places();
  const hand = page.locator('.helm-depth .helm-seg', { hasText: 'Hand' });
  // With the keyboard: focus moved with Tab, then Enter.
  await page.locator('.helm-depth .helm-seg', { hasText: 'Auto' }).focus();
  await page.keyboard.press('Tab');
  await expect(hand).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(hand).toHaveClass(/\bon\b/);
  await page.locator('.helm-course .helm-seg', { hasText: 'Hand' }).click();
  await expect(page.locator('.helm-rudder')).toBeVisible();
  expect(await places()).toEqual(before);
  errors.check();
});
