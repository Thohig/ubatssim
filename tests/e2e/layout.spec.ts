import { expect, test, type Page } from '@playwright/test';
import { box, open, overlaps, toSea, watchErrors, type Box } from './helpers';

/** What an upright phone shows from the start: none of it may overlap. */
const UPRIGHT = ['#status', '#top-center', '#view-btns', '.helm-plan', '.helm-axes', '.tabbar', '#menu-btn'];

type Rect = { x: number; y: number; width: number; height: number };
/** The boxes of every shown element that matches, in one call (each call waits for a slow frame). */
const rects = (page: Page, selector: string): Promise<Rect[]> =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height })),
    selector,
  );

/** Checks that none of the parts overlap; returns a way to get a part's box (it must be shown). */
async function noOverlap(page: Page, parts: string[]): Promise<(part: string) => Box> {
  const boxes = await Promise.all(parts.map((p) => box(page, p)));
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a && b) expect(overlaps(a, b), `${parts[i]} and ${parts[j]}`).toBe(false);
    }
  }
  return (part) => {
    const b = boxes[parts.indexOf(part)];
    expect(b, part).toBeTruthy();
    return b!;
  };
}

for (const size of [
  { width: 360, height: 640 },
  { width: 375, height: 812 },
  { width: 414, height: 896 },
]) {
  test.describe(`upright phone (${size.width}×${size.height})`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test('the tab bar, the chips, the plan line, the log, the status bar and ☰ lie on one column and do not overlap', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page);
      await toSea(page);
      await expect(page.locator('#status')).toBeVisible();
      await expect(page.locator('.tabbar')).toBeVisible();
      const at = await noOverlap(page, UPRIGHT);
      // Everything inside the screen, and no sideways scrolling.
      for (const p of UPRIGHT.filter((x) => x !== '#view-btns' && x !== '#top-center')) {
        const b = at(p);
        expect(b.x, p).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, p).toBeLessThanOrEqual(size.width + 0.5);
        expect(b.y + b.height, p).toBeLessThanOrEqual(size.height + 0.5);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
      // The tab bar reaches the edges and the bottom; the rest has the same margin on both sides.
      const [status, plan, axes, bar, menuBtn] = ['#status', '.helm-plan', '.helm-axes', '.tabbar', '#menu-btn'].map(at) as [Box, Box, Box, Box, Box];
      expect(bar.x).toBe(0);
      expect(bar.width).toBe(size.width);
      expect(bar.y + bar.height).toBe(size.height);
      for (const b of [plan, axes]) {
        expect(b.x).toBeCloseTo(8, 0);
        expect(b.x + b.width).toBeCloseTo(size.width - 8, 0);
      }
      expect(status.x).toBeCloseTo(8, 0);
      expect(menuBtn.x + menuBtn.width).toBeCloseTo(size.width - 8, 0);
      expect(menuBtn.width).toBeGreaterThanOrEqual(44);
      // Three chips in a row, as wide and as high as each other; four tabs; all of them large enough for a finger.
      const chips = await rects(page, '.helm-axis');
      expect(chips.length).toBe(3);
      for (const c of chips) {
        expect(c.width).toBeCloseTo(chips[0]!.width, 0);
        expect(c.height).toBeCloseTo(chips[0]!.height, 0);
        expect(c.y).toBeCloseTo(chips[0]!.y, 0);
        expect(c.height).toBeGreaterThanOrEqual(44);
      }
      const tabs = await rects(page, '.tabbar-tab');
      expect(tabs.length).toBe(4);
      for (const t of tabs) {
        expect(t.height).toBeGreaterThanOrEqual(44);
        expect(t.width).toBeGreaterThanOrEqual(44);
      }
      // The old controls are folded away: no scale, band or telegraph until a chip is tapped.
      expect(await rects(page, '.helm-depth-scale, .helm-band, .helm-bell, .helm-step, #view-btns .views-menu')).toEqual([]);
      // The controls leave the picture most of the screen.
      expect(plan.y).toBeGreaterThan(size.height * 0.7);
      errors.check();
    });

    test('a chip opens its sheet over the chips: nothing overlaps, and every button is large enough', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page);
      await toSea(page);
      await expect(page.locator('.tabbar')).toBeVisible();
      for (const axis of ['depth', 'course', 'speed'] as const) {
        await page.locator(`.helm-axis[data-axis="${axis}"]`).click();
        const sheet = `.helm-sheet[data-axis="${axis}"]`;
        await expect(page.locator(sheet)).toBeVisible();
        const at = await noOverlap(page, ['#status', '#top-center', '#menu-btn', '.helm-plan', sheet, '.helm-axes', '.tabbar']);
        const [status, plan, s, axes] = ['#status', '.helm-plan', sheet, '.helm-axes'].map(at) as [Box, Box, Box, Box];
        // Under the plan line, directly over the chips, on the same column.
        expect(s.y).toBeGreaterThan(plan.y + plan.height);
        expect(axes.y - (s.y + s.height)).toBeLessThanOrEqual(8);
        expect(s.x).toBeCloseTo(axes.x, 0);
        expect(s.width).toBeCloseTo(axes.width, 0);
        // The status bar and a part of the picture stay in view over it.
        expect(plan.y - (status.y + status.height)).toBeGreaterThan(60);
        // --helm-h follows the open height: it is what keeps the log and the instrument panel over the controls.
        const helmH = await page.evaluate(() => parseFloat(document.body.style.getPropertyValue('--helm-h')));
        expect(helmH).toBeCloseTo(size.height - plan.y, 0);
        const buttons = await rects(page, `${sheet} button:not([hidden])`);
        expect(buttons.length).toBeGreaterThan(0);
        for (const b of buttons) {
          expect(b.height, axis).toBeGreaterThanOrEqual(44);
          expect(b.width, axis).toBeGreaterThanOrEqual(44);
        }
        for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) expect(overlaps(buttons[i]!, buttons[j]!), axis).toBe(false);
        if (axis === 'depth') {
          // Tall enough to aim on, and no ± 5 m buttons beside it.
          const scale = (await box(page, '.helm-depth-scale'))!;
          expect(scale.height).toBeGreaterThanOrEqual(200);
          expect(buttons.length).toBe(3);
        }
        if (axis === 'depth') {
          // Yta, Periskop and Djup: one stack from the top of the scale.
          const scale = (await box(page, '.helm-depth-scale'))!;
          expect(buttons[0]!.y).toBeCloseTo(scale.y, 0);
          for (const [i, b] of buttons.slice(1).entries()) expect(b.y - (buttons[i]!.y + buttons[i]!.height)).toBeCloseTo(6, 0);
        }
        if (axis === 'course') {
          // Mot bojen as wide as the band over it.
          const bandBox = (await box(page, '.helm-band'))!;
          expect(buttons.length).toBe(1);
          expect(buttons[0]!.width).toBeCloseTo(bandBox.width, 0);
        }
        if (axis === 'speed') {
          expect(buttons.length).toBe(8);
          // The chip has the ordered speed: nothing over the grid says it once more.
          expect(await rects(page, `${sheet} .helm-readout`)).toEqual([]);
        }
      }
      // The chip again closes it, and the controls are as small as before.
      await page.locator('.helm-axis[data-axis="speed"]').click();
      await expect(page.locator('.helm-sheet[data-axis="speed"]')).toBeHidden();
      // An order from the sheet: the telegraph's grid takes a tap, the chip follows, and the sheet stays.
      await page.locator('.helm-axis[data-axis="speed"]').click();
      await page.locator('.helm-bell[title="Sakta fram"]').click({ force: true });
      await expect(page.locator('.helm-axis[data-axis="speed"] .helm-axis-target')).toHaveText('→ Sakta fram', { timeout: 30_000 });
      await expect(page.locator('.helm-sheet[data-axis="speed"]')).toBeVisible();
      // Esc closes the sheet before anything else.
      await page.keyboard.press('Escape');
      await expect(page.locator('.helm-sheet[data-axis="speed"]')).toBeHidden();
      await expect(page.locator('#menu')).toBeHidden();
      errors.check();
    });

    test('Karta, Sonar and Vyer open over the lower part of the screen', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page);
      await toSea(page);
      await expect(page.locator('.tabbar')).toBeVisible();
      for (const tab of ['chart', 'sonar'] as const) {
        await page.locator(`.tabbar-tab[data-tab="${tab}"]`).click();
        await expect(page.locator(`#nav[data-mode="${tab}"]`)).toBeVisible();
        await expect(page.locator(`.tabbar-tab[data-tab="${tab}"]`)).toHaveClass(/\bon\b/);
        const at = await noOverlap(page, ['#status', '#menu-btn', '#nav', '.helm-plan', '.helm-axes', '.tabbar']);
        const status = at('#status');
        const nav = at('#nav');
        // The status bar and the upper part of the picture stay in view.
        expect(nav.y - (status.y + status.height)).toBeGreaterThan(80);
        expect(nav.x).toBeCloseTo(8, 0);
        expect(nav.x + nav.width).toBeCloseTo(size.width - 8, 0);
        for (const b of await rects(page, '#nav .helm-panel-head button')) expect(b.height).toBeGreaterThanOrEqual(44);
      }
      // The active tab closes it; so does Styr.
      await page.locator('.tabbar-tab[data-tab="sonar"]').click();
      await expect(page.locator('#nav')).toBeHidden();
      await page.locator('.tabbar-tab[data-tab="chart"]').click();
      await expect(page.locator('#nav')).toBeVisible();
      await page.locator('.tabbar-tab[data-tab="steer"]').click();
      await expect(page.locator('#nav')).toBeHidden();
      await expect(page.locator('.tabbar-tab[data-tab="steer"]')).toHaveClass(/\bon\b/);
      // Vyer: Vy and the masts in a row of four, with their names.
      await page.locator('.tabbar-tab[data-tab="views"]').click();
      await expect(page.locator('#helm > .helm-views')).toBeVisible();
      await noOverlap(page, ['#status', '#menu-btn', '.helm-plan', '#helm > .helm-views', '.helm-axes', '.tabbar']);
      const views = await rects(page, '#helm > .helm-views button');
      expect(views.length).toBe(4);
      for (const v of views) {
        expect(v.height).toBeGreaterThanOrEqual(44);
        expect(v.y).toBeCloseTo(views[0]!.y, 0);
        expect(v.width).toBeCloseTo(views[0]!.width, 0);
      }
      // The plan line's panel takes the sheet's place.
      await page.locator('.helm-plan').click();
      await expect(page.locator('.helm-panel')).toBeVisible();
      await expect(page.locator('#helm > .helm-views')).toBeHidden();
      errors.check();
    });

    // On the smallest of the sizes only, where they have the least room; a test of its own, as it would not
    // fit in two minutes together with the one above on a slow machine.
    if (size.height <= 640) {
      test('the panels under the plan line fit under the status bar, with tabs and buttons large enough', async ({ page }) => {
        const errors = watchErrors(page);
        await open(page);
        await toSea(page);
        await expect(page.locator('.tabbar')).toBeVisible();
        await page.locator('.helm-plan').click();
        await expect(page.locator('.helm-panel')).toBeVisible();
        for (const name of ['Manöver', 'Ballast', 'Trim', 'Fart', 'El']) {
          await page.locator('.helm-tab', { hasText: name }).first().click();
          await expect(page.locator('.helm-tab.on')).toHaveText(name);
          const at = await noOverlap(page, ['#status', '.helm-panel', '.helm-plan', '.helm-axes', '.tabbar', '#menu-btn']);
          const status = at('#status');
          const panel = at('.helm-panel');
          expect(panel.y, name).toBeGreaterThan(status.y + status.height);
          expect(panel.x, name).toBeGreaterThanOrEqual(0);
          expect(panel.x + panel.width, name).toBeLessThanOrEqual(size.width);
          for (const b of await rects(page, '.helm-panel .helm-tab, .helm-panel .helm-panel-close, .helm-panel .touch-btn:not([hidden])')) expect(b.height, name).toBeGreaterThanOrEqual(44);
        }
        errors.check();
      });

      test('the introduction shows its button without scrolling', async ({ page }) => {
        await open(page, { crewIntroSeen: false });
        await page.locator('[data-action="toSea"]').click();
        const go = page.locator('[data-action="introDone"]');
        await expect(go).toBeVisible({ timeout: 60_000 });
        const b = (await go.boundingBox())!;
        expect(b.y + b.height).toBeLessThanOrEqual(size.height);
        // It tells of the boxes and the tabs, not of left and right.
        await expect(page.locator('ul.intro')).toContainText('Rutorna Djup, Kurs och Fart');
        await go.click();
        await expect(page.locator('.tabbar')).toBeVisible();
      });
    }
  });
}

test.describe('upright phone, expert mode (375×812)', () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test('Auto / Hand and the gauges are in the sheets, and the chips say Hand', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page, { crewIntroSeen: true, expert: true });
    await toSea(page);
    await expect(page.locator('.helm.expert')).toBeVisible();
    // Collapsed there is no switch on the screen.
    expect(await rects(page, '.helm-switch, .helm-chip')).toEqual([]);
    for (const [axis, gauge] of [['depth', '.helm-planes'], ['course', '.helm-rudder']] as const) {
      await page.locator(`.helm-axis[data-axis="${axis}"]`).click();
      const sheet = `.helm-sheet[data-axis="${axis}"]`;
      await page.locator(`${sheet} .helm-seg`, { hasText: 'Hand' }).click();
      await expect(page.locator(gauge)).toBeVisible();
      await expect(page.locator(`.helm-axis[data-axis="${axis}"] .helm-axis-target`)).toHaveText(/^Hand /);
      await noOverlap(page, ['#status', '#top-center', '#menu-btn', '.helm-plan', sheet, '.helm-axes', '.tabbar']);
      const buttons = await rects(page, `${sheet} button:not([hidden])`);
      for (const b of buttons) expect(b.height, axis).toBeGreaterThanOrEqual(44);
      for (let i = 0; i < buttons.length; i++) for (let j = i + 1; j < buttons.length; j++) expect(overlaps(buttons[i]!, buttons[j]!), axis).toBe(false);
      const g = (await box(page, gauge))!;
      const s = (await box(page, sheet))!;
      expect(g.x).toBeGreaterThanOrEqual(s.x);
      expect(g.x + g.width).toBeLessThanOrEqual(s.x + s.width);
    }
    errors.check();
  });
});

test.describe('tablet, portrait (768×1024)', () => {
  test.use({ viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: true });

  test('uses the upright layout, on a centred column that does not stretch', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page);
    await toSea(page);
    await expect(page.locator('#status')).toBeVisible();
    await expect(page.locator('#instruments')).toBeHidden();
    const at = await noOverlap(page, UPRIGHT);
    const [plan, axes, bar] = ['.helm-plan', '.helm-axes', '.tabbar'].map(at) as [Box, Box, Box];
    expect(bar.width).toBe(768);
    for (const b of [plan, axes]) {
      expect(b.width).toBeLessThanOrEqual(520);
      expect(b.x + b.width / 2).toBeCloseTo(384, 0);
    }
    const tabs = await rects(page, '.tabbar-tab');
    expect(tabs[0]!.x).toBeCloseTo(axes.x, 0);
    expect(tabs[3]!.x + tabs[3]!.width).toBeCloseTo(axes.x + axes.width, 0);
    // The top row keeps to the same column: the status bar from its left edge, ☰ at its right.
    expect(at('#status').x).toBeCloseTo(axes.x, 0);
    expect(at('#menu-btn').x + at('#menu-btn').width).toBeCloseTo(axes.x + axes.width, 0);
    await page.locator('.helm-axis[data-axis="depth"]').click();
    await expect(page.locator('.helm-sheet[data-axis="depth"]')).toBeVisible();
    const sheet = (await box(page, '.helm-sheet[data-axis="depth"]'))!;
    expect(sheet.width).toBeCloseTo(axes.width, 0);
    await page.locator('.tabbar-tab[data-tab="chart"]').click();
    await expect(page.locator('#nav')).toBeVisible();
    const nav = (await box(page, '#nav'))!;
    expect(nav.width).toBeCloseTo(axes.width, 0);
    expect(nav.x).toBeCloseTo(axes.x, 0);
    errors.check();
  });
});

test.describe('phone held sideways (812×375)', () => {
  test.use({ viewport: { width: 812, height: 375 }, hasTouch: true, isMobile: true });

  test('keeps the lever, the scale and Vyer ▾: no tab bar and no chips', async ({ page }) => {
    const errors = watchErrors(page);
    await open(page);
    await toSea(page);
    await expect(page.locator('#status')).toBeVisible();
    await noOverlap(page, ['#status', '#top-center', '#view-btns', '#helm', '#menu-btn']);
    expect(await rects(page, '.tabbar, .helm-axes, .helm-bell-kn, .vb-label')).toEqual([]);
    await expect(page.locator('.helm-depth-scale').first()).toBeVisible();
    await expect(page.locator('.helm-bells')).toBeVisible();
    await expect(page.locator('#view-btns .views-menu')).toBeVisible();
    errors.check();
  });
});

test('desktop: the instrument panel, the log and the screen controls do not overlap', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page);
  await toSea(page);
  await expect(page.locator('#log')).toBeVisible();
  const parts = ['#instruments', '#top-center', '#view-btns', '#helm', '.helm-views'];
  const boxes = await Promise.all(parts.map((p) => box(page, p)));
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a && b) expect(overlaps(a, b), `${parts[i]} and ${parts[j]}`).toBe(false);
    }
  }
  // The view buttons: one column at the right edge, the views over the masts.
  const order = await page.locator('.helm-views button').evaluateAll((bs) =>
    bs.map((b) => ({ v: (b as HTMLElement).dataset.v, ...b.getBoundingClientRect().toJSON() })),
  );
  expect(order.map((b) => b.v)).toEqual(['view', 'chart', 'sonar', 'periscope', 'snorkel', 'radar']);
  for (const b of order) expect(b.right).toBeGreaterThan(1280 - 64);
  for (const [i, b] of order.slice(1).entries()) expect(b.top).toBeGreaterThan(order[i]!.bottom);
  errors.check();
});

test('mid-sized screen (1024×700): periscope and chart overlap nothing', async ({ page }) => {
  // The log ran under the instrument panel and the chart, and the view pill under both.
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1024, height: 700 });
  await open(page);
  await toSea(page);
  await page.keyboard.press('p');
  await expect(page.locator('body')).toHaveClass(/onboard/, { timeout: 20_000 });
  await page.keyboard.press('k');
  await expect(page.locator('#nav')).toBeVisible();
  const parts = ['#instruments', '#top-center', '#view-btns', '#helm', '#nav', '#mode', '.helm-views'];
  const boxes = await Promise.all(parts.map((p) => box(page, p)));
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a && b) expect(overlaps(a, b), `${parts[i]} and ${parts[j]}`).toBe(false);
    }
  }
  errors.check();
});
