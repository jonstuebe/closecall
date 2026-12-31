import { expect, test, type Page } from '@playwright/test';
import { closeStats, guess, openGame, pageErrors, stubPuzzle, TEST_PUZZLE } from './helpers';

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

/** The part of the Photo a Try may see, as fractions of its width and height: worked out here, not asked of the game. */
function allowed(zoom: number) {
  const { photo, focus } = TEST_PUZZLE, side = Math.min(photo.width, photo.height) / zoom;
  const span = (length: number, at: number) => {
    const start = Math.min(Math.max(at * length - side / 2, 0), length - side);
    return [start / length, (start + side) / length];
  };
  return { x: span(photo.width, focus.x), y: span(photo.height, focus.y) };
}

/** Colours, straight off the canvas in the frame that drew them: red is how far across the Photo it is, green how far down. */
interface Seen { spent: number; at: string; x: number; y: number }

test('draws the part of the photo the try allows, and never more @mobile', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  // A Photo whose every colour says where on it you are.
  const map = Buffer.from(
    await page.evaluate(async ({ width, height }) => {
      const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d')!, image = context.createImageData(width, height);
      for (let i = 0; i < width * height; i++) image.data.set([((i % width) / width) * 255, (Math.floor(i / width) / height) * 255, 128, 255], i * 4);
      context.putImageData(image, 0, 0);
      return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())];
    }, TEST_PUZZLE.photo),
  );
  await page.route('**/photos/*', (route) => route.fulfill({ contentType: 'image/png', body: map }));
  await page.addInitScript(() => {
    const seen: Seen[] = [];
    Object.assign(window, { seen });
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      draw.apply(this, args);
      const status = /Try (\d)/.exec(document.querySelector('.status')?.textContent ?? '');
      if (this.getParameter(this.FRAMEBUFFER_BINDING) || !status) return; // that was the mesh
      const box = document.querySelector('.view')!.getBoundingClientRect(), canvas = this.canvas as HTMLCanvasElement, scale = canvas.width / canvas.clientWidth;
      const pixel = new Uint8Array(4), far = 0.6;
      for (const [at, dx, dy] of [['middle', 0, 0], ['left', -far, 0], ['right', far, 0], ['top', 0, -far], ['bottom', 0, far]] as const) {
        const x = (box.x + (box.width / 2) * (1 + dx)) * scale, y = canvas.height - (box.y + (box.height / 2) * (1 + dy)) * scale;
        this.readPixels(Math.round(x), Math.round(y), 1, 1, this.RGBA, this.UNSIGNED_BYTE, pixel);
        // Anything else over the Photo, like a guess in flight, or no Photo yet, gives itself away in the blue.
        if (Math.abs(pixel[2] - 128) <= 2) seen.push({ spent: Number(status[1]) - 1, at, x: pixel[0] / 255, y: pixel[1] / 255 });
      }
    };
  });
  await openGame(page);
  const seen = (from = 0) => page.evaluate((n) => (window as unknown as { seen: Seen[] }).seen.slice(n), from);
  const near = 0.015;
  for (const [i, animal] of ['fox', 'badger', 'otter', 'bear', 'wolf', ''].entries()) {
    await expect.poll(() => zoom(page)).toBeCloseTo(TEST_PUZZLE.zooms[i], 2);
    const { x, y } = allowed(TEST_PUZZLE.zooms[i]);
    // This far out the lens's slight bend and the width of its rim cancel out, so 0.6 shows 0.6.
    const across = (span: number[], far: number) => span[0] + (span[1] - span[0]) * (0.5 + far / 2);
    // Once the ripples have died away.
    await expect(async () => {
      const last = Object.fromEntries((await seen(-5)).map((s) => [s.at, s]));
      for (const [at, want] of [['left', across(x, -0.6)], ['middle', across(x, 0)], ['right', across(x, 0.6)]] as const) expect(Math.abs(last[at].x - want), `Try ${i + 1}, ${at}`).toBeLessThan(near);
      for (const [at, want] of [['top', across(y, -0.6)], ['middle', across(y, 0)], ['bottom', across(y, 0.6)]] as const) expect(Math.abs(last[at].y - want), `Try ${i + 1}, ${at}`).toBeLessThan(near);
    }).toPass({ timeout: 6000 });
    if (animal) await guess(page, animal);
  }
  const all = await seen();
  expect(all.length).toBeGreaterThan(300);
  const leaks = all.filter((s) => {
    const { x, y } = allowed(TEST_PUZZLE.zooms[s.spent]);
    return s.x < x[0] - near || s.x > x[1] + near || s.y < y[0] - near || s.y > y[1] + near;
  });
  expect(leaks).toEqual([]);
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

test('a photo that won’t load leaves an open lens, and a button that gets it', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  let working = false;
  await page.route('**/photos/*', (route) => (working ? route.continue() : route.abort()));
  await openGame(page);
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  // Dark glass most of the way out to the rim, where a lens that never opened would leave the pale background.
  const { x, y, width } = (await page.locator('.view').boundingBox())!;
  const brightness = async () => {
    const shot = await page.screenshot({ clip: { x: x + width * 0.12, y: y + width / 2, width: 4, height: 4 } });
    return page.evaluate(async (base64) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const context = new OffscreenCanvas(4, 4).getContext('2d')!;
      context.drawImage(image, 0, 0);
      return context.getImageData(1, 1, 1, 1).data[1];
    }, shot.toString('base64'));
  };
  await expect.poll(brightness).toBeLessThan(80);

  await again.click();
  await expect(again).toBeVisible(); // still down: it asks again rather than giving up
  const empty = await lensColour(page);
  working = true;
  await again.click();
  await expect(again).toBeHidden();
  await expect.poll(() => lensColour(page)).not.toBe(empty);
});

test('stays playable when the graphics context is lost at startup and then given back', async ({ page }) => {
  const errors = pageErrors(page);
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context = (real as (...a: unknown[]) => unknown).apply(this, args);
      if (args[0] === 'webgl2') {
        const taken = (context as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!;
        // Keeps it from being thrown away as unrestorable before the game has a say.
        this.addEventListener('webglcontextlost', (e) => e.preventDefault());
        this.addEventListener('webglcontextrestored', () => Object.assign(window, { back: true }));
        taken.loseContext();
        setTimeout(() => taken.restoreContext(), 500);
      }
      return context;
    } as typeof real;
  });
  await openGame(page);
  await page.waitForFunction(() => (window as unknown as { back?: boolean }).back);
  await guess(page, 'fox');
  await expect(page.getByText('Try 2 of 6')).toBeVisible();
  await expect(page.locator('.view img')).toHaveCSS('opacity', '1');
  expect(errors).toEqual([]);
});

/** Counts frames drawn to the page. */
async function countFrames(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    Object.assign(window, { frames: 0 });
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      draw.apply(this, args);
      (window as unknown as { frames: number }).frames++;
    };
  });
  return () => page.evaluate(() => (window as unknown as { frames: number }).frames);
}

test('the mesh stops behind a dialog, and drifts again once it closes', async ({ page }) => {
  const frames = await countFrames(page);
  await openGame(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.waitForTimeout(3500);
  const stopped = await frames();
  await page.waitForTimeout(800);
  expect(await frames()).toBe(stopped);
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.waitForTimeout(1500);
  const moving = await frames();
  await page.waitForTimeout(800);
  expect(await frames()).toBeGreaterThan(moving + 20);
});

test('the mesh keeps drifting through a long think, rests when nobody’s there, and wakes at a touch', async ({ page }) => {
  await page.clock.install();
  const frames = await countFrames(page);
  await openGame(page);
  const during = async (ms: number) => {
    const before = await frames();
    await page.clock.runFor(ms);
    return (await frames()) - before;
  };
  await page.clock.runFor(4000);
  await page.clock.fastForward(45_000);
  expect(await during(1000)).toBeGreaterThan(20);
  await page.clock.fastForward(20_000);
  await page.clock.runFor(4000);
  expect(await during(1000)).toBe(0);
  await page.mouse.move(200, 300);
  expect(await during(1000)).toBeGreaterThan(20);
});

test('the sound hardware is let go when it’s quiet, and comes back for the next sound', async ({ page }) => {
  await page.addInitScript(() => {
    const Real = window.AudioContext;
    window.AudioContext = class extends Real {
      constructor() { super(); Object.assign(window, { audio: this }); }
    };
  });
  await openGame(page);
  await page.keyboard.type('fo');
  const state = () => page.evaluate(() => (window as unknown as { audio?: AudioContext }).audio?.state);
  await expect.poll(state).toBe('running');
  await expect.poll(state, { timeout: 8000 }).toBe('suspended');
  await page.keyboard.type('x');
  await expect.poll(state).toBe('running');
});
