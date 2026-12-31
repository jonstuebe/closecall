// The on-screen keyboard. Safari only reports its size once it has finished opening, so waiting for that makes the
// page jump late. Here the game starts moving on the tap, towards where the keyboard ended up last time, and
// corrects itself if the real one differs. Two springs carry the whole layout, so it can turn round halfway:
//   --h  the height the game may use      --k  0 with the keyboard away, 1 with it up
import { Spring } from './motion.js';

const KEY = 'closecall:keyboard', TALL = 120; // anything smaller than this is a browser bar, not a keyboard
const touch = matchMedia('(pointer: coarse)');
const seen = {
  get: () => { try { return JSON.parse(localStorage.getItem(KEY))?.[innerWidth]; } catch { return null; } },
  set: (px) => { try { localStorage.setItem(KEY, JSON.stringify({ [innerWidth]: Math.round(px) })); } catch {} },
};

export class Keyboard {
  constructor(ui, moved) {
    const { main, input } = ui, feel = { k: 190, c: 27.5 }; // no overshoot, as the keyboard has none
    Object.assign(this, { ui, open: false, up: false, full: this.space(), width: innerWidth });
    const put = (name, unit) => (x) => { main.style.setProperty(name, x + unit); moved(); };
    this.h = new Spring(this.full, { ...feel, on: put('--h', 'px') });
    this.k = new Spring(0, { ...feel, lo: 0, hi: 1, on: put('--k', '') });
    this.gone = new AbortController();
    const on = (target, type, fn, more) => target?.addEventListener(type, fn, { signal: this.gone.signal, ...more });

    // Left to itself, Safari scrolls the page to the field as it focuses. The game makes its own room instead.
    on(input, 'touchend', (e) => {
      if (document.activeElement === input || input.readOnly) return;
      e.preventDefault();
      input.focus({ preventScroll: true });
    });
    on(input, 'focus', () => touch.matches && !input.readOnly && this.show());
    on(input, 'blur', () => this.hide());
    on(visualViewport, 'resize', () => this.measure());
    on(visualViewport, 'scroll', () => this.shift());
    on(window, 'resize', () => this.measure());

    // Put it away by tapping anything that isn't a control, or by swiping down from anywhere.
    let from = null;
    on(main, 'pointerdown', (e) => { from = this.open && !e.target.closest('input') ? { x: e.clientX, y: e.clientY, free: !e.target.closest('button, li') } : null; });
    on(main, 'pointermove', (e) => { if (from && e.clientY - from.y > 32 && e.clientY - from.y > Math.abs(e.clientX - from.x) * 1.4) { from = null; input.blur(); } });
    on(main, 'pointerup', () => { if (from?.free) input.blur(); from = null; });
    on(main, 'pointercancel', () => { from = null; });

    // With a real keyboard there's nothing to click first: just type.
    on(document, 'keydown', (e) => {
      if (e.key.length !== 1 || e.key === ' ' || e.metaKey || e.ctrlKey || e.altKey || input.readOnly || document.querySelector('dialog[open]')) return;
      if (document.activeElement !== input) input.focus({ preventScroll: true });
    });
  }
  stop() { this.gone.abort(); clearTimeout(this.timer); }
  space() { return visualViewport?.height ?? innerHeight; }
  home() {
    this.h.set(this.full); this.k.set(0); this.shift();
    if (!touch.matches && !this.ui.input.readOnly) this.ui.input.focus({ preventScroll: true });
  }
  shift() { this.ui.main.style.setProperty('--top', (this.open ? visualViewport?.offsetTop ?? 0 : 0) + 'px'); }
  to(open, h) {
    this.open = open;
    this.ui.main.toggleAttribute('data-composing', open);
    this.k.to(open ? 1 : 0);
    this.h.to(h);
    this.shift();
  }
  show() {
    this.up = false;
    this.to(true, this.full - (seen.get() ?? this.full * 0.4));
    // Nothing came up, so there's a hardware keyboard attached: give the room back.
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { if (this.open && !this.up) this.to(false, this.full); }, 1100);
  }
  hide() {
    clearTimeout(this.timer);
    this.closing = performance.now();
    if (this.open) this.to(false, this.full);
  }
  /** The round is over: no spring, because the reveal has its own way in. */
  away() { this.open = false; clearTimeout(this.timer); this.closing = performance.now(); this.ui.main.removeAttribute('data-composing'); this.k.set(0); this.h.set(this.full); this.shift(); }
  measure() {
    const now = this.space(), turned = innerWidth !== this.width;
    this.shift();
    if (turned) { this.width = innerWidth; this.full = this.open ? innerHeight : now; }
    if (this.open) {
      if (this.full - now > TALL) {
        this.up = true;
        seen.set(this.full - now);
        this.h.to(now);
      } else if (this.up) this.ui.input.blur(); // Android's back button hides the keyboard but leaves the field focused
      return;
    }
    // While it slides away the old, short size is still being reported.
    if (this.full - now > TALL && performance.now() - (this.closing ?? -1e4) < 1000 && !turned) return;
    this.full = now;
    this.h.to(now);
  }
}
