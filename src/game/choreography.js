// A magnifying glass over a slow mesh of colour. Everything you touch is the same clear glass: a guess leaves
// the field as a drop, climbs into the lens, and is taken in or spat out.
import { Spring, after, animate, calm, clamp, ease, mix, run } from './motion.js';
import { Glass } from './glass.js';
import { puff, tone } from './sound.js';

const HEAT = [0, 0.04, 0.12, 0.24, 0.44, 0.78];
const blend = (a, b, t) => a.map((x, i) => mix(x, b[i], t));
const hex = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255) ** 2);
// Night then day, in the renderer's squared colour. The mesh's nine points run left to right, top to bottom.
const INKS = [
  ['#0c2450', '#090d1a', '#331a30', '#070f1a', '#122a5c', '#0a0b13', '#063036', '#0a0e18', '#2c1c4c'],
  ['#c4dfff', '#eef4fd', '#ffdccb', '#f3f4f8', '#d9e4ff', '#ffd6de', '#caf0ea', '#f6f5f3', '#cddaff'],
].map((nine) => nine.map(hex));
const PAPER = ['#0a0d17', '#eaf1fc'].map(hex); // as --paper in styles.css
const PANE = [[1, 1, 1, 0.035], [1, 1, 1, 0.5]];
const LIT = [[1, 1, 1, 0.2], [1, 1, 1, 0.92]];
const BLUE = [...hex('#0071e3'), 0.97];
const RED = [...hex('#d70015'), 0.94];
const dark = matchMedia('(prefers-color-scheme: dark)');
const touch = matchMedia('(pointer: coarse)');
const isDay = () => (document.documentElement.dataset.theme ?? (dark.matches ? 'dark' : 'light')) === 'light';

const bloop = (from, to, long = 0.12, gain = 0.14, delay = 0) => tone(from, long, gain, { to, delay });

function rect(ui, el) {
  const a = el.getBoundingClientRect(), o = (ui.o ??= ui.fx.getBoundingClientRect());
  return { x: a.x - o.x, y: a.y - o.y, w: a.width, h: a.height };
}

/** Suggestions and guesses scroll sideways in their rows: the glass under one stops where its row does, or runs off the screen. */
function within(b, row, width) {
  const left = row.x > 0 ? Math.max(b.x, row.x) : b.x, end = row.x + row.w, right = end < width ? Math.min(b.x + b.w, end) : b.x + b.w;
  return { ...b, x: left, w: right - left };
}

/** The mesh right now. It drifts while anyone's looking; a Try sends it surging, and a loss drains some of its colour. */
function mesh(l, dt) {
  const pace = l.glass.pace;
  if (!calm.matches) l.time += dt * (pace * pace * (3 - 2 * pace) + l.surge.x * 9);
  const points = [], inks = [];
  for (let i = 0; i < 9; i++) {
    const a = l.time * (0.17 + (i % 4) * 0.035) + i * 2.4, b = l.time * (0.14 + (i % 5) * 0.03) + i * 1.7;
    points.push((i % 3) / 2 + Math.sin(a) * 0.24, 1 - Math.floor(i / 3) / 2 + Math.cos(b) * 0.2);
    const c = blend(INKS[0][i], INKS[1][i], l.day.x), grey = (c[0] + c[1] + c[2]) / 3;
    inks.push(...c.map((x) => mix(x, grey, l.drain.x) * (1 + l.glow * 0.35 * (1 - l.day.x))));
  }
  return { points, inks };
}

/** Everything glass.js needs for one frame, read from where the page's elements really are right now. */
function scene(ui, dt) {
  const { l, main, lens } = ui;
  if (!main.isConnected) return null;
  const rest = blend(...PANE, l.day.x), lit = blend(...LIT, l.day.x);
  const playing = main.dataset.phase === 'playing';
  ui.o = ui.fx.getBoundingClientRect(); // the same box as the canvas, which stays put when a short screen scrolls
  const stage = rect(ui, ui.stage), half = stage.w / 2, R = half * l.size.x, w = l.wob.x;
  const c = l.centre = { x: stage.x + half, y: stage.y + half, R };
  const boxes = [], pane = (el, fill, r, goo = 0, row = null) => {
    const b = row ? within(rect(ui, el), row, ui.canvas.clientWidth) : rect(ui, el);
    if (b.w > 2 && b.h > 2) boxes.push({ ...b, r, goo, fill });
    return b;
  };
  let blob = [0, 0, 0, 0], send = blob;
  if (ui.scale.clientHeight > 8) {
    const t = pane(ui.scale, rest, 40), cell = t.w / 6, speed = Math.min(1, Math.abs(l.flow));
    const cw = cell / 2 - 3 + speed * cell * 0.34;
    blob = [t.x + cell * (0.5 + l.at.x), t.y + t.h / 2, cw * l.size.x, (t.h / 2 - 3) * (1 - speed * 0.3)];
  }
  if (playing) {
    pane(ui.slot, blend(rest, RED, l.sour.x * 0.4), 40, 10);
    pane(ui.skip, rest, 40, 10);
    const g = rect(ui, ui.go);
    send = [g.x + g.w / 2, g.y + g.h / 2, g.w / 2, g.h / 2];
    const row = rect(ui, ui.list);
    for (const li of ui.list.children) pane(li, li.getAttribute('aria-selected') === 'true' ? BLUE : rest, 40, 4, row);
  } else {
    pane(ui.$('.fact'), rest, 26);
    pane(ui.share, BLUE, 40);
  }
  pane(ui.$('.status'), rest, 40);
  if (!playing || main.dataset.shelf === 'log') {
    const row = playing ? rect(ui, ui.log) : null;
    for (const li of ui.log.children) if (li.style.visibility !== 'hidden') pane(li, rest, 40, 4, row);
  }
  // A refused guess strains at the field's surface and is pulled back in.
  if (l.strain.x > 0.5) { const b = rect(ui, ui.slot); boxes.push({ x: b.x + b.w * 0.18, w: b.w * 0.64, y: b.y - l.strain.x, h: b.h, r: 30, goo: 30, fill: rest }); }
  if (l.drop) { const d = l.drop, W = d.w * d.k * (1 - d.long * 0.18), H = d.h * d.k * (1 + d.long * 0.3); boxes.push({ x: d.x - W / 2, y: d.y - H / 2, w: W, h: H, r: 40, goo: d.goo, fill: blend(rest, RED, d.red) }); }

  const [x, y] = lens.at(lens.z), W = lens.w * lens.z, H = lens.h * lens.z;
  return {
    w: ui.canvas.clientWidth, h: ui.canvas.clientHeight, mesh: mesh(l, dt), boxes, blob, lit, send, paper: [...blend(...PAPER, l.day.x), touch.matches ? (playing ? ui.keyboard.full : ui.canvas.clientHeight) : 0], accent: BLUE, drop: !!l.drop,
    lens: [c.x, c.y, R * (1 + w), R * (1 - w)],
    crop: [-x / W, -y / H, lens.size / W, lens.size / H],
    handle: [l.tilt.x, R * 0.6, clamp(R * 0.075, 9, 15), l.grip.x],
    light: [Math.cos(l.light.x), Math.sin(l.light.x)],
    floats: { uDay: l.day.x, uMelt: l.melt.x, uBulge: l.bulge.x, uHeat: clamp(l.heat.x + l.sting.x, 0, 1), uFrost: l.frost, uGlow: l.glow, uSheen: l.sheen },
  };
}

/** The lens is touched at a point on the page: rings run out from there. */
const poke = (ui, x, y, strength) => ui.l.glass?.ripple(x, y, strength);
const wake = (ui, ms) => ui.l.glass?.wake(ms);

/** The blue button swells out of the field when there's something to send, and gives under a finger. */
function put(ui) {
  const { l } = ui, k = Math.max(0, l.arm.x);
  ui.go.style.transform = `scale(${k * (1 - (l.push ?? 0) * 0.14)})`;
  ui.go.style.visibility = k < 0.05 ? 'hidden' : 'visible';
  wake(ui);
}

/** Pulling back sets the whole background moving, as if the camera did. */
const surge = (ui, x = 1) => { if (!calm.matches) { ui.l.surge.x = x; ui.l.surge.to(0); } };

/** The liquid in the ladder follows the lens itself, stretching with its speed. */
function pour(ui) {
  const { l } = ui, to = ui.main.dataset.phase === 'playing' ? ui.lens.step() : Math.min(5, ui.lens.step());
  l.at.to(to);
  wake(ui, 300);
}

function bead(ui, word) {
  const el = document.createElement('div'), s = rect(ui, ui.slot);
  el.className = 'bead';
  el.textContent = word;
  el.style.maxWidth = s.w + 'px';
  ui.fx.append(el);
  const w = el.offsetWidth;
  const d = { el, w, h: 44, x: s.x + w / 2, y: s.y + s.h / 2, k: 1, long: 0, goo: 26, red: 0, turn: 0 };
  d.put = () => { el.style.transform = `translate(${d.x}px,${d.y}px) translate(-50%,-50%) rotate(${d.turn}deg) scale(${d.k})`; wake(ui, 200); };
  d.end = () => { el.remove(); if (ui.l.drop === d) ui.l.drop = null; wake(ui, 200); };
  d.put();
  ui.l.drop = d;
  return d;
}

const swell = [{ opacity: 0, transform: 'scale(0)' }, { opacity: 1, transform: 'scale(1.05)', offset: 0.6 }, { opacity: 1, transform: 'scale(.985)', offset: 0.8 }, { opacity: 1, transform: 'none' }];

function rise(ui, delay) {
  wake(ui, delay + 1600);
  animate(ui.title, [{ opacity: 0, filter: 'blur(16px)', transform: 'translateY(-34px) scale(.9)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: 700, delay, fade: true });
  animate(ui.$('.sub'), [{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none' }], { duration: 480, delay: delay + 160, fade: true });
  [ui.$('.fact'), ui.share].forEach((el, i) => animate(el, swell, { duration: 620, delay: delay + 260 + i * 130, fade: true, easing: 'ease-out' }));
}

function lose(ui) {
  // The lens mists over, sags off its handle and spreads flat; the Photo clears slowly underneath.
  const { l, lens } = ui;
  l.heat.to(0.5, { k: 12, c: 7 });
  l.drain.to(0.75);
  l.tilt.to(1.5, { k: 16, c: 3.4 });
  l.grip.to(0, { k: 6, c: 5 });
  tone(174, 1.8, 0.08, { to: 87 }); puff(700, 1.6, 0.05, { to: 160, q: 0.6 });
  lens.to(1, 1900, ease.sine);
  run(2300, (t) => { l.frost = Math.sin(Math.PI * Math.min(1, t * 1.02)) ** 0.8 * 0.8; if (t === 1) l.frost = 0; wake(ui, 100); }, { curve: ease.linear });
  run(1500, (t) => { l.melt.set(t); }, { delay: 700, curve: ease.inOut });
  rise(ui, 1500);
}

/**
 * Loads the Photo into the lens. The rest of the page doesn't wait: until it arrives the glass is dark. If it can't
 * be had, the lens opens anyway and says so, and asks again on a tap or when the connection comes back.
 */
function fetchPhoto(ui) {
  const { l, img, main, lost, again } = ui;
  if (l.fetching) return;
  l.fetching = true;
  again.textContent = 'Trying…';
  img.src = ui.src;
  const settled = (missing) => {
    l.fetching = false;
    if (!main.isConnected) return false;
    if (!missing && document.activeElement === again) (ui.input.readOnly ? ui.title : ui.input).focus({ preventScroll: true });
    l.missing = missing;
    lost.hidden = !missing;
    ui.stage.classList.toggle('empty', missing);
    again.textContent = 'Try again';
    wake(ui, 400);
    l.arrive?.();
    l.arrive = null;
    return true;
  };
  img.decode().then(() => settled(false) && l.glass?.load(img), () => settled(true));
}

export default {
  build(ui) {
    const canvas = document.createElement('canvas');
    canvas.className = 'glass';
    canvas.setAttribute('aria-hidden', 'true');
    ui.main.prepend(canvas);
    ui.canvas = canvas;
    ui.scale.innerHTML = '<span><b></b><i></i></span>'.repeat(6);
    const on = () => wake(ui, 200), over = ui.main;
    const spring = (x, opts) => new Spring(x, { on, ...opts });
    ui.l = {
      day: spring(isDay() ? 1 : 0, { k: 160, c: 25, lo: 0, hi: 1 }),
      time: Math.random() * 60, surge: spring(0, { k: 5, c: 4.4, lo: 0, hi: 1 }), drain: spring(0, { k: 6, c: 5, lo: 0, hi: 1 }),
      glass: Glass.on(canvas), gone: new AbortController(), drop: null, flow: 0, frost: 0, glow: 0, sheen: 0,
      size: spring(1, { k: 150, c: 13, lo: 0.02, hi: 1.02 }),
      wob: spring(0, { k: 210, c: 7, lo: -0.09, hi: 0.09 }),
      bulge: spring(0, { k: 150, c: 9, lo: -0.28, hi: 0.72 }),
      melt: spring(0, { k: 60, c: 11, lo: 0, hi: 1 }),
      tilt: spring(0.73, { k: 90, c: 7 }),
      grip: spring(1, { k: 110, c: 12, lo: 0, hi: 1 }),
      light: spring(-2.2, { k: 40, c: 11 }),
      heat: spring(0, { k: 30, c: 9, lo: 0, hi: 1 }),
      sting: spring(0, { k: 26, c: 9, lo: 0, hi: 1 }),
      arm: spring(0, { k: 420, c: 24, lo: 0, hi: 1.15, on: () => put(ui) }),
      sour: spring(0, { k: 60, c: 14, lo: 0, hi: 1 }),
      strain: spring(0, { k: 330, c: 15, lo: 0, hi: 34 }),
      at: spring(0, { k: 300, c: 21, lo: -0.1, hi: 5.1, on: () => { ui.l.flow = ui.l.at.v / 9; wake(ui, 200); } }),
    };
    const { l } = ui;
    ui.again.addEventListener('click', () => fetchPhoto(ui));
    addEventListener('online', () => l.missing && fetchPhoto(ui), { signal: l.gone.signal });
    if (!l.glass) { canvas.hidden = true; over.classList.add('flat'); fetchPhoto(ui); return; }
    // A phone may take the graphics context away while the page is in the background. The plain look stands in.
    l.glass.lostTo = (lost) => { over.classList.toggle('flat', lost); canvas.hidden = lost; wake(ui, 400); };
    l.glass.start((dt) => scene(ui, dt));
    ui.lens.watch.push(() => pour(ui));
    fetchPhoto(ui);
    // The first scene places the lens, which everything after this leans on.
    l.glass.render(performance.now());
    const theme = () => { l.day.to(isDay() ? 1 : 0); wake(ui, 600); };
    dark.addEventListener('change', theme, { signal: l.gone.signal });
    l.themed = new MutationObserver(theme);
    l.themed.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    l.resize = new ResizeObserver(() => wake(ui, 100));
    l.resize.observe(over);
    for (const row of [ui.list, ui.log, over]) row.addEventListener('scroll', () => wake(ui, 100));
    // Light follows the pointer round the rim; the lens itself gives under a touch.
    over.addEventListener('pointermove', (e) => {
      if (!l.centre || calm.matches) return;
      const o = over.getBoundingClientRect(), a = Math.atan2(e.clientY - o.y - l.centre.y, e.clientX - o.x - l.centre.x);
      l.light.to(l.light.x + Math.atan2(Math.sin(a - l.light.x), Math.cos(a - l.light.x)));
    });
    ui.view.addEventListener('pointerdown', (e) => {
      const o = over.getBoundingClientRect();
      poke(ui, e.clientX - o.x, e.clientY - o.y, 9);
      l.wob.kick(0.5);
      bloop(210, 330, 0.1, 0.08);
    });
  },
  stop(ui) { ui.l.gone.abort(); ui.l.resize?.disconnect(); ui.l.themed?.disconnect(); ui.l.glass?.stop(); },
  draw(ui, s) {
    s.steps.forEach((step, i) => {
      const cell = ui.scale.children[i];
      cell.className = 'is-' + step.kind;
      cell.firstChild.textContent = step.zoom;
    });
    const { l } = ui;
    if (s.phase === 'playing') l.heat.to(HEAT[s.spent]);
    if (!ui.screen) {
      l.heat.set(s.phase === 'playing' ? HEAT[s.spent] : s.phase === 'lost' ? 0.5 : 0);
      l.drain.set(s.phase === 'lost' ? 0.75 : 0);
      l.at.set(ui.lens.step());
      l.arm.set(s.text ? 1 : 0);
      if (s.phase !== 'playing') { l.melt.set(1); l.grip.set(0); }
    }
  },
  layout(ui) { wake(ui, 700); },
  open(ui) {
    const { l } = ui;
    if (calm.matches || !l.glass) return;
    // One drop lands, swells into the lens, and its handle is drawn out like a thread.
    l.size.set(0.06); l.grip.set(0); l.tilt.set(2.1);
    l.arrive = () => {
      l.size.to(1, { k: 95, c: 9.5 });
      l.wob.kick(1.1); l.bulge.x = 0.7; l.bulge.to(0, { k: 60, c: 7 });
      after(260, () => { l.grip.to(1); l.tilt.to(0.73, { k: 46, c: 6 }); });
      after(60, () => l.centre && poke(ui, l.centre.x, l.centre.y, 16));
      after(1100, () => { Object.assign(l.size, { k: 150, c: 13 }); Object.assign(l.bulge, { k: 150, c: 9 }); Object.assign(l.tilt, { k: 90, c: 7 }); });
    };
    [ui.scale, ui.slot, ui.skip].forEach((el, i) => animate(el, swell, { duration: 640, delay: 240 + i * 90, easing: 'ease-out' }));
    wake(ui, 2600);
  },
  key(ui, grew) {
    const { l } = ui, s = rect(ui, ui.slot), n = ui.input.value.length;
    l.arm.to(n ? 1 : 0);
    // The livelier the glass, the fewer Tries are left.
    poke(ui, Math.min(s.x + 26 + n * 11, s.x + s.w - 10), s.y + s.h / 2, (grew ? 3 : 2) + ui.screen.spent * 0.9);
    l.bulge.kick(grew ? 0.35 + ui.screen.spent * 0.08 : -0.4);
    bloop(grew ? 420 + n * 26 : 380, grew ? 620 + n * 30 : 260, 0.05, 0.07);
  },
  suggestion(ui, li, i) { animate(li, swell, { duration: 380, delay: i * 34, easing: 'ease-out', fade: true }); wake(ui, 700); },
  pick(ui) {
    const { l } = ui, a = ui.picked, b = ui.input.getBoundingClientRect();
    l.arm.to(1); l.wob.kick(-0.3);
    if (a) {
      animate(ui.input, [{ transform: `translate(${a.x - b.x}px,${a.y - b.y}px)`, opacity: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 300 });
      poke(ui, a.x + a.width / 2 - ui.o.x, a.y + a.height / 2 - ui.o.y, 8);
    }
    bloop(330, 740, 0.12, 0.12);
  },
  press: {
    go(ui, x) { ui.l.push = x; put(ui); },
    skip(ui, x) { ui.skip.style.transform = `scale(${1 - x * 0.035},${1 - x * 0.14})`; wake(ui); },
    share(ui, x) { ui.share.style.transform = `scale(${1 - x * 0.03},${1 - x * 0.12})`; wake(ui); },
  },
  refuse(ui) {
    const { l } = ui, s = rect(ui, ui.slot);
    ui.go.tap();
    l.strain.kick(620);
    if (!calm.matches) { l.sour.x = 1; l.sour.to(0); }
    poke(ui, s.x + s.w / 2, s.y + s.h / 2, 5);
    animate(ui.hint, [{ opacity: 0, transform: 'translateY(-10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, fade: true });
    animate(ui.input, [{ transform: 'none' }, { transform: 'translateY(-11px)', offset: 0.3 }, { transform: 'translateY(3px)', offset: 0.65 }, { transform: 'none' }], { duration: 360, easing: 'ease-out' });
    bloop(260, 150, 0.16, 0.2);
  },
  turn(ui, { beat, word, next, over, last, row, land }) {
    const { l, lens } = ui;
    if (beat === 'skip') {
      // You lift the glass away yourself: one long, quiet swell.
      land();
      if (over) return lose(ui);
      surge(ui);
      lens.to(next.zoom, 1050, ease.sine);
      run(1050, (t) => { const s = Math.sin(Math.PI * t); l.size.set(1 - 0.1 * s); l.bulge.set(0.34 * s * (1 - t * 0.4)); l.tilt.set(0.73 - 0.24 * s); }, { curve: ease.linear });
      l.light.to(l.light.x + 1.5);
      bloop(240, 420, 0.7, 0.07); puff(500, 0.9, 0.05, { to: 1100, q: 0.5 });
      animate(row(), swell, { duration: 460, delay: 380, easing: 'ease-out', fade: true });
      return;
    }

    ui.go.tap();
    l.arm.to(0);
    if (calm.matches || !l.glass || l.glass.lost) return after(140, () => { land(); lens.to(next.zoom, 1); if (over) { l.melt.set(1); l.grip.set(0); if (beat === 'miss') l.heat.set(0.5); } });

    // The guess pinches off the field and climbs into the lens.
    const d = bead(ui, word), from = { x: d.x, y: d.y };
    // Read live: the lens may still be sliding as the keyboard opens or shuts.
    const goal = { get x() { return l.centre.x; }, get y() { return l.centre.y + l.centre.R * 0.42; } };
    const climb = 330, hold = last ? 330 : 120;
    bloop(260, 720, 0.26, 0.13);
    run(climb, (t) => {
      d.x = mix(from.x, goal.x, ease.sine(t)); d.y = mix(from.y, goal.y, t); d.long = Math.sin(Math.PI * t);
      d.put();
    }, { curve: (t) => 1 - (1 - t) ** 2.4 });
    after(climb * 0.62, () => { l.wob.kick(0.7); l.bulge.kick(1.6); });
    // Held under the glass while it makes up its mind.
    run(hold, (t) => { d.x = goal.x; d.y = goal.y; d.k = 1 + 0.07 * Math.sin(Math.PI * t * (last ? 3 : 1)); d.put(); }, { delay: climb, curve: ease.linear });

    after(climb + hold, () => {
      land();
      if (beat === 'hit') {
        // Taken in. The rim lights all the way round, then the glass lets go and spreads to show everything.
        const c = { get x() { return l.centre.x; }, get y() { return l.centre.y; } };
        d.goo = 60;
        run(420, (t) => { d.k = 1 - t; d.x = c.x; d.y = mix(goal.y, c.y, t); d.put(); d.el.style.opacity = 1 - t * 1.6; }, { curve: ease.in, done: d.end });
        after(230, () => { poke(ui, c.x, c.y, 26); l.wob.kick(1.5); l.bulge.kick(5); });
        run(1500, (t) => { l.glow = Math.sin(Math.PI * Math.min(1, t * 1.05)); l.sheen = -1.6 + t * 11; if (t === 1) l.glow = 0; wake(ui, 100); }, { curve: ease.linear });
        l.heat.to(0); surge(ui);
        lens.to(1, 1500, ease.inOut, { delay: 240 });
        run(900, (t) => l.melt.set(t), { delay: 900, curve: ease.inOut });
        run(500, (t) => l.grip.set(1 - t), { delay: 850, curve: ease.inOut });
        after(1750, () => poke(ui, c.x, c.y, 12));
        [392, 494, 587, 784].forEach((hz, i) => { tone(hz, 1.2, 0.055, { delay: 0.25 + i * 0.11 }); bloop(hz * 1.5, hz * 2, 0.09, 0.05, 0.25 + i * 0.11); });
        return rise(ui, 1250);
      }
      // Spat out: it turns red, drops off the lens and lands in the log, and the recoil throws you back a step.
      l.sting.x = 0.55; l.sting.to(0);
      poke(ui, d.x, d.y, last ? 26 : 19);
      l.bulge.kick(9.5); l.wob.kick(-1.5); l.tilt.kick(-5); l.size.kick(-1.5);
      bloop(300, 90, 0.26, 0.26); puff(900, 0.12, 0.12, { to: 300 });
      const li = row(), rest = rect(ui, li), seen = !over && rest.w > 0;
      if (seen) li.style.visibility = 'hidden';
      const b = seen ? { x: rest.x + rest.w / 2, y: rest.y + rest.h / 2, k: 0.72 } : { x: d.x - 20, y: d.y + 420, k: 0.5 };
      const a = { x: d.x, y: d.y };
      run(520, (t) => {
        d.red = Math.min(1, t * 5, seen ? (1 - t) * 3 : 1); d.el.style.color = d.red > 0.5 ? '#fff' : '';
        d.x = mix(a.x, b.x, t); d.y = mix(a.y, b.y, t ** 2.2) - 22 * Math.sin(Math.PI * Math.min(1, t * 2.2)) * (t < 0.46 ? 1 : 0);
        d.k = mix(1, b.k, t); d.long = Math.sin(Math.PI * t) * 1.1;
        if (!seen) d.el.style.opacity = 1 - t;
        d.put();
      }, { curve: ease.linear, done() {
        d.end();
        if (!seen) return;
        li.style.visibility = '';
        poke(ui, b.x, b.y, 8);
        bloop(500, 240, 0.08, 0.1);
        animate(li, [{ transform: 'scale(1.18,.66)' }, { transform: 'scale(.93,1.12)', offset: 0.45 }, { transform: 'none' }], { duration: 340, easing: 'ease-out' });
      } });
      if (over) return lose(ui);
      surge(ui, 0.8);
      lens.to(next.zoom, 950, ease.expo, { delay: 50 });
    });
  },
  shared(ui) {
    const s = rect(ui, ui.share);
    poke(ui, s.x + s.w / 2, s.y + s.h / 2, 16);
    bloop(440, 880, 0.12, 0.12); bloop(660, 1200, 0.1, 0.08, 0.08);
  },
};
