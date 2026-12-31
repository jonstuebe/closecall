import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Lens as LensType } from '../../src/game/lens.js';
import type { Focus } from '../../src/lib/types';

let Lens: typeof LensType;
beforeAll(async () => {
  // Neither exists in jsdom; the lens needs them only to exist.
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  ({ Lens } = await import('../../src/game/lens.js'));
});

/** A 100px square Viewfinder on a Photo. */
function lens(focus: Focus, photo = { width: 400, height: 200 }) {
  const view = document.createElement('div'), img = document.createElement('img');
  Object.defineProperty(view, 'clientWidth', { value: 100 });
  return { img, lens: new Lens(view, img, { puzzle: { zooms: [10, 7, 4, 3, 2, 1] }, photo, focus }) };
}

describe('where the Photo sits', () => {
  // A 400x200 Photo covers the 100px square at 200x100.
  it.each([
    ['the Focus in the middle', { x: 0.25, y: 0.5 }, 4, [-150, -150]],
    ['another Focus elsewhere', { x: 0.6, y: 0.4 }, 4, [-430, -110]],
    ['never past the left and top edges', { x: 0, y: 0.05 }, 4, [0, 0]],
    ['never past the right and bottom edges', { x: 1, y: 0.95 }, 4, [-700, -300]],
    ['the whole height at 1×', { x: 0.25, y: 0.9 }, 1, [0, 0]],
  ])('%s', (_, focus, zoom, corner) => {
    const [x, y] = lens(focus).lens.at(zoom);
    expect([x, y].map((n) => Math.round(n * 1000) / 1000 + 0)).toEqual(corner);
  });

  it('covers the square with a tall Photo too', () => {
    expect(lens({ x: 0.5, y: 0.25 }, { width: 200, height: 400 }).lens.at(4)).toEqual([-150, -150]);
  });
});

describe('the limit', () => {
  it('holds the lens to the Try, whatever the motion asks for', () => {
    const { lens: it, img } = lens({ x: 0.25, y: 0.5 });
    it.limit = 4;
    it.set(1.5);
    expect(it.z).toBe(4);
    expect(img.style.transform).toBe('translate(-150px, -150px) scale(4)');
  });

  it('lets it open as far as the Try allows, and close further', () => {
    const { lens: it } = lens({ x: 0.25, y: 0.5 });
    it.limit = 4;
    it.set(4);
    expect(it.z).toBe(4);
    it.set(9);
    expect(it.z).toBe(9);
  });
});
