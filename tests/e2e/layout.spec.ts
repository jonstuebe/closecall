import { expect, test, type Page } from '@playwright/test';
import { closeStats, guess, openGame, pageErrors, phoneKeyboard, stubPuzzle } from './helpers';

// Chrome now and then ignores every simulated wheel in a window, on a blank page too. A new window puts it right.
test.describe.configure({ retries: 2 });

test.beforeEach(async ({ page }) => stubPuzzle(page));

const box = async (page: Page, what: string) => (await page.locator(what).boundingBox())!;

/** All of it on screen, and nothing lying on top of it. */
const inSight = (page: Page, what: string) =>
  page.locator(what).evaluate((el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect();
    const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight && !!hit && el.contains(hit);
  });

for (const [width, height] of [[844, 390], [844, 340], [667, 331], [960, 540]]) {
  test(`at ${width}x${height} the photo and every control are on screen together`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openGame(page);
    const photo = await box(page, '.view'), field = await box(page, '#guess');
    expect(photo.height).toBeGreaterThan(height * 0.8);
    expect(photo.x + photo.width).toBeLessThan(field.x);
    for (const what of ['.view', '#guess', '.skip', '.status']) await expect.poll(() => inSight(page, what), what).toBe(true);
    await page.locator('.skip').click();
    await expect(page.getByText('Try 2 of 6')).toBeVisible();
  });
}

test('at 320x256, or 400% zoom, everything can be scrolled to', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await openGame(page);
  expect((await box(page, '.view')).height).toBeGreaterThanOrEqual(200);
  await page.mouse.move(160, 200);
  await page.mouse.wheel(0, 70);
  await expect.poll(() => inSight(page, '.view')).toBe(true);
  await page.mouse.wheel(0, 1000);
  await expect.poll(() => inSight(page, '.skip')).toBe(true);
  expect(await inSight(page, '#guess')).toBe(true);
  // The toolbar goes with the title, and comes back when it's tabbed to.
  expect((await box(page, '.toolbar')).y).toBeLessThan(-40);
  await page.getByRole('button', { name: 'Settings' }).focus();
  await expect.poll(async () => (await box(page, '.toolbar')).y).toBeGreaterThanOrEqual(0);
  await guess(page, 'raccoon');
  await expect(page.getByRole('heading', { name: 'A raccoon!' })).toBeVisible();
  expect((await box(page, '.view')).height).toBeGreaterThanOrEqual(200);
});

test('on a screen too short for the game, the result page still scrolls down to Share', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await openGame(page);
  for (let left = 6; left > 0; left--) {
    await expect(page.getByText(`Try ${7 - left} of 6`)).toBeVisible();
    await page.locator('.skip').click();
  }
  await expect(page.getByRole('heading', { name: 'It was a raccoon.' })).toBeVisible();
  await closeStats(page);
  await page.mouse.move(160, 128);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  for (let i = 0; i < 12 && !(await inSight(page, '.share')); i++) {
    await page.mouse.wheel(0, 60);
    await page.waitForTimeout(120);
  }
  expect(await inSight(page, '.share')).toBe(true);
});

test('a phone on its side still shows the photo above its keyboard @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch screens only');
  await page.setViewportSize({ width: 844, height: 390 });
  await phoneKeyboard(page, 220);
  await openGame(page);
  await page.locator('#guess').tap();
  await page.locator('#guess').pressSequentially('ot');
  await page.waitForTimeout(1200);
  const photo = await box(page, '.view'), field = await box(page, '#guess'), option = await box(page, '[role=option]');
  expect(photo.height).toBeGreaterThan(120);
  for (const { y, height } of [photo, field, option]) {
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + height).toBeLessThanOrEqual(390 - 220);
  }
});

test('pinching magnifies the page without moving anything, and a finger can look around @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch screens only');
  await openGame(page);
  const size = () => page.locator('.view').evaluate((el) => (el as HTMLElement).offsetWidth);
  const view = () => page.evaluate(() => ({ scale: visualViewport!.scale, top: visualViewport!.pageTop }));
  const before = await size(), { x, y, width, height } = await box(page, '.view');
  const cdp = await page.context().newCDPSession(page), at = { x: x + width / 2, y: y + height / 2 };
  await cdp.send('Input.synthesizePinchGesture', { ...at, scaleFactor: 2, gestureSourceType: 'touch' });
  await expect.poll(async () => (await view()).scale).toBeGreaterThan(1.5);
  await page.waitForTimeout(1200);
  expect(await size()).toBe(before);
  const { top } = await view();
  await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 400, yDistance: -150, gestureSourceType: 'touch' });
  await expect.poll(async () => (await view()).top).toBeGreaterThan(top + 30);
});

test('a magnified short screen can be dragged sideways @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch screens only');
  await page.setViewportSize({ width: 320, height: 256 });
  await openGame(page);
  await expect(page.locator('.game')).toHaveAttribute('data-short');
  const left = () => page.evaluate(() => visualViewport!.pageLeft);
  const cdp = await page.context().newCDPSession(page);
  // Set outright, and dragged with real touches: synthesized pinches and scrolls vary from run to run.
  await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
  await expect(page.locator('.game')).toHaveAttribute('data-magnified');
  await page.waitForTimeout(500);
  const before = await left();
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: 77 }] });
  await touch('touchStart', 160);
  for (let x = 152; x >= 64; x -= 8) {
    await touch('touchMove', x);
    await page.waitForTimeout(16);
  }
  await touch('touchEnd');
  await expect.poll(left).toBeGreaterThan(before + 30);
});

const LONG = 'mammoth '.repeat(7).trim(); // wider than the row on any screen
const row = (page: Page) => page.locator('.log');
const first = (page: Page) => page.locator('.log li').first();
const last = (page: Page) => page.locator('.log li').last();

/** Fills the row past its width, and leaves the field empty so the row is showing. */
async function fillLog(page: Page) {
  await openGame(page);
  for (const animal of ['hippopotamus', LONG, 'salamander', 'rhinoceros', 'woodpecker']) await guess(page, animal);
  await expect(page.getByText('Try 6 of 6')).toBeVisible();
  await expect(last(page)).toContainText('woodpecker');
  await page.waitForTimeout(1200);
}

test('the newest guess is in view, long ones are cut short, and the rest scroll back by wheel, drag and arrow keys', async ({ page }) => {
  await fillLog(page);
  await expect(last(page)).toBeInViewport({ ratio: 1 });
  await expect(first(page)).not.toBeInViewport();
  const { width } = await box(page, '#guess');
  for (const li of await page.locator('.log li').all()) expect((await li.boundingBox())!.width).toBeLessThanOrEqual(width);

  const middle = await box(page, '.log'), y = middle.y + middle.height / 2;
  const newest = () => row(page).evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await page.mouse.move(640, y);
  await page.mouse.wheel(0, -2000);
  await expect(first(page)).toBeInViewport({ ratio: 1 });

  await newest();
  for (let i = 0; i < 5; i++) {
    await page.mouse.move(420, y);
    await page.mouse.down();
    await page.mouse.move(860, y, { steps: 8 });
    await page.mouse.up();
  }
  await expect(first(page)).toBeInViewport({ ratio: 1 });

  await newest();
  await page.locator('#guess').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(row(page)).toBeFocused();
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowLeft');
  await expect(first(page)).toBeInViewport({ ratio: 1 });
});

test('earlier guesses can be swiped back to, and the result page stays inside the screen @mobile', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch screens only');
  await fillLog(page);
  await expect(last(page)).toBeInViewport({ ratio: 1 });
  await expect(first(page)).not.toBeInViewport();
  const { y, height } = await box(page, '.log');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.synthesizeScrollGesture', { x: 60, y: y + height / 2, xDistance: 1500, gestureSourceType: 'touch', speed: 3000 });
  await expect(first(page)).toBeInViewport({ ratio: 1 });

  await guess(page, 'raccoon');
  await expect(page.getByRole('heading', { name: 'A raccoon!' })).toBeVisible();
  await page.waitForTimeout(700);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
  for (const li of await page.locator('.log li').all()) {
    const { x, width } = (await li.boundingBox())!;
    expect(x + width).toBeLessThanOrEqual(page.viewportSize()!.width - 16);
  }
});

test('a huge paste is cut down to something playable', async ({ page }) => {
  const errors = pageErrors(page);
  await openGame(page);
  await page.locator('#guess').focus();
  await page.keyboard.insertText('fox'.repeat(7000));
  expect((await page.locator('#guess').inputValue()).length).toBeLessThan(100);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Try 2 of 6')).toBeVisible();
  expect(errors).toEqual([]);
});
