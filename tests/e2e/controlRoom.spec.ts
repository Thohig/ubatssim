import { expect, test } from '@playwright/test';
import { box, open, overlaps, toSea, watchErrors } from './helpers';

test('the control room: V goes in, ←/→ go round the stations, a click on the ballast panel opens its panel, Esc goes out', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await toSea(page);
  // Surfaced with the masts down: the external view, the bridge, then the control room.
  await page.keyboard.press('v');
  await expect(page.locator('#mode')).toContainText(/bryggan/i);
  await page.keyboard.press('v');
  await expect(page.locator('body')).toHaveClass(/\bcontrol\b/);
  await expect(page.locator('#mode')).toContainText('MANÖVERRUM · Periskopet');
  await expect(page.locator('#view-btns [data-v="station"]')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('#mode')).toContainText('Ballastpanelen');
  // The eye walks there round the furniture: the click waits until it stands at the panel.
  await expect(page.locator('body')).not.toHaveClass(/\bwalking\b/, { timeout: 60_000 });
  // The ballast panel's screen lies in the middle of the view.
  const canvas = page.locator('#app canvas');
  const c = (await canvas.boundingBox())!;
  await page.mouse.click(c.x + c.width / 2, c.y + c.height * 0.45);
  await expect(page.locator('.helm-panel')).toBeVisible();
  await expect(page.locator('.helm-tab.on')).toHaveText('Ballast');
  // The Plats button goes on to the plot table.
  await page.locator('#view-btns [data-v="station"]').click();
  await expect(page.locator('#mode')).toContainText('Plottbordet');
  // The hull in glass with the button, and as usual again with Z.
  const glass = page.locator('#view-btns [data-v="glass"]');
  await expect(glass).toHaveText('Glas');
  await glass.click();
  await expect(glass).toHaveText('Skrov');
  await page.keyboard.press('z');
  await expect(glass).toHaveText('Glas');
  // Nothing overlaps.
  const parts = ['#instruments', '#top-center', '#view-btns', '#helm', '.helm-views'];
  const boxes = await Promise.all(parts.map((p) => box(page, p)));
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a && b) expect(overlaps(a, b), `${parts[i]} and ${parts[j]}`).toBe(false);
    }
  }
  // Esc closes the open panel first, then leaves the view.
  await page.keyboard.press('Escape');
  await expect(page.locator('.helm-panel')).toBeHidden();
  await expect(page.locator('body')).toHaveClass(/\bcontrol\b/);
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).not.toHaveClass(/\bcontrol\b/);
  errors.check();
});

test('the whole boat: ← from the periscope goes to the fore room through its door, on to the motor room, and down to the pump room', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 900, height: 600 });
  await open(page);
  await toSea(page);
  await page.keyboard.press('v');
  await page.keyboard.press('v');
  await expect(page.locator('#mode')).toContainText('MANÖVERRUM · Periskopet');
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#mode')).toContainText('FÖRRUM', { timeout: 60_000 });
  await expect(page.locator('body')).not.toHaveClass(/\bwalking\b/, { timeout: 60_000 });
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#mode')).toContainText('ELMOTORRUM', { timeout: 60_000 });
  // Forward again, past the diesels and the mess, down the hatch to the pump room.
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#mode')).toContainText('PUMPRUM', { timeout: 60_000 });
  errors.check();
});
