// Tiny piano sampler on the Web Audio API (replaces Tone.js, ~350 KB).
// Three recorded notes are pitch-shifted to cover the scale.

const SAMPLES = { C4: 60, A4: 69, C5: 72 };
const BASE = './assets/audio/';

// Same scale as the original game: C4 D4 E4 G4 A4 B4 C5.
export const KEY_NOTES = [60, 62, 64, 67, 69, 71, 72];

let ctx = null;
let master = null;
let buffers = null; // [{ midi, buffer }]
let loading = null;
let applause = null;
let enabled = true;

export function setEnabled(on) {
  enabled = on;
  if (master && ctx) master.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.02);
}

export function isEnabled() {
  return enabled;
}

/** Must be called from a user gesture (browsers block audio before that). */
export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return Promise.resolve();
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = enabled ? 0.8 : 0;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  if (!loading) loading = loadAll();
  return loading;
}

/** Pause/resume all sound, e.g. while an ad plays or the tab is hidden. */
export function suspend() {
  if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
}
export function resume() {
  if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
}

async function fetchBuffer(name) {
  const res = await fetch(BASE + name);
  const data = await res.arrayBuffer();
  return new Promise((resolve, reject) => ctx.decodeAudioData(data, resolve, reject));
}

async function loadAll() {
  try {
    const entries = await Promise.all(
      Object.entries(SAMPLES).map(async ([name, midi]) => ({ midi, buffer: await fetchBuffer(`${name}.mp3`) })),
    );
    buffers = entries;
    applause = await fetchBuffer('applause.mp3').catch(() => null);
  } catch {
    buffers = null; // no sound, game keeps working
  }
}

function nearest(midi) {
  let best = buffers[0];
  for (const b of buffers) if (Math.abs(b.midi - midi) < Math.abs(best.midi - midi)) best = b;
  return best;
}

export function playNote(midi, { when = 0, velocity = 0.7, duration = 1.2 } = {}) {
  if (!enabled || !ctx || !buffers) return;
  const s = nearest(midi);
  const src = ctx.createBufferSource();
  src.buffer = s.buffer;
  src.playbackRate.value = Math.pow(2, (midi - s.midi) / 12);
  const g = ctx.createGain();
  const t = ctx.currentTime + when;
  g.gain.setValueAtTime(velocity, t);
  g.gain.setTargetAtTime(0, t + duration * 0.6, duration * 0.25);
  src.connect(g).connect(master);
  src.start(t);
  src.stop(t + duration + 1);
}

export function playKey(index) {
  playNote(KEY_NOTES[index] ?? 60, { velocity: 0.45, duration: 0.5 });
}

export function playSuccess() {
  [60, 64, 67, 72].forEach((m, i) => playNote(m, { when: i * 0.1, velocity: 0.45, duration: i === 3 ? 0.5 : 0.25 }));
}

export function playError() {
  // Dissonant low cluster (C2 + F#2), like the original.
  playNote(36, { velocity: 0.6, duration: 0.4 });
  playNote(42, { velocity: 0.6, duration: 0.4 });
}

export function playVictory() {
  [60, 64, 67, 72].forEach((m, i) => playNote(m, { when: i * 0.1, velocity: 0.45, duration: 0.3 }));
  [60, 64, 67, 72].forEach((m) => playNote(m, { when: 0.4, velocity: 0.4, duration: 1.8 }));
}

export function playApplause() {
  if (!enabled || !ctx || !applause) return;
  const src = ctx.createBufferSource();
  src.buffer = applause;
  const g = ctx.createGain();
  g.gain.value = 0.5;
  src.connect(g).connect(master);
  src.start();
}

/** Plays one key's note now (used to sync melodies with visuals). */
export function playKeySoft(index, velocity = 0.4) {
  playNote(KEY_NOTES[index] ?? 60, { velocity, duration: 0.45 });
}

/** Soft major chord that resolves a word's melody. */
export function playResolve(pangram = false) {
  const chord = pangram ? [60, 64, 67, 72, 76] : [60, 67, 72];
  chord.forEach((m, i) => playNote(m, { when: i * 0.03, velocity: 0.3, duration: 1.1 }));
  if (pangram) [79, 84].forEach((m, i) => playNote(m, { when: 0.25 + i * 0.12, velocity: 0.28, duration: 0.9 }));
}

/** Gentle little motif for rank-ups. */
export function playRankUp() {
  [67, 72, 76].forEach((m, i) => playNote(m, { when: i * 0.09, velocity: 0.28, duration: 0.6 }));
}
