import { expect, test, type Page } from '@playwright/test';
import { closeStats, guess, openGame, stubPuzzle, TEST_PUZZLE } from './helpers';

test.beforeEach(async ({ page }) => stubPuzzle(page));

/** How far the Photo is zoomed right now, read off the element the renderer follows. */
const zoom = (page: Page) => page.locator('.view img').evaluate((img) => new DOMMatrix(getComputedStyle(img).transform).a);

/** The colour in the middle of the lens, from a real screenshot. */
async function lensColour(page: Page): Promise<string> {
  const { x, y, width, height } = (await page.locator('.view').boundingBox())!;
  const shot = await page.screenshot({ clip: { x: x + width / 2 - 20, y: y + height / 2 - 20, width: 40, height: 40 } });
  return page.evaluate(async (base64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
    const canvas = new OffscreenCanvas(1, 1);
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((c) => Math.round(c / 32)).join();
  }, shot.toString('base64'));
}

test('never shows more of the photo than the try allows @mobile', async ({ page }) => {
  await page.addInitScript((zooms) => {
    const leaks: string[] = [];
    Object.assign(window, { leaks });
    const look = () => {
      requestAnimationFrame(look);
      const spent = /Try (\d)/.exec(document.querySelector('.status')?.textContent ?? '');
      const img = document.querySelector('.view img');
      if (!spent || !img) return;
      const scale = new DOMMatrix(getComputedStyle(img).transform).a;
      if (scale < zooms[Number(spent[1]) - 1] - 0.001) leaks.push(`${spent[0]}: ${scale}`);
    };
    requestAnimationFrame(look);
  }, TEST_PUZZLE.zooms);
  await openGame(page);
  for (const [i, animal] of ['fox', 'badger', 'otter', 'bear', 'wolf'].entries()) {
    await guess(page, animal);
    await expect.poll(() => zoom(page)).toBeCloseTo(TEST_PUZZLE.zooms[i + 1], 2);
  }
  expect(await page.evaluate(() => (window as unknown as { leaks: string[] }).leaks)).toEqual([]);
});

test('is playable before the photo arrives, and shows it when it does', async ({ page }) => {
  let arrive = () => {};
  const held = new Promise<void>((done) => (arrive = done));
  await page.route('**/photos/*', async (route) => {
    await held;
    await route.continue();
  });
  await openGame(page);
  await page.waitForTimeout(600);
  const empty = await lensColour(page);
  await guess(page, 'fox');
  await expect(page.getByText('Try 2 of 6')).toBeVisible();
  arrive();
  await expect.poll(() => lensColour(page)).not.toBe(empty);
});

test('asks for the photo again once the connection is back', async ({ page }) => {
  let online = false;
  await page.route('**/photos/*', (route) => (online ? route.continue() : route.abort()));
  await openGame(page);
  await expect(page.getByText('The photo didn’t load. Check your connection.')).toBeVisible();
  const empty = await lensColour(page);
  online = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => lensColour(page)).not.toBe(empty);
});

test('draws itself again after the phone takes the graphics context away', async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context = (real as (...a: unknown[]) => unknown).apply(this, args);
      if (args[0] === 'webgl2') Object.assign(window, { taken: (context as WebGL2RenderingContext).getExtension('WEBGL_lose_context') });
      return context;
    } as typeof real;
  });
  await openGame(page);
  await page.waitForTimeout(2500);
  const before = await lensColour(page);
  const context = (what: 'loseContext' | 'restoreContext') =>
    page.evaluate((w) => (window as unknown as { taken: WEBGL_lose_context }).taken[w](), what);

  await context('loseContext');
  await expect(page.locator('canvas')).toBeHidden();
  await expect(page.locator('.view img')).toHaveCSS('opacity', '1');
  await guess(page, 'fox');
  await expect(page.getByText('Try 2 of 6')).toBeVisible();

  await context('restoreContext');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.locator('.view img')).toHaveCSS('opacity', '0');
  await guess(page, 'raccoon');
  await closeStats(page);
  expect(before).not.toBe('1,1,2');
  await expect.poll(() => lensColour(page)).not.toBe('1,1,2');
});

test('works without WebGL', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await openGame(page);
  await expect(page.locator('.view img')).toHaveCSS('opacity', '1');
  await guess(page, 'fox');
  await guess(page, 'raccoon');
  await expect(page.getByRole('heading', { name: 'A raccoon!' })).toBeVisible();
});

test('with reduced motion, a miss lands at once and nothing moves', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGame(page);
  await guess(page, 'fox');
  await expect(page.getByText('Try 2 of 6')).toBeVisible();
  await expect.poll(() => zoom(page), { timeout: 400 }).toBeCloseTo(TEST_PUZZLE.zooms[1], 2);
});
