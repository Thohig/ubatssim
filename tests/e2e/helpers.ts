import { expect, type Page } from '@playwright/test';

/** The test server (playwright.config.ts). */
export const SERVER_PORT = 18801;
/** The shared screen's own server (playwright.config.ts), so that the second boat starts next to the first. */
export const SCREEN_SERVER_PORT = 18802;
/** The vote's own server (playwright.config.ts): another test's boat would have a vote too. */
export const VOTE_SERVER_PORT = 18803;

/** Collects console errors and uncaught exceptions; `check()` fails the test if there were any. */
export function watchErrors(page: Page): { check: () => void } {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return { check: () => expect(errors, errors.join('\n')).toEqual([]) };
}

/**
 * Without a graphics card (CI, headless) the 3D view is drawn in software at a
 * few frames per second; without particles and light rays about twice as fast.
 */
const LIGHT = { particles: false, lightRays: false };

/** Opens the game with the introduction already seen (it is tested on its own). */
export async function open(page: Page, settings: Record<string, unknown> = { crewIntroSeen: true }, port = SERVER_PORT): Promise<void> {
  await page.addInitScript((s) => {
    try {
      localStorage.setItem('ubatssim.settings', JSON.stringify(s));
    } catch {
      /* private mode: the defaults apply */
    }
  }, { ...LIGHT, ...settings });
  await page.goto(`./?server=ws://127.0.0.1:${port}/ubatssim`);
  await expect(page.locator('#menu[data-screen="main"]')).toBeVisible();
}

/** Into the shared world from the main menu ("Till sjöss"): a new boat, surfaced near the others. */
export async function toSea(page: Page): Promise<void> {
  await page.locator('[data-action="toSea"]').click();
  await expect(page.locator('#hud')).toBeVisible();
  await expect(page.locator('#menu')).toBeHidden();
}

export type Box = { x: number; y: number; width: number; height: number };

/** The element's box, or null while it is not shown. */
export async function box(page: Page, selector: string): Promise<Box | null> {
  const loc = page.locator(selector).first();
  if (!(await loc.isVisible())) return null;
  return loc.boundingBox();
}

export const overlaps = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
