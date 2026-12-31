import { expect, test } from '@playwright/test';
import { TEST_PUZZLE, guess, openGame, stubPuzzle } from './helpers';

test('says so when there is no connection and nothing cached', async ({ page }) => {
  await page.route('**/api/puzzle/*', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'No connection' })).toBeVisible();
});

test('recovers when the network comes back', async ({ page }) => {
  let online = false;
  await page.route('**/api/puzzle/*', async (route) => {
    if (!online) return route.abort();
    const { TEST_PUZZLE } = await import('./helpers');
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ number: 1, puzzle: TEST_PUZZLE }) });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Start playing' }).click();
  await expect(page.getByRole('heading', { name: 'No connection' })).toBeVisible();
  online = true;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Try 1 of 6')).toBeVisible();
});

test('a game started online keeps playing offline', async ({ page }) => {
  await stubPuzzle(page);
  await openGame(page);
  await guess(page, 'fox');

  // The Puzzle is cached; nothing may reach the network from here on.
  await page.unroute('**/api/puzzle/*');
  await page.route('**/api/puzzle/*', (route) => route.abort());
  await page.reload();

  await expect(page.getByText('Try 2 of 6')).toBeVisible();
  await guess(page, 'raccoon');
  await expect(page.getByRole('heading', { name: 'A raccoon!' })).toBeVisible();
});

test('says "back tomorrow" when there is no Puzzle for today', async ({ page }) => {
  await page.route('**/api/puzzle/*', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Back tomorrow' })).toBeVisible();
});

test('today’s photo is there offline, even after a single visit', async ({ page, context }) => {
  await stubPuzzle(page);
  await openGame(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Try 1 of 6')).toBeVisible();
  await expect.poll(() => page.locator('.view img').evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBe(1024);
});

test('the service worker keeps each new photo once it is in control', async ({ page }) => {
  await stubPuzzle(page);
  await openGame(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // One the page itself never asked to keep.
  const photo = '/photos/aad88ac752889eb1.jpg';
  await page.evaluate((path) => fetch(path), photo);
  await expect.poll(() => page.evaluate(async (path) => !!(await caches.match(path)), photo)).toBe(true);
});

test('a web page sent in place of a missing photo is never kept as the photo', async ({ page }) => {
  const file = 'gone.jpg'; // the site answers an unknown address with its home page, and calls it a success
  await stubPuzzle(page, 1, { ...TEST_PUZZLE, photo: { ...TEST_PUZZLE.photo, file } });
  const kept = () => page.evaluate(async (path) => !!(await caches.match(path)), `/photos/${file}`);
  await openGame(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  expect(await kept(), 'by the page, on a first visit').toBe(false);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate((path) => fetch(path), `/photos/${file}`);
  await page.waitForTimeout(500);
  expect(await kept(), 'by the service worker').toBe(false);
});

test('says what’s wrong in a browser without WebAssembly', async ({ page }) => {
  await stubPuzzle(page);
  await page.addInitScript(() => Reflect.deleteProperty(window, 'WebAssembly'));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'This browser can’t play' })).toBeVisible();
  await expect(page.getByText('No connection')).toHaveCount(0);
});
