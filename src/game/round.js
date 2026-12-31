// Plays one Puzzle on the page. The rules decide what happens and what every screen says; this carries input to
// them, keeps one set of elements alive for the whole round, and hands each beat to choreography.js.
import { Spring, animate, calm, drop, flip, settle } from './motion.js';
import { Lens } from './lens.js';
import { buzz, setMuted } from './sound.js';
import { Keyboard } from './keyboard.js';
import look from './choreography.js';
import { fold, recordOf, stateOf } from './rules';
import { formatDuration, nextLocalMidnight } from '../lib/puzzle';
import { shareResults } from '../lib/share';

export { setMuted };

const MARK = {
  hit: '<circle cx="6" cy="6" r="4.6" fill="currentColor" stroke="none"/>',
  miss: '<path d="M2.6 2.6l6.8 6.8M9.4 2.6 2.6 9.4"/>',
  skip: '<path d="M2 6h8"/>',
};
const mark = (kind) => `<svg class="mark" viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">${MARK[kind]}</svg>`;

const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ZOOM_OUT = icon('<circle cx="10.5" cy="10.5" r="6.8"/><path d="M15.6 15.6 21 21M7.6 10.5h5.8"/>');
const SEND = icon('<path d="M12 19V5.5M6 11.2l6-6 6 6"/>');
const SHARE = icon('<path d="M12 14.5V3.5M8 7l4-4 4 4M7.5 10.5h-2v10h13v-10h-2"/>');

const SKELETON = `
<header class="top"><div><h1>Close Call</h1><p class="meta"><span class="number"></span> <span class="date"></span></p></div><p class="status"></p></header>
<section class="camera" aria-label="Today’s photo"><div class="stage"><div class="view"><img draggable="false"></div><div class="lost" role="alert" hidden><p>The photo didn’t load. Check your connection.</p><button class="again" type="button">Try again</button></div></div><span class="readout" aria-hidden="true"></span></section>
<div class="scale" aria-hidden="true"></div>
<ol class="log" aria-label="Your guesses"></ol>
<div class="shelf"><ul id="suggestions" class="suggestions" role="listbox" aria-label="Suggestions" hidden></ul><p class="hint" role="status"></p></div>
<div class="dock"><form class="guess" autocomplete="off"><label class="sr" for="guess">Your guess</label><div class="slot"><input id="guess" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="suggestions" placeholder="Which animal is it?" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" maxlength="60"></div><button class="go" type="submit" aria-label="Guess">${SEND}</button></form>
<button class="skip" type="button" aria-label="Zoom out without guessing">${ZOOM_OUT}<span>Zoom out without guessing</span></button></div>
<section class="result" hidden><h2 tabindex="-1"></h2><p class="sub"></p><aside class="fact"><h3>Did you know?</h3><p></p></aside><button class="share" type="button">${SHARE}<span>Share</span></button><textarea class="manual" readonly aria-label="Your result to copy" hidden></textarea><p class="credit"></p><p class="countdown"><span>Next photo in</span> <time></time></p></section>
<div class="fx" aria-hidden="true"></div>
<p class="sr say" aria-live="polite"></p>`;

const el = (tag, cls, html = '') => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });

const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };

/** A button's travel: 0 at rest, 1 held down, overshooting on release. Works for keys as well as fingers. */
function press(button, on) {
  const s = new Spring(0, { k: 620, c: 20, on });
  const down = () => s.to(1, { k: 1400, c: 60 }), up = () => s.goal && s.to(0, { k: 620, c: 20 });
  button.addEventListener('pointerdown', down);
  for (const type of ['pointerup', 'pointercancel', 'pointerleave', 'keyup', 'blur']) button.addEventListener(type, up);
  button.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && down());
  button.tap = () => { s.x = 0.8; s.to(0, { k: 620, c: 20 }); };
}

export function startRound(root, { rules, puzzle, photo, focus, src, record, onRecord, onToast, onExpire }) {
  let state = stateOf(record);
  const call = (event) => {
    const reply = rules(state, event, puzzle);
    state = reply.state;
    return reply;
  };
  const main = el('main', 'game', SKELETON);
  const $ = (s) => main.querySelector(s);
  root.replaceChildren(main);
  const ui = {
    main, src, onToast, deal: { puzzle, photo, focus }, screen: null,
    stage: $('.stage'), view: $('.view'), img: $('img'), scale: $('.scale'),
    form: $('.guess'), slot: $('.slot'), input: $('input'), go: $('.go'), list: $('.suggestions'), hint: $('.hint'), skip: $('.skip'),
    lost: $('.lost'), again: $('.again'), log: $('.log'), result: $('.result'), title: $('h2'), share: $('.share'), fx: $('.fx'), $,
  };
  // Only a finished round runs out at midnight: one still being played is the player's to finish.
  let clock = 0;
  const countDown = () => {
    const midnight = nextLocalMidnight(new Date()).getTime();
    const tick = () => {
      put($('time'), formatDuration(midnight - Date.now()));
      if (Date.now() < midnight) return;
      clearInterval(clock);
      onExpire();
    };
    clock = setInterval(tick, 1000);
    tick();
  };

  const sized = new ResizeObserver(() => newest());
  ui.lens = new Lens(ui.view, ui.img, ui.deal);
  const { screen } = call({ kind: 'show' });
  ui.lens.limit = ui.lens.z = screen.zoom;
  ui.lens.place();
  look.build(ui, screen);
  ui.keyboard = new Keyboard(ui, () => look.layout(ui));
  drawField(screen);
  drawRound(screen);
  wire();
  ui.keyboard.home();
  if (screen.phase === 'playing') look.open(ui, screen);
  else reveal(screen);

  /* ---------- drawing: text and attributes only, so no element is ever replaced mid-animation ---------- */

  function drawField(s) {
    const { input, list, hint } = ui;
    if (input.value !== s.text) input.value = s.text;
    input.readOnly = s.phase !== 'playing';
    put(hint, s.hint);
    const old = new Map([...list.children].map((li) => [li.dataset.name, li]));
    list.hidden = !s.items.length;
    input.setAttribute('aria-expanded', String(!list.hidden));
    if (s.active >= 0) input.setAttribute('aria-activedescendant', 'suggestion-' + s.active);
    else input.removeAttribute('aria-activedescendant');
    const now = s.items.map((item, i) => {
      let li = old.get(item);
      if (!li) {
        li = el('li', '');
        li.setAttribute('role', 'option');
        li.dataset.name = li.textContent = item;
        li.fresh = true;
      }
      li.id = 'suggestion-' + i;
      li.setAttribute('aria-selected', String(i === s.active));
      return li;
    });
    // Leave survivors where they are when the order already matches.
    if (now.length !== list.children.length || now.some((li, i) => list.children[i] !== li)) list.replaceChildren(...now);
    now.filter((li) => li.fresh).forEach((li, i) => { li.fresh = false; look.suggestion?.(ui, li, i); });
    if (s.active >= 0) now[s.active].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    main.dataset.shelf = s.items.length ? 'items' : s.hint ? 'hint' : 'log';
    main.classList.toggle('armed', !!s.text);
  }

  function drawRound(s) {
    const { log } = ui;
    main.dataset.phase = s.phase;
    main.dataset.spent = s.spent;
    put($('.number'), s.number);
    put($('.date'), s.date);
    put($('.status'), s.status);
    put($('.readout'), s.readout);
    if (ui.img.alt !== s.alt) ui.img.alt = s.alt;
    s.log.slice(log.children.length).forEach((row) => {
      const li = el('li', 'is-' + row.kind, `<span class="n">${row.number}</span><span class="z">${row.zoom}</span><span class="t"></span>${mark(row.kind)}`);
      li.querySelector('.t').textContent = row.text;
      log.append(li);
    });
    newest();
    look.draw?.(ui, s);
    ui.screen = s;
  }

  /** Brings the latest guess into view, and lets the arrow keys reach the rest when they don't all fit. */
  function newest() {
    const { log } = ui, more = log.scrollWidth - log.clientWidth;
    log.scrollLeft = more;
    if (more > 1) log.tabIndex = 0;
    else log.removeAttribute('tabindex');
  }

  function reveal(s) {
    const { form, result, title } = ui;
    form.hidden = $('.dock').hidden = $('.shelf').hidden = ui.scale.hidden = true;
    result.hidden = false;
    put(title, s.ending.title);
    put($('.sub'), s.ending.sub);
    put($('.fact p'), s.ending.fact);
    $('.fact').hidden = !s.ending.fact;
    put($('.credit'), s.ending.credit);
    countDown();
  }

  /* ---------- playing ---------- */

  function act(event) {
    // Acting during a beat lands it first, so nothing the player does is ever dropped or queued.
    if (event.kind === 'guess' || event.kind === 'skip') settle();
    const typed = ui.input.value;
    if (event.kind === 'pick') ui.picked = ui.list.children[event.n]?.getBoundingClientRect();
    const { beat, say, screen } = call(event);
    const from = ui.screen;
    drawField(screen);
    if (beat === 'refused') {
      buzz([12, 40, 12]);
      return look.refuse(ui);
    }
    if (beat === 'pick') return look.pick?.(ui);
    if (!['hit', 'miss', 'skip'].includes(beat)) return;
    onRecord(recordOf(state)); // saved before the animation, so leaving halfway can't win a Try back

    let landed = false;
    const over = screen.phase !== 'playing';
    /** The verdict: the moment the Try count, log and announcement change and the lens may open. */
    const land = () => {
      if (landed) return;
      landed = true;
      ui.lens.limit = screen.zoom;
      if (over) {
        const held = main.contains(document.activeElement) && document.activeElement !== document.body;
        flip([ui.stage], () => { ui.keyboard.away(); reveal(screen); drawRound(screen); ui.keyboard.fit(); }, 520);
        if (held) ui.title.focus({ preventScroll: true });
        scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
      } else {
        drawRound(screen);
      }
      $('.say').textContent = say;
      buzz(beat === 'hit' ? [20, 50, 20, 50, 60] : beat === 'miss' ? 30 : 12);
    };
    look.turn(ui, { beat, word: typed.trim(), from, next: screen, over, last: from.spent === 5, row: () => ui.log.lastElementChild, land });
  }

  function wire() {
    const { input, form, list, skip, share, go } = ui;
    const hold = (e) => e.preventDefault(); // keeps focus, and the keyboard, in the field
    let was = '';
    input.addEventListener('input', () => {
      const grew = input.value.length >= was.length;
      was = input.value;
      act({ kind: 'input', text: input.value, folded: fold(input.value) });
      look.key?.(ui, grew);
    });
    input.addEventListener('keydown', (e) => {
      const s = call({ kind: 'show' }).screen;
      if (!s.items.length) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); act({ kind: 'down' }); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); act({ kind: 'up' }); }
      else if (e.key === 'Enter' && s.active >= 0) { e.preventDefault(); act({ kind: 'pick', n: s.active }); }
      else if (e.key === 'Escape') act({ kind: 'close' });
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      act({ kind: 'guess', text: input.value.trim().toLowerCase() });
      was = input.value;
    });
    for (const type of ['pointerdown', 'mousedown']) for (const it of [go, list, skip]) it.addEventListener(type, hold);
    list.addEventListener('click', (e) => {
      const li = e.target.closest('li');
      if (!li) return;
      act({ kind: 'pick', n: [...list.children].indexOf(li) });
      input.focus({ preventScroll: true });
    });
    skip.addEventListener('click', () => act({ kind: 'skip' }));
    // Coming back to a half-typed guess brings its suggestions back too.
    input.addEventListener('focus', () => input.value && !input.readOnly && act({ kind: 'input', text: input.value, folded: fold(input.value) }));
    input.addEventListener('blur', () => setTimeout(() => main.isConnected && document.activeElement !== input && act({ kind: 'close' }), 120));
    // The log scrolls sideways by touch and arrow keys already; a mouse has a wheel, or can drag it.
    ui.log.addEventListener('wheel', (e) => {
      if (ui.log.scrollWidth <= ui.log.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      ui.log.scrollLeft += e.deltaY * (e.deltaMode ? 16 : 1);
    }, { passive: false });
    ui.log.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && e.buttons === 1) ui.log.scrollLeft -= e.movementX; });
    sized.observe(ui.log);
    press(go, (x) => look.press.go(ui, x));
    press(skip, (x) => look.press.skip(ui, x));
    press(share, (x) => look.press.share(ui, x));
    share.addEventListener('click', sendShare);
  }

  async function sendShare() {
    const text = ui.screen.ending.share;
    const did = await shareResults(text);
    if (did === 'aborted' || !main.isConnected) return;
    look.shared(ui);
    if (did === 'copied') onToast('Copied results to clipboard');
    if (did === 'failed') {
      const box = $('.manual');
      box.hidden = false;
      box.value = text;
      box.onfocus = () => box.select();
      onToast('Copy your result below');
    }
  }

  return () => {
    clearInterval(clock);
    settle();
    drop();
    sized.disconnect();
    ui.lens.stop();
    ui.keyboard.stop();
    look.stop(ui);
    main.remove();
  };
}
