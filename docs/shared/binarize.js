// Turns any picture into a two-tone silhouette that can be used as a theme.
import { MASK_SIZE, THEME_EXTENT } from './themes.js';

/** Otsu's method: the split that best separates dark from light. */
function otsu(gray, inside) {
  const hist = new Float64Array(256);
  let n = 0, sum = 0;
  for (let k = 0; k < gray.length; k++) if (inside[k]) { const g = Math.round(gray[k]); hist[g]++; n++; sum += g; }
  let best = -1, from = 128, to = 128, w = 0, s = 0;
  for (let t = 0; t < 255; t++) {
    w += hist[t];
    s += t * hist[t];
    if (!w || w === n) continue;
    const v = (w * (n - w)) * (s / w - (sum - s) / (n - w)) ** 2;
    if (v > best * (1 + 1e-9)) { best = v; from = to = t; } else if (v >= best * (1 - 1e-9)) to = t;
  }
  return Math.round((from + to) / 2);
}

function blur(src, w, h, r) {
  const pass = (a, n, m, step, jump) => {
    const out = new Float32Array(a.length);
    for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
      let s = 0, c = 0;
      for (let d = -r; d <= r; d++) if (i + d >= 0 && i + d < n) { s += a[j * jump + (i + d) * step]; c++; }
      out[j * jump + i * step] = s / c;
    }
    return out;
  };
  return pass(pass(src, w, h, 1, w), h, w, w, 1);
}

/** Flips connected patches of `value` smaller than `min` pixels: removes specks, or fills pinholes. */
function despeckle(mask, w, h, value, min) {
  const seen = new Uint8Array(mask.length);
  for (let k = 0; k < mask.length; k++) {
    if (seen[k] || mask[k] !== value) continue;
    const patch = [k];
    seen[k] = 1;
    for (let i = 0; i < patch.length; i++) {
      const q = patch[i], x = q % w;
      for (const [n, ok] of [[q - 1, x > 0], [q + 1, x < w - 1], [q - w, q >= w], [q + w, q < w * (h - 1)]]) {
        if (ok && !seen[n] && mask[n] === value) { seen[n] = 1; patch.push(n); }
      }
    }
    if (patch.length < min) for (const q of patch) mask[q] = 1 - value;
  }
}

/**
 * image: { width, height, data } in RGBA (a small working copy, about 256px).
 * level: 0-255 split point, or null to choose automatically. flip: swap figure and ground.
 * Returns { mask, level, area }; mask is null when nothing usable is left.
 */
export function binarize({ width: w, height: h, data }, { level = null, flip = false } = {}) {
  const n = w * h, all = new Uint8Array(n).fill(1);
  let clear = 0;
  for (let k = 0; k < n; k++) if (data[k * 4 + 3] < 128) clear++;
  const cutout = clear > n * 0.02; // transparent background: the shape is simply what is opaque
  const gray = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const o = k * 4, a = data[o + 3];
    gray[k] = cutout ? 255 - a : ((0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) * a) / 255 + 255 - a;
  }
  const soft = blur(gray, w, h, Math.max(1, Math.round(Math.max(w, h) / 128)));
  level ??= otsu(soft, all);
  const dark = new Uint8Array(n);
  for (let k = 0; k < n; k++) dark[k] = +(soft[k] <= level);

  // Whatever dominates the rim of the picture is the background.
  let rim = 0, rimDark = 0;
  for (let k = 0; k < n; k++) {
    const x = k % w, y = (k / w) | 0;
    if (x && y && x < w - 1 && y < h - 1) continue;
    rim++;
    rimDark += dark[k];
  }
  const inverted = (!cutout && rimDark > rim / 2) !== flip;
  const fig = inverted ? dark.map((v) => 1 - v) : dark;
  const total = fig.reduce((a, b) => a + b, 0);
  despeckle(fig, w, h, 1, total * 0.02);
  despeckle(fig, w, h, 0, n * 0.002);

  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let k = 0; k < n; k++) if (fig[k]) {
    const x = k % w, y = (k / w) | 0;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (x1 - x0 < 4 || y1 - y0 < 4) return { mask: null, level, area: 0 };

  // Crop to the figure and centre it on the wall, as large as the built-in themes.
  const round = blur(fig, w, h, 2); // takes the camera noise off the outline
  const S = MASK_SIZE, scale = (Math.max(x1 - x0, y1 - y0) + 1) * THEME_EXTENT / S;
  const cx = (x0 + x1 + 1) / 2, cy = (y0 + y1 + 1) / 2;
  const mask = new Uint8Array(S * S);
  let area = 0;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = Math.floor(cx + (i + 0.5 - S / 2) * scale), y = Math.floor(cy + (j + 0.5 - S / 2) * scale);
    if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && round[y * w + x] >= 0.5) { mask[j * S + i] = 1; area++; }
  }
  area /= S * S;
  return { mask: area > 0.03 && area < 0.78 ? mask : null, level, area };
}
