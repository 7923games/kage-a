// Finds body placements whose shadow looks like a theme, by simulated annealing with the game's own rules.
// Only the capsule and the block are used: people cast frayed outlines in which nobody recognises anything.
// They keep their normal form, as the other forms were tried and made no shadow look more like its theme;
// a theme can ask for another one (form).
import { makeStage, clampPos, project, rng } from '../docs/shared/stage.js';
import { castShadow } from '../docs/shared/score.js';
import { themeMask } from '../docs/shared/themes.js';
import { REACH, worldParts } from '../docs/shared/poses.js';
import { quatAxis, quatMul, quatNorm, sub, add, mul, mad, dot, len, norm, cross, clamp } from '../docs/shared/vec.js';

const S = 64;
const ROUGH = 0.35;    // cost of each pixel edge, against spikes and pinholes
const FEATURE = 2.5;   // how much more the telling parts count: ears, tips, notches, holes
const LAMP_GAP = 2.2;  // closer to the lamp than this, a tiny step moves the shadow a long way
export const TOUCH = 0.03; // bodies may touch, but not sink into each other deeper than this

/** The theme shrunk to scale, so that a few bodies are enough to fill it. */
export function scaledMask(theme, size, scale) {
  const big = themeMask(theme, size), out = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = Math.floor(((i + 0.5) / size - 0.5) / scale * size + size / 2), y = Math.floor(((j + 0.5) / size - 0.5) / scale * size + size / 2);
    if (x >= 0 && y >= 0 && x < size && y < size) out[j * size + i] = big[y * size + x];
  }
  return out;
}

/** Grows (on = 1) or shrinks (on = 0) a mask by a disc. */
function grow(m, size, r, on) {
  const out = m.slice(), R = Math.floor(r);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (m[y * size + x] !== on) continue;
    for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) {
      if (a * a + b * b <= r * r && x + a >= 0 && y + b >= 0 && x + a < size && y + b < size) out[(y + b) * size + x + a] = on;
    }
  }
  return out;
}

/** 1 where a rounded-off copy of the shape differs from it: the parts one recognises it by. */
function features(m, size, scale) {
  const r = 0.17 * scale * size / 2;
  const open = grow(grow(m, size, r, 0), size, r, 1), closed = grow(grow(m, size, r, 1), size, r, 0);
  return m.map((v, k) => +(v ? !open[k] : closed[k]));
}

/** What a shadow gains on each pixel: positive on the theme, negative outside and worse further out. */
function weights(m, size, scale) {
  const f = features(m, size, scale), w = Float32Array.from(m, (v, k) => (v ? 1 : -1) * (f[k] ? FEATURE : 1));
  let ring = m;
  for (let d = 1; d <= 8; d++) { // 1/32 of the picture at a time
    ring = grow(ring, size, size / 32, 1);
    for (let k = 0; k < w.length; k++) if (!ring[k]) w[k] -= 0.5;
  }
  return w;
}

const flat = (c) => [...c.a, ...sub(c.b, c.a), c.r];
/** Distance between the axes of two flattened capsules [start, direction, radius]. */
function gap(p, q) {
  const rx = p[0] - q[0], ry = p[1] - q[1], rz = p[2] - q[2];
  const a = p[3] * p[3] + p[4] * p[4] + p[5] * p[5], e = q[3] * q[3] + q[4] * q[4] + q[5] * q[5];
  const f = q[3] * rx + q[4] * ry + q[5] * rz, c = p[3] * rx + p[4] * ry + p[5] * rz, b = p[3] * q[3] + p[4] * q[4] + p[5] * q[5];
  const den = a * e - b * b;
  let s = den > 1e-9 ? clamp((b * f - c * e) / den, 0, 1) : 0;
  let t = e > 1e-9 ? clamp((b * s + f) / e, 0, 1) : 0;
  s = a > 1e-9 ? clamp((b * t - c) / a, 0, 1) : 0;
  t = e > 1e-9 ? clamp((b * s + f) / e, 0, 1) : 0;
  return Math.hypot(rx + p[3] * s - q[3] * t, ry + p[4] * s - q[4] * t, rz + p[5] * s - q[5] * t);
}

/** How far a point is outside a box; negative inside. */
function outside(box, p) {
  const d = sub(p, box.c), q = box.axes.map((a, k) => Math.abs(dot(d, a)) - box.half[k]);
  return Math.hypot(...q.map((x) => Math.max(0, x))) + Math.min(0, Math.max(...q));
}

/** How deep a flattened capsule sinks into a box; 0 or less if they are apart. */
function capsuleInBox(c, box) {
  // The distance along the axis of the capsule has a single valley
  const at = (t) => outside(box, [c[0] + c[3] * t, c[1] + c[4] * t, c[2] + c[5] * t]);
  let lo = 0, hi = 1;
  for (let k = 0; k < 18; k++) {
    const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
    if (at(a) < at(b)) hi = b; else lo = a;
  }
  return c[6] - at((lo + hi) / 2);
}

/** How deep two boxes sink into each other (separating axes); 0 or less if they are apart. */
function boxInBox(p, q) {
  const d = sub(p.c, q.c), extent = (x, n) => x.axes.reduce((t, a, k) => t + Math.abs(dot(a, n)) * x.half[k], 0);
  let depth = Infinity;
  for (const n of [...p.axes, ...q.axes, ...p.axes.flatMap((a) => q.axes.map((b) => cross(a, b)))]) {
    const l = len(n);
    if (l < 1e-3) continue; // parallel edges
    depth = Math.min(depth, (extent(p, n) + extent(q, n) - Math.abs(dot(d, n))) / l);
    if (depth <= 0) return depth;
  }
  return depth;
}

/** A capsule or a block (see poses.js) for measuring overlaps. */
const solid = (s) => {
  const [part] = worldParts(s);
  return { p: s.p, reach: REACH[s.b][s.i], box: part.half && part, cap: part.r && flat(part) };
};
/** How deep two solids sink into each other. */
function sunk(x, y) {
  if (len(sub(x.p, y.p)) > x.reach + y.reach) return 0;
  const d = x.box ? (y.box ? boxInBox(x.box, y.box) : capsuleInBox(y.cap, x.box))
    : y.box ? capsuleInBox(x.cap, y.box) : x.cap[6] + y.cap[6] - gap(x.cap, y.cap);
  return Math.max(0, d);
}

/** Deepest overlap between any two bodies; capsules and blocks only. */
export function overlap(states) {
  const b = states.map(solid);
  return Math.max(0, ...b.flatMap((x, i) => b.slice(0, i).map((y) => sunk(x, y))));
}

/** Can the player see this body while playing? */
export function onScreen(stage, p) {
  const [x, y, z] = project(stage.camera, stage.target, p);
  return z > 3.5 && Math.abs(x) < 0.92 && Math.abs(y) < 0.88;
}

/** Length of the outline, in pixel edges. */
function outline(count, size = S) {
  let e = 0;
  for (let k = 0; k < count.length; k++) {
    const on = count[k] > 0;
    if (k % size && on !== count[k - 1] > 0) e++;
    if (k >= size && on !== count[k - size] > 0) e++;
  }
  return e;
}

export function solve(theme, n, seed, scale, iters) {
  const r = rng(seed ^ 0x5bd1e995), kind = () => (r() < 0.5 ? 2 : 3), stage = makeStage(seed), target = scaledMask(theme, S, scale), w = weights(target, S, scale);
  const area = target.reduce((a, b) => a + b, 0), count = new Uint8Array(S * S);
  const g = () => (r() + r() + r() - 1.5) / 1.5;
  // Start in front of the picture: the players' own start on the floor casts no shadow to work on
  const mid = add(stage.wall, mul(sub(stage.light, stage.wall), 0.45)), facing = quatAxis([0, 1, 0], Math.atan2(stage.n[0], stage.n[2]));
  const states = Array.from({ length: n }, (_, i) => ({
    p: clampPos(stage, mad(mid, stage.u, (i - (n - 1) / 2) * Math.min(0.9, 3.2 / n))), q: facing, i: theme.form ?? 0, b: kind(),
  }));
  const masks = states.map((s) => castShadow(stage, s, S)), solids = states.map(solid);
  const pairs = solids.map((x, i) => solids.map((y, j) => (i === j ? 0 : sunk(x, y))));
  let net = 0, edge, best = -Infinity, bestStates = null;
  for (const m of masks) for (let k = 0; k < m.length; k++) if (m[k] && !count[k]++) net += w[k];
  edge = outline(count);
  const total = iters * n;
  for (let t = 0; t < total; t++) {
    const cool = 1 - t / total, step = 0.03 + 1.3 * cool * cool, temp = 0.025 * area * cool * cool + 0.01;
    const push = area * (0.1 + 1.5 * (1 - cool)); // bodies pass through each other early on, and less and less later
    const i = Math.floor(r() * n), old = states[i], s = { ...old };
    if (r() < 0.12) { // along the ray from the lamp: the shadow keeps its place
      s.p = clampPos(stage, add(stage.light, mul(sub(old.p, stage.light), Math.exp(g() * step * 0.5))));
    } else if (r() < 0.75) s.p = clampPos(stage, old.p.map((x) => x + g() * step));
    if (r() < 0.55) s.q = quatNorm(quatMul(quatAxis(norm([g(), g(), g()]), g() * step * 1.6), old.q));
    if (r() < 0.06) s.b = kind();
    if (len(sub(s.p, stage.light)) < LAMP_GAP || !onScreen(stage, s.p)) continue;
    const a = masks[i], b = castShadow(stage, s, S);
    let d = 0;
    for (let k = 0; k < b.length; k++) if (a[k] !== b[k]) {
      if (b[k]) { if (!count[k]) d += w[k]; } else if (count[k] === 1) d -= w[k];
    }
    const x = solid(s), row = solids.map((y, j) => (i === j ? 0 : sunk(x, y)));
    const da = push * row.reduce((t, q, j) => t + q - pairs[i][j], 0);
    if (d - da < -8 * temp - ROUGH * edge) continue; // hopeless whatever the outline does
    for (let k = 0; k < b.length; k++) count[k] += b[k] - a[k];
    const e = outline(count), gain = d - da - ROUGH * (e - edge);
    if (gain < 0 && r() >= Math.exp(gain / temp)) {
      for (let k = 0; k < b.length; k++) count[k] -= b[k] - a[k];
      continue;
    }
    edge = e;
    masks[i] = b;
    states[i] = s;
    solids[i] = x;
    row.forEach((q, j) => { pairs[i][j] = pairs[j][i] = q; });
    net += d;
    if (net - ROUGH * edge > best && states.every((q) => onScreen(stage, q.p)) && pairs.every((l) => l.every((q) => q <= TOUCH))) {
      best = net - ROUGH * edge;
      bestStates = states.map((q) => ({ ...q }));
    }
  }
  return bestStates && { stage, states: bestStates };
}

/** Share of the shadow that hangs together in one piece. */
function wholeness(m, size) {
  const seen = new Uint8Array(m.length);
  let all = 0, most = 0;
  for (let k = 0; k < m.length; k++) {
    if (!m[k] || seen[k]) continue;
    const todo = [k];
    let c = 0;
    seen[k] = 1;
    while (todo.length) {
      const q = todo.pop(), x = q % size;
      c++;
      for (const o of [x && q - 1, x < size - 1 && q + 1, q - size, q + size]) if (o !== false && m[o] && !seen[o]) { seen[o] = 1; todo.push(o); }
    }
    all += c;
    most = Math.max(most, c);
  }
  return most / all;
}

/**
 * How well a shadow shows the theme, roughly as an eye would see it.
 * match: filled minus spilled. far: errors too big to be a wobbly outline (a missing ear, a stray arm).
 * rough: length of the outline compared with the theme's. whole: share of the biggest piece.
 */
export function judge(theme, scale, stage, states, size = 128) {
  const m = scaledMask(theme, size, scale), got = new Uint8Array(size * size);
  for (const s of states) castShadow(stage, s, size, got);
  const near = 0.035 * size, wideM = grow(m, size, near, 1), wideGot = grow(got, size, near, 1);
  let area = 0, bad = 0, far = 0;
  for (let k = 0; k < m.length; k++) {
    area += m[k];
    bad += m[k] !== got[k];
    far += (m[k] && !wideGot[k]) || (got[k] && !wideM[k]);
  }
  return { match: 1 - bad / area, far: far / area, rough: outline(got, size) / outline(m, size), whole: wholeness(got, size) };
}
