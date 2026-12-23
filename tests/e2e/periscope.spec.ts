import { expect, test } from '@playwright/test';
import { box, open, toSea, watchErrors } from './helpers';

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
    await toSea(page);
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
    // An upright phone with a sheet open: the depth scale is lower in the periscope, so that it stays under the cross hair.
    if (size.height > size.width) {
      for (const axis of ['depth', 'course', 'speed']) {
        await page.locator(`.helm-axis[data-axis="${axis}"]`).click();
        await expect(page.locator(`.helm-sheet[data-axis="${axis}"]`)).toBeVisible();
        const b = (await box(page, '#helm'))!;
        expect(b.y, axis).toBeGreaterThan(cy);
      }
    }
    errors.check();
  });
}
