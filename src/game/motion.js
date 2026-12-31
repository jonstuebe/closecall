// Motion primitives. One frame loop drives springs, tweens and scheduled steps, so a whole beat can be
// finished at once: when the player acts mid-animation, `settle()` lands everything where it was going.

export const calm = matchMedia('(prefers-reduced-motion: reduce)');

const jobs = new Set();
const anims = new Set();
let raf = 0, last = 0;

/** Called at the end of every frame that moves something, so what's drawn from the layout is never a frame behind it. */
export const late = { draw: null, get due() { return raf !== 0; } };

function tick(now) {
  const dt = Math.min(50, now - last);
  last = now;
  raf = 0;
  for (const job of [...jobs]) if (jobs.has(job)) job.step(dt);
  late.draw?.(now);
  if (jobs.size) wake();
}
function wake() {
  if (raf) return;
  if (!jobs.size) return;
  raf = requestAnimationFrame(tick);
}
function add(job) {
  if (!jobs.size) last = performance.now();
  jobs.add(job);
  wake();
}

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const mix = (a, b, t) => a + (b - a) * t;

export const ease = {
  linear: (t) => t,
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  expo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  inOut: (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
  sine: (t) => (1 - Math.cos(Math.PI * t)) / 2,
};

/** Runs `fn(0..1)` over `ms`. Part of the beat: settle() jumps it to 1. */
export function run(ms, fn, { curve = ease.out, done, delay = 0 } = {}) {
  if (calm.matches) { fn(1); done?.(); return; }
  let t = -delay;
  const job = {
    step(dt) {
      t += dt;
      if (t >= ms) return job.finish();
      if (t >= 0) fn(curve(t / ms));
    },
    finish() { jobs.delete(job); fn(1); done?.(); },
  };
  add(job);
  if (!delay) fn(curve(0));
}

/** Runs `fn` after `ms`. Part of the beat: settle() runs it now. */
export function after(ms, fn) {
  let t = 0;
  const job = {
    step(dt) { if ((t += dt) >= ms) job.finish(); },
    finish() { jobs.delete(job); fn(); },
  };
  add(job);
}

/** A value on a spring. It keeps its velocity when retargeted, so interruptions stay smooth. */
export class Spring {
  constructor(x, { k = 260, c = 22, on, lo = -Infinity, hi = Infinity } = {}) {
    Object.assign(this, { x, v: 0, goal: x, k, c, on, lo, hi });
    this.step = (dt) => {
      for (let left = dt / 1000; left > 0; left -= 0.004) {
        const h = Math.min(left, 0.004);
        this.v += (this.k * (this.goal - this.x) - this.c * this.v) * h;
        this.x += this.v * h;
        if (this.x < this.lo) { this.x = this.lo; this.v = 0; }
        if (this.x > this.hi) { this.x = this.hi; this.v = 0; }
      }
      const small = 0.0005 * Math.max(1, Math.abs(this.goal));
      if (Math.abs(this.x - this.goal) < small && Math.abs(this.v) < small * 20) return this.finish();
      this.on(this.x);
    };
    // Touch springs aren't part of the beat, so settle() leaves them swinging.
    this.loose = true;
  }
  to(goal, opts = {}) {
    Object.assign(this, opts);
    this.goal = goal;
    if (calm.matches) return this.finish();
    add(this);
  }
  kick(v) { if (!calm.matches) { this.v += v; add(this); } }
  set(x) { this.x = this.goal = x; this.v = 0; jobs.delete(this); this.on(x); }
  finish() { this.set(this.goal); }
}

/** A Web Animation that belongs to the beat. Under reduced motion only fades survive. */
export function animate(el, frames, opts) {
  if (!el) return;
  if (calm.matches) {
    if (!opts.fade) return;
    frames = frames.map(({ opacity }) => ({ opacity }));
    opts = { ...opts, duration: 160, delay: 0 };
  }
  const { fade, ...timing } = opts;
  const a = el.animate(frames, { fill: 'backwards', easing: 'cubic-bezier(.22,1,.36,1)', ...timing });
  anims.add(a);
  a.finished.then(() => anims.delete(a), () => anims.delete(a));
  return a;
}

/** Lands the whole beat now: every tween at its end, every scheduled step run, in order. */
export function settle() {
  for (let guard = 0; guard < 200; guard++) {
    const job = [...jobs].find((j) => !j.loose);
    if (!job) break;
    job.finish();
  }
  for (const a of [...anims]) a.finish();
  anims.clear();
}

/** Forgets the beat without landing it, for when the round it belongs to is gone. */
export function drop() {
  jobs.clear();
  for (const a of [...anims]) a.cancel();
  anims.clear();
}

export const busy = () => [...jobs].some((j) => !j.loose);

/** Changes the layout, then slides each element from where it was. */
export function flip(els, change, ms = 280) {
  const was = els.map((el) => el.getBoundingClientRect());
  change();
  els.forEach((el, i) => {
    const a = was[i], b = el.getBoundingClientRect();
    if (!a.width || !b.width) return;
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) < 1) return;
    animate(el, [
      { transformOrigin: '0 0', transform: `translate(${a.x - b.x}px,${a.y - b.y}px) scale(${a.width / b.width})` },
      { transformOrigin: '0 0', transform: 'none' },
    ], { duration: ms });
  });
}

// A hidden tab gets no frames; don't leave a beat hanging in it.
document.addEventListener('visibilitychange', () => document.hidden && settle());
