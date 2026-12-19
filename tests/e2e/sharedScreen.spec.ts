import { expect, test, type Browser, type Page } from '@playwright/test';
import { SCREEN_SERVER_PORT, toSea, watchErrors } from './helpers';

/** As helpers.ts: the introduction seen, and no particles or light rays (the view is drawn in software). */
const SETTINGS = { crewIntroSeen: true, particles: false, lightRays: false };
// Its own world: in the one the other tests share, the second boat would start next to some other test's boat.
const SERVER = `server=ws://127.0.0.1:${SCREEN_SERVER_PORT}/ubatssim`;

async function page(browser: Browser, phone: boolean): Promise<Page> {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 800, height: 450 } });
  const p = await ctx.newPage();
  await p.addInitScript((s) => {
    try {
      localStorage.setItem('ubatssim.settings', JSON.stringify(s));
    } catch {
      /* private mode: the defaults apply */
    }
  }, SETTINGS);
  return p;
}

test('a shared screen with two phones: both boats shown and steered, one picture when close, a half for the bridge', async ({ browser }) => {
  // The screen, from the start page's "Delad skärm".
  const screen = await page(browser, false);
  const errors = [watchErrors(screen)];
  await screen.goto(`./?${SERVER}`);
  await screen.locator('[data-action="sharedScreen"]').click();
  await expect(screen).toHaveURL(/\?delad/);
  // Each free half shows its own code, so that both phones can scan at once.
  const codeOf = (slot: number) => screen.locator(`.sc-half[data-slot="${slot}"] .sc-code`);
  await expect(codeOf(0)).toHaveText(/^[A-Z2-9]{6}$/);
  await expect(codeOf(1)).toHaveText(/^[A-Z2-9]{6}$/);
  const codes = [(await codeOf(0).textContent())!, (await codeOf(1).textContent())!];
  expect(codes[0]).not.toBe(codes[1]);
  // The QR code carries the phone's address with the code, and the server along.
  await expect(screen.locator('.sc-half[data-slot="1"] .sc-url')).toContainText(`?skarm=${codes[1]}`);
  await expect(screen.locator('.sc-half[data-slot="0"] .sc-qr svg')).toBeVisible();

  // Two phones from the QR code: to sea, and they become control desks.
  const phones = [await page(browser, true), await page(browser, true)];
  errors.push(...phones.map(watchErrors));
  for (const [i, p] of phones.entries()) {
    await p.goto(`./?skarm=${codes[i]}&${SERVER}`);
    await expect(p.locator('.screen-note')).toContainText(codes[i]!);
    // A phone with the screen's code never draws the world, not even on the start page.
    await expect(p.locator('body')).toHaveClass(/controller/);
    await toSea(p);
    await expect(p.locator('body')).toHaveClass(/controller/);
  }
  const halves = screen.locator('.sc-hud');
  await expect(halves.nth(0)).toBeVisible();
  await expect(halves.nth(1)).toBeVisible();
  await expect(screen.locator('.sc-wait:visible')).toHaveCount(0);

  // An order from the first phone shows in the first half.
  await phones[0]!.keyboard.press('ArrowRight');
  await expect(halves.nth(0).locator('.sc-log')).toContainText(/[Kk]urs/, { timeout: 30_000 });

  // The second boat starts 400 m abeam of the first, both on the surface: one picture, with the names.
  await expect(screen.locator('#screen')).toHaveClass(/merged/, { timeout: 60_000 });
  await expect(screen.locator('.sc-label').nth(0)).toBeVisible();
  await expect(screen.locator('.sc-pointer:visible')).toHaveCount(0);

  // The first player goes to the bridge (manned on the surface): the screen splits, and that half shows the bridge.
  await phones[0]!.keyboard.press('v');
  await expect(screen.locator('#screen')).not.toHaveClass(/merged/, { timeout: 30_000 });
  await expect(screen.locator('.sc-half[data-slot="0"] .sc-overlay')).toBeVisible({ timeout: 30_000 });
  // Split: each half has an arrow to the other boat with the distance (they started 400 m apart), and no names over the boats.
  for (const slot of [0, 1]) await expect(screen.locator(`.sc-pointer[data-slot="${slot}"] .sc-dist`)).toHaveText(/^\d{2,3} m$/, { timeout: 30_000 });
  await expect(screen.locator('.sc-label:visible')).toHaveCount(0);

  // A phone that leaves the screen draws its own view again, and its half waits for a phone.
  await phones[1]!.keyboard.press('Escape');
  await phones[1]!.locator('[data-action="unpair"]').click();
  // Taken back: the phone draws the world itself again.
  await expect(phones[1]!.locator('body')).not.toHaveClass(/controller/);
  await expect(screen.locator('.sc-half[data-slot="1"] .sc-wait')).toBeVisible();
  // The one left fills the screen, and the free place's code waits in its corner.
  await expect(screen.locator('.sc-half[data-slot="0"]')).toHaveClass(/full/);
  await expect(screen.locator('.sc-half[data-slot="1"]')).toHaveClass(/corner/);
  await expect(screen.locator('.sc-half[data-slot="1"] .sc-qr svg')).toBeVisible();
  for (const e of errors) e.check();
});
