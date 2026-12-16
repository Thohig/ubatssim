import { expect, test } from '@playwright/test';
import { box, open, startFree, watchErrors } from './helpers';

/** What lies over the 3D view in the periscope: none of it may cover the cross hair at the centre. */
const PANELS = ['#instruments', '#top-center', '#view-btns', '#helm', '#mode', '.helm-views'];

for (const size of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'phone', width: 375, height: 812 },
  { name: 'phone, landscape', width: 812, height: 375 },
]) {
  test(`nothing covers the periscope's cross hair (${size.name})`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: size.width, height: size.height });
    await open(page);
    await startFree(page, 'westCoast', 'periscope');
    await page.keyboard.press('p'); // periscope up; the view opens when the mast is up (8 s of game time,
    // which runs slower than real time when software rendering drops below ~4 frames per second)
    await expect(page.locator('body')).toHaveClass(/onboard/, { timeout: 60_000 });
    const cx = size.width / 2;
    const cy = size.height / 2;
    for (const p of PANELS) {
      const b = await box(page, p);
      if (!b) continue;
      const coversCentre = b.x <= cx && cx <= b.x + b.width && b.y <= cy && cy <= b.y + b.height;
      expect(coversCentre, p).toBe(false);
    }
    errors.check();
  });
}
