import { expect, test, type Page } from '@playwright/test';
import { openGame, stubPuzzle } from './helpers';

const KEYBOARD = 330;

/** A phone's keyboard as Safari reports it: the visible part of the page shrinks, but only once it has finished opening. */
async function phoneKeyboard(page: Page): Promise<void> {
  await page.addInitScript((keyboard) => {
    const viewport = Object.assign(new EventTarget(), { height: innerHeight, width: innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 });
    Object.defineProperty(window, 'visualViewport', { value: viewport });
    let timer = 0;
    const to = (height: number) => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        viewport.height = height;
        viewport.dispatchEvent(new Event('resize'));
      }, 380);
    };
    addEventListener('focusin', (e) => (e.target as Element).matches('#guess') && to(innerHeight - keyboard));
    addEventListener('focusout', () => to(innerHeight));
  }, KEYBOARD);
}

test.beforeEach(async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch screens only');
  await stubPuzzle(page);
  await phoneKeyboard(page);
  await openGame(page);
});

const field = (page: Page) => page.getByRole('combobox', { name: 'Your guess' });
const typing = (page: Page) => page.locator('main[data-composing]');

test('photo, suggestions, field and zoom-out all fit above the keyboard @mobile', async ({ page }) => {
  await field(page).tap();
  await field(page).pressSequentially('fo');
  await page.waitForTimeout(1000);
  const box = async (what: string) => (await page.locator(what).first().boundingBox())!;
  const [photo, option, input, skip] = [await box('.view'), await box('[role=option]'), await box('#guess'), await box('.skip')];
  expect(photo.y).toBeGreaterThanOrEqual(0);
  expect(photo.height).toBeGreaterThan(220);
  expect(photo.y + photo.height).toBeLessThanOrEqual(option.y);
  expect(option.y + option.height).toBeLessThanOrEqual(input.y + 1);
  expect(input.y + input.height).toBeLessThanOrEqual(page.viewportSize()!.height - KEYBOARD);
  expect(skip.x + skip.width).toBeLessThanOrEqual(input.x);
  await expect(page.getByRole('button', { name: 'Settings' })).toBeHidden();
});

test('zooming out while typing keeps the keyboard up @mobile', async ({ page }) => {
  await field(page).tap();
  await page.waitForTimeout(900);
  await page.getByRole('button', { name: 'Zoom out without guessing' }).tap();
  await expect(page.getByText('Try 2 of 6')).toBeVisible();
  await expect(field(page)).toBeFocused();
});

test('tapping the photo puts the keyboard away and keeps the word @mobile', async ({ page }) => {
  await field(page).tap();
  await page.waitForTimeout(900);
  await field(page).pressSequentially('fo');
  await page.locator('.view').tap();
  await expect(typing(page)).toHaveCount(0);
  await expect(field(page)).toHaveValue('fo');
  await expect(page.getByRole('button', { name: 'Settings' })).toBeVisible();
  await field(page).tap();
  await expect(page.getByRole('option').first()).toBeVisible();
});

test('the field moves one way, without a jump, as the keyboard opens @mobile', async ({ page }) => {
  // The first time teaches it the keyboard's size.
  await field(page).tap();
  await page.waitForTimeout(1000);
  await page.locator('.view').tap();
  await page.waitForTimeout(1000);
  const path = await page.evaluate(
    () =>
      new Promise<number[]>((done) => {
        const input = document.querySelector<HTMLInputElement>('#guess')!;
        const at: number[] = [];
        const start = performance.now();
        input.focus();
        const look = () => {
          at.push(input.getBoundingClientRect().top);
          if (performance.now() - start < 1000) requestAnimationFrame(look);
          else done(at);
        };
        look();
      }),
  );
  const steps = path.slice(1).map((y, i) => y - path[i]);
  expect(path[0] - path.at(-1)!).toBeGreaterThan(150);
  expect(Math.max(...steps)).toBeLessThan(0.5);
});
