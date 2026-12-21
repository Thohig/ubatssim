import { expect, test, type Page } from '@playwright/test';
import { open, toSea, VOTE_SERVER_PORT, watchErrors } from './helpers';

const menu = (page: Page) => page.locator('#menu');

/** The boat's own name, from the menu's list of who is at sea ("U Sälen (du)"). */
async function ownName(page: Page): Promise<string> {
  await page.keyboard.press('Escape');
  await expect(menu(page)).toHaveAttribute('data-screen', 'pause');
  const text = (await menu(page).locator('.world-info').textContent()) ?? '';
  const m = /(U [^,.()]+) \(du\)/.exec(text);
  expect(m, text).not.toBeNull();
  return m![1]!;
}

test('two pages share the world: each sees the other, and a proposal reaches the other', async ({ browser }) => {
  // Two views drawn in software at once: small windows and twice the time, or the test ran out of it on CI.
  test.setTimeout(240_000);
  const viewport = { width: 640, height: 520 };
  const a = await browser.newPage({ viewport });
  const b = await browser.newPage({ viewport });
  const errors = [watchErrors(a), watchErrors(b)];
  await open(a, undefined, VOTE_SERVER_PORT);
  await toSea(a);
  await open(b, undefined, VOTE_SERVER_PORT);
  await toSea(b);
  const nameA = await ownName(a);
  const nameB = await ownName(b);
  expect(nameA).not.toBe(nameB);
  // A's menu is drawn again when B comes; B's lists A from the start.
  await expect(menu(a).locator('.world-info')).toContainText(nameB);
  await expect(menu(b).locator('.world-info')).toContainText(nameA);

  // A proposes a change; B sees it, with Ja and Nej, and says no (a world of their own: only these two have a vote).
  await menu(a).locator('[data-arg="change"]').click();
  await menu(a).locator('[data-action="area"][data-arg="fjord"]').click();
  await menu(a).locator('[data-action="propose"]').click();
  await expect(menu(a).locator('.vote')).toContainText(`${nameA} föreslår Fjorden`);
  await expect(menu(b).locator('.vote')).toContainText(`${nameA} föreslår Fjorden`);
  await menu(b).locator('[data-action="vote"][data-arg="0"]').click();
  // Two of two can no longer say yes: the proposal falls, for both.
  await expect(menu(b).locator('.vote')).toHaveCount(0);
  await expect(menu(a).locator('.vote')).toHaveCount(0);

  // Leaving the world takes the boat out of the other's list.
  await menu(b).locator('[data-action="main"]').click();
  await expect(menu(b)).toHaveAttribute('data-screen', 'main');
  await expect(menu(a).locator('.world-info')).not.toContainText(nameB);
  for (const e of errors) e.check();
});
