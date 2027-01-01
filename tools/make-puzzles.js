// Turns the themes into puzzles that can really be solved: bodies are placed so that their shadow looks
// like the theme, and that very shadow becomes the picture. Writes docs/shared/puzzles.js.
// usage: node tools/make-puzzles.js [effort, 1 = normal] [attempts.json]
// The attempts are saved to that file, and read from it instead of being made again if it is there.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import os from 'node:os';
import { THEMES, EASY_THEMES } from '../docs/shared/themes.js';
import { clampPos, makeStage } from '../docs/shared/stage.js';
import { quatNorm } from '../docs/shared/vec.js';
import { REJECTED } from './rejected.js';
import { solve, judge, overlap, onScreen, TOUCH } from './solve.js';

const LOOKED_AT = 6; // the best attempts, which somebody has looked at (see rejected.js) ...
const KEEP = 4;      // ... and how many of them are used, each on another stage
// How much a shadow looks like its theme (see judge); anything below GOOD, or in pieces, is dropped.
const GOOD = 0.8;
const worth = (f) => f.match - 2 * f.far - 0.15 * Math.max(0, f.rough - 1.1);
const isGood = (f) => worth(f) >= GOOD && f.whole > 0.98;
// By head count: attempts per theme, steps per body, and picture size (fewer bodies, smaller picture)
const PLAN = [null, [60, 6000, 0.9, 1.1], [200, 8000, 0.6, 0.85], [140, 8000, 0.68, 0.9], [100, 7000, 0.75, 0.95],
  [80, 7000, 0.8, 1], [65, 7000, 0.85, 1], [55, 7000, 0.88, 1], [45, 7000, 0.9, 1]];

const themesFor = (n) => (n === 1 ? EASY_THEMES : THEMES);
const unpack = (b) => ({ p: b.slice(0, 3).map((x) => x / 1000), q: quatNorm(b.slice(3, 7).map((x) => x / 1000)), b: b[7], i: b[8] ?? 0 });

if (!isMainThread) {
  parentPort.on('message', ({ theme, n, seed, scale, steps }) => {
    const t = themesFor(n).find((x) => x.id === theme), got = solve(t, n, seed, scale, steps);
    if (!got) return parentPort.postMessage(null);
    // Judge what will really be stored, after rounding
    const bodies = got.states.map((s) => [...s.p, ...s.q].map((x) => Math.round(x * 1000)).concat(s.b, s.i || []));
    const stage = makeStage(seed), states = bodies.map(unpack).map((s) => ({ ...s, p: clampPos(stage, s.p) }));
    const ok = overlap(states) <= TOUCH + 0.002 && states.every((s) => onScreen(stage, s.p));
    parentPort.postMessage(ok ? { theme, n, seed, scale, ...judge(t, scale, stage, states), bodies } : null);
  });
} else {
  const effort = Number(process.argv[2]) || 1, log = process.argv[3];
  const old = log && existsSync(log), jobs = [];
  if (!old) for (let n = 8; n >= 1; n--) for (const t of themesFor(n)) {
    const [tries, steps, lo, hi] = PLAN[n], count = Math.max(1, Math.round(tries * effort));
    for (let k = 0; k < count; k++) jobs.push({ theme: t.id, n, seed: 1000 + jobs.length * 7, steps, scale: lo + (hi - lo) * ((k + 0.5) / count) });
  }
  const found = old ? JSON.parse(readFileSync(log)) : [], total = jobs.length, started = Date.now();
  let done = 0;
  await Promise.all(Array.from({ length: Math.max(1, os.cpus().length - 2) }, () => new Promise((ok, no) => {
    const w = new Worker(new URL(import.meta.url));
    const next = () => { const j = jobs.shift(); if (j) w.postMessage(j); else w.terminate().then(ok); };
    w.on('message', (m) => {
      if (m) found.push(m);
      if (++done % 200 === 0) console.log(`${done}/${total} ${Math.round((Date.now() - started) / 1000)}s`);
      next();
    });
    w.on('error', no);
    next();
  })));
  if (log && !old) writeFileSync(log, JSON.stringify(found));

  const out = {};
  for (let n = 1; n <= 8; n++) {
    const line = [];
    for (const t of themesFor(n)) {
      const all = found.filter((f) => f.theme === t.id && f.n === n).sort((a, b) => worth(b) - worth(a)), kept = all.filter(isGood).slice(0, LOOKED_AT).filter((f) => !REJECTED.has(`${n}/${t.id}/${f.seed}`)).slice(0, KEEP);
      if (kept.length) (out[n] ??= {})[t.id] = kept.map((f) => [f.seed, Math.round(f.scale * 1000), ...f.bodies]);
      line.push(`${t.id}:${kept.length}x${all[0] ? Math.round(worth(all[0]) * 100) : '-'}`);
    }
    console.log(`${n}p`, line.join(' '));
  }
  writeFileSync(new URL('../docs/shared/puzzles.js', import.meta.url),
    `// Made by tools/make-puzzles.js, do not edit.
// PUZZLES[head count][theme id] = [[stage seed, size of the drawing x1000, ...bodies], ...]; body = position and rotation x1000, body type, form if not 0.
export const PUZZLES = ${JSON.stringify(out).replaceAll(']]],', ']]],\n')};\n`);
}
