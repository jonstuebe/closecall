// The Photo in its Viewfinder. Everything that moves the zoom goes through here, and here is the one
// guard: whatever the motion asks for, the lens never opens wider than `limit`.
import { run, clamp, ease } from './motion.js';

export class Lens {
  constructor(view, img, deal) {
    Object.assign(this, { view, img, deal, z: deal.puzzle.zooms[0], limit: deal.puzzle.zooms[0], size: 0, watch: [] });
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(view);
    this.measure();
  }
  stop() { this.observer.disconnect(); }
  measure() {
    const size = this.view.clientWidth;
    if (!size || size === this.size) return;
    this.size = size;
    const { width: w, height: h } = this.deal.photo;
    // The Photo covers the square at 1×, and its Focus sits as near the middle as its edges allow.
    this.w = w >= h ? (size * w) / h : size;
    this.h = w >= h ? size : (size * h) / w;
    this.img.style.width = this.w + 'px';
    this.img.style.height = this.h + 'px';
    this.place();
  }
  /** Where the Photo's top-left corner sits at a zoom, pinned to the Focus and never past an edge. */
  at(z) {
    const { size, w, h, deal: { focus } } = this;
    return [clamp(size / 2 - focus.x * w * z, size - w * z, 0), clamp(size / 2 - focus.y * h * z, size - h * z, 0)];
  }
  place() {
    this.z = Math.max(this.z, this.limit);
    const [x, y] = this.at(this.z);
    this.img.style.transform = `translate(${x}px, ${y}px) scale(${this.z})`;
    for (const f of this.watch) f(this.z);
  }
  set(z) { this.z = z; this.place(); }
  /** Moves by equal ratios, so each moment of a pull-back feels as fast as the last. */
  to(goal, ms, curve = ease.expo, opts = {}) {
    const a = Math.log(this.z), b = Math.log(goal);
    run(ms, (t) => this.set(t === 1 ? goal : Math.exp(a + (b - a) * t)), { curve, ...opts });
  }
  /** The square that was visible at zoom `z`, as it lies on the Photo right now, in view pixels. */
  square(z) {
    const [x, y] = this.at(this.z), [px, py] = this.at(z), k = this.z / z;
    return [x - px * k, y - py * k, this.size * k];
  }
  /** Where the zoom lies on the ladder: 0 at the first step, 5 at the last, fractions between. */
  step(z = this.z) {
    const zs = this.deal.puzzle.zooms;
    for (let i = 1; i < zs.length; i++) {
      if (z >= zs[i]) return clamp(i - Math.log(z / zs[i]) / Math.log(zs[i - 1] / zs[i]), i - 1 - 0.2, i);
    }
    return zs.length - 1;
  }
}
