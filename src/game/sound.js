// Small synthesized sounds and matching haptics. Nothing plays before a tap or key press.
let audio, noise, muted = false, until = 0, timer = 0, asleep = false;
const QUIET = 3000; // ms of silence before the sound hardware is let go

export const setMuted = (on) => { muted = on; };

function ready() {
  if (muted || !navigator.userActivation?.hasBeenActive) return false;
  audio ??= new AudioContext();
  if (asleep || audio.state !== 'running') audio.resume();
  asleep = false;
  if (!noise) {
    noise = audio.createBuffer(1, audio.sampleRate / 2, audio.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return true;
}

/** Lets the audio hardware sleep once the last sound has died away. */
function rest(end) {
  until = Math.max(until, end);
  clearTimeout(timer);
  timer = setTimeout(() => { asleep = true; audio.suspend(); }, (until - audio.currentTime) * 1000 + QUIET);
}

function out(gain, at, long) {
  rest(at + long);
  const g = audio.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0004, at + long);
  g.connect(audio.destination);
  return g;
}

/** A filtered puff of noise: clicks, blades, footsteps, paper. */
export function puff(hz, long = 0.04, gain = 0.2, { delay = 0, q = 1.2, to = hz } = {}) {
  if (!ready()) return;
  const at = audio.currentTime + delay, s = audio.createBufferSource(), f = audio.createBiquadFilter();
  s.buffer = noise;
  f.type = 'bandpass'; f.Q.value = q;
  f.frequency.setValueAtTime(hz, at);
  f.frequency.exponentialRampToValueAtTime(to, at + long);
  s.connect(f).connect(out(gain, at, long));
  s.start(at, Math.random() * 0.2); s.stop(at + long);
}

/** A pitched knock or note. */
export function tone(hz, long = 0.12, gain = 0.1, { delay = 0, to = hz, type = 'sine' } = {}) {
  if (!ready()) return;
  const at = audio.currentTime + delay, o = audio.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(hz, at);
  o.frequency.exponentialRampToValueAtTime(to, at + long);
  o.connect(out(gain, at, long));
  o.start(at); o.stop(at + long);
}

export function buzz(pattern) {
  if (!muted && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(pattern);
}
