// Pixel-based scoring: cast a ray from the light to every pixel of the wall and test it against the bodies.
import { sub, add, mul, dot } from './vec.js';
import { worldParts, isBars, REACH } from './poses.js';
import { WALL_HALF } from './stage.js';
import { themeMask } from './themes.js';

export const SCORE_SIZE = 192;

/** First and last pixel along one wall axis that a sphere can darken. from: the lamp, x and z: the sphere seen from it. */
function span(from, x, z, depth, r, size) {
  if (z <= r * 1.01) return [0, size - 1];
  const w = r * Math.sqrt(x * x + z * z - r * r), q = z * z - r * r;
  const px = (t) => ((from + depth * t) / WALL_HALF + 1) * size / 2 - 0.5;
  return [Math.max(0, Math.floor(px((x * z - w) / q))), Math.min(size - 1, Math.ceil(px((x * z + w) / q)))];
}

/** Adds one player's shadow to mask (row-major, top row first, over the whole wall). */
export function castShadow(stage, state, size, mask = new Uint8Array(size * size)) {
  const { wall, u, v, n, light } = stage;
  const H = WALL_HALF;
  const c = sub(state.p, light);
  const cc = dot(c, c), R = REACH[state.b][state.i], RR = R * R;
  const parts = worldParts(state), bars = isBars(state.b);
  const boxes = bars ? parts.map((q) => ({ o: q.axes.map((v) => dot(sub(q.c, light), v)), axes: q.axes, half: q.half })) : [];
  const caps = bars ? [] : parts.map(({ a, b, r }) => {
    const o = sub(a, light), e = sub(b, a);
    return { ox: o[0], oy: o[1], oz: o[2], ex: e[0], ey: e[1], ez: e[2], ee: dot(e, e), oe: dot(o, e), rr: r * r };
  });
  // Only the pixels behind the body's bounding sphere can be in its shadow
  const [i0, i1] = span(dot(sub(light, wall), u), dot(c, u), -dot(c, n), dot(sub(light, wall), n), R, size);
  const [j1, j0] = span(dot(sub(light, wall), v), dot(c, v), -dot(c, n), dot(sub(light, wall), n), R, size).map((x) => size - 1 - x);
  for (let j = j0; j <= j1; j++) {
    const row = add(sub(wall, light), mul(v, H * (1 - (2 * (j + 0.5)) / size)));
    for (let i = i0; i <= i1; i++) {
      const k = j * size + i;
      if (mask[k]) continue;
      const x = H * ((2 * (i + 0.5)) / size - 1);
      const dx = row[0] + u[0] * x, dy = row[1] + u[1] * x, dz = row[2] + u[2] * x;
      const dd = dx * dx + dy * dy + dz * dz;
      const cd = c[0] * dx + c[1] * dy + c[2] * dz;
      if (cc - (cd * cd) / dd > RR) continue;
      for (const q of boxes) {
        // Slab test of the segment light->pixel against the box
        let lo = 0, hi = 1;
        for (let n = 0; n < 3 && lo <= hi; n++) {
          const e = q.axes[n], g = dx * e[0] + dy * e[1] + dz * e[2], o = q.o[n], h = q.half[n];
          if (Math.abs(g) < 1e-9) { if (Math.abs(o) > h) hi = -1; continue; }
          const s0 = (o - h) / g, s1 = (o + h) / g;
          lo = Math.max(lo, Math.min(s0, s1));
          hi = Math.min(hi, Math.max(s0, s1));
        }
        if (lo <= hi) { mask[k] = 1; break; }
      }
      for (const q of caps) {
        // Closest points between segment light->pixel (param s) and the capsule axis (param t).
        const de = dx * q.ex + dy * q.ey + dz * q.ez;
        const od = q.ox * dx + q.oy * dy + q.oz * dz;
        const den = dd * q.ee - de * de;
        let t = den > 1e-9 ? (od * de - q.oe * dd) / den : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        let s = (od + de * t) / dd;
        s = s < 0 ? 0 : s > 1 ? 1 : s;
        if (q.ee > 0) {
          t = (de * s - q.oe) / q.ee;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
        }
        const px = q.ox + q.ex * t - dx * s, py = q.oy + q.ey * t - dy * s, pz = q.oz + q.ez * t - dz * s;
        if (px * px + py * py + pz * pz <= q.rr) { mask[k] = 1; break; }
      }
    }
  }
  return mask;
}

export function shadowMask(stage, states, size = SCORE_SIZE) {
  const mask = new Uint8Array(size * size);
  for (const s of states) castShadow(stage, s, size, mask);
  return mask;
}

export const targetMask = (theme, size = SCORE_SIZE) => themeMask(theme, size);

/** Percent of the target that is filled, minus whatever spills outside it. */
export function matchPercent(shadow, target) {
  let area = 0, hit = 0, over = 0;
  for (let k = 0; k < target.length; k++) {
    area += target[k];
    if (shadow[k]) target[k] ? hit++ : over++;
  }
  return Math.max(0, Math.round(((hit - over) / area) * 100));
}

export function evaluate(stage, theme, states) {
  const shadow = shadowMask(stage, states);
  return { score: matchPercent(shadow, targetMask(theme)), empty: !shadow.includes(1) };
}
