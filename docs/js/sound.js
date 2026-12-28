// Tiny synthesised sound effects; no audio files needed.
let ctx, master;
const saved = Number(localStorage.getItem('kage.volume') ?? 70);
let volume = saved >= 0 && saved <= 100 ? saved : 70;
let beforeMute = volume || 70;

export const getVolume = () => volume;
/** 0-100, for music and effects together. */
export function setVolume(v) {
  volume = v;
  if (v) beforeMute = v;
  localStorage.setItem('kage.volume', String(v));
  if (master) master.gain.setTargetAtTime(gainOf(v), ctx.currentTime, 0.02);
}
export const toggleMute = () => setVolume(volume ? 0 : beforeMute);
const gainOf = (v) => (v / 70) ** 2; // squared, because hearing is not linear; 70 is the reference mix

// ---------- music: docs/music/<name>.mp3, silently skipped when the file is not there ----------
// Played from decoded buffers, because looping an <audio> element leaves an audible gap.
const VOLUME = { play: 0.4, title: 0.25 };
const files = Object.fromEntries(Object.keys(VOLUME).map((n) => [n,
  fetch(`./music/${n}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null)]));
const buffers = {};
let wanted = null, speed = 1, source = null, sourceName = null;

/** Switches the looping background track; null stops it dead. */
export function music(name) {
  if (name === wanted) return;
  wanted = name;
  speed = 1;
  applyMusic();
}
export function musicSpeed(rate) {
  speed = rate;
  if (source) source.playbackRate.value = rate;
}

function audio() {
  // Browsers keep sound off until the first click or key press.
  if (!ctx && !navigator.userActivation?.hasBeenActive) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = gainOf(volume);
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

async function applyMusic() {
  const name = wanted;
  if (source && sourceName !== name) { source.stop(); source = sourceName = null; }
  if (!name || source || !audio()) return;
  buffers[name] ??= files[name].then((data) => data && ctx.decodeAudioData(data)).catch(() => null);
  const buffer = await buffers[name];
  if (!buffer || source || wanted !== name) return; // things moved on while decoding
  const gain = ctx.createGain();
  gain.gain.value = VOLUME[name];
  source = ctx.createBufferSource();
  sourceName = name;
  source.buffer = buffer;
  source.loop = true;
  source.playbackRate.value = speed;
  source.connect(gain).connect(master);
  source.start();
}
for (const e of ['pointerup', 'keyup']) addEventListener(e, () => { if (!source) applyMusic(); });

function tone(freq, at, dur, vol = 0.12, type = 'triangle') {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur);
}

/** A burst of filtered noise. */
function hiss(at, dur, vol, freq, q) {
  const n = Math.ceil(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buf;
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  g.gain.value = vol;
  s.connect(f).connect(g).connect(master);
  s.start(ctx.currentTime + at);
}

/** A short hollow knock that drops in pitch. */
function pop(at, from, to, dur, vol) {
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur);
}

const SOUNDS = {
  pose: () => tone(520, 0, 0.05, 0.05),
  tick: () => tone(880, 0, 0.07, 0.08, 'square'),
  ok: () => { tone(660, 0, 0.12); tone(990, 0.08, 0.2); },
  start: () => [392, 523, 659].forEach((f, i) => tone(f, i * 0.12, 0.25)),
  // "Pa-ka-sha": latch pops, both doors clack open
  light: () => {
    hiss(0, 0.02, 0.9, 2600, 1.2);
    pop(0, 1500, 620, 0.045, 0.3);
    hiss(0.075, 0.018, 0.9, 3400, 1.4);
    pop(0.075, 1900, 900, 0.035, 0.26);
    hiss(0.095, 0.13, 0.55, 5200, 0.7);
  },
  call: () => { tone(740, 0, 0.18, 0.12, 'square'); tone(740, 0.22, 0.18, 0.12, 'square'); },
  result: () => { tone(330, 0, 0.1); tone(220, 0.14, 0.35); },
};

export function play(name) {
  try {
    if (!audio()) return;
    SOUNDS[name]();
  } catch { /* audio is optional */ }
}
