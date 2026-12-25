import { expect, test } from '@playwright/test';
import { open, toSea, watchErrors } from './helpers';

test('the cutaway: Z goes side, top, glass and round again, and a click in the glass boat finds a room', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await toSea(page);
  await page.keyboard.press('c');
  const mode = page.locator('#mode');
  const plan = page.locator('#view-btns [data-v="plan"]');
  await expect(mode).toContainText('SNITT');
  await expect(plan).toHaveText('Ovan');
  await page.keyboard.press('z');
  await expect(plan).toHaveText('Glas');
  await plan.click();
  await expect(mode).toContainText('GLAS');
  await expect(plan).toHaveText('Sida');
  // The boat lies in the free part of the view, which depends on the panels: click down through it until something is hit.
  const c = (await page.locator('#app canvas').boundingBox())!;
  const info = page.locator('#cutaway-info h3');
  for (let y = 0.3; y < 0.56 && !(await info.isVisible()); y += 0.04) {
    await page.mouse.click(c.x + c.width * 0.6, c.y + c.height * y);
    await info.waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
  }
  await expect(info).toBeVisible();
  await page.keyboard.press('z');
  await expect(mode).toContainText('SNITT');
  errors.check();
});
