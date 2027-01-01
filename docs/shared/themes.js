// The ideals behind the targets. Players never get these drawings as such: tools/make-puzzles.js imitates
// them with bodies, and those shadows are the targets (see puzzle.js). They are written as lists of simple shapes in a [-1, 1] square (y up).
// Shapes are applied in order; a "cut" shape erases what is below it.
const P = (...pts) => ({ k: 'p', pts });
const C = (x, y, r) => ({ k: 'e', x, y, rx: r, ry: r });
const E = (x, y, rx, ry, a = 0) => ({ k: 'e', x, y, rx, ry, a });
const L = (r, ...pts) => ({ k: 'l', r, pts });
const cut = (s) => ({ ...s, cut: true });

const star = (n, R, r, x = 0, y = 0) => P(...Array.from({ length: n * 2 }, (_, i) => {
  const a = Math.PI / 2 + (i * Math.PI) / n, q = i % 2 ? r : R;
  return [x + Math.cos(a) * q, y + Math.sin(a) * q];
}));
const heart = P(...Array.from({ length: 48 }, (_, i) => {
  const t = (i / 48) * Math.PI * 2;
  return [0.053 * 16 * Math.sin(t) ** 3,
    0.053 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) + 0.1];
}));

// Only chunky silhouettes here: bodies make blobs, not lines (a test rejects thin shapes).
const box = (x0, y0, x1, y1) => P([x0, y0], [x1, y0], [x1, y1], [x0, y1]);
export const THEMES = [
  { id: 'heart', name: 'ハート', s: [heart] },
  { id: 'star', name: '星', s: [star(5, 1, 0.55)] },
  { id: 'moon', name: '三日月', s: [C(0, 0, 0.92), cut(C(0.6, 0.22, 0.62))] },
  { id: 'house', name: '家', s: [P([0, 0.92], [-1, 0.1], [1, 0.1]), box(-0.72, -0.85, 0.72, 0.15), box(0.36, 0.2, 0.7, 0.85)] },
  { id: 'fuji', name: '富士山', s: [P([-0.28, 0.6], [0.28, 0.6], [1, -0.65], [-1, -0.65])] },
  { id: 'tree', name: 'クリスマスツリー', s: [P([0, 1], [-0.62, 0.15], [0.62, 0.15]), P([0, 0.6], [-0.88, -0.58], [0.88, -0.58]), box(-0.2, -0.95, 0.2, -0.5)] },
  { id: 'mushroom', name: 'きのこ', s: [E(0, 0.05, 0.95, 0.85), cut(box(-1, -1, 1, 0.02)), box(-0.38, -0.88, 0.38, 0.05)] },
  { id: 'apple', name: 'りんご', s: [E(-0.28, -0.15, 0.58, 0.72), E(0.28, -0.15, 0.58, 0.72), E(0.22, 0.74, 0.34, 0.17, 0.5)] },
  { id: 'onigiri', name: 'おにぎり', s: [P([0, 0.55], [-0.62, -0.45], [0.62, -0.45]), L(0.3, [0, 0.55], [-0.62, -0.45], [0.62, -0.45], [0, 0.55])] },
  { id: 'icecream', name: 'ソフトクリーム', s: [E(0, 0.18, 0.62, 0.32), E(0, 0.48, 0.45, 0.28), E(0, 0.74, 0.25, 0.24), P([-0.5, 0.1], [0.5, 0.1], [0.14, -0.95], [-0.14, -0.95])] },
  { id: 'pudding', name: 'プリン', s: [P([-0.52, 0.6], [0.52, 0.6], [0.8, -0.45], [-0.8, -0.45]), E(0, -0.5, 1, 0.2)] },
  { id: 'donut', name: 'ドーナツ', s: [C(0, 0, 0.92), cut(C(0, 0, 0.32))] },
  { id: 'crown', name: '王冠', s: [P([-0.8, -0.65], [0.8, -0.65], [0.98, 0.62], [0.48, 0.1], [0, 0.85], [-0.48, 0.1], [-0.98, 0.62])] },
  { id: 'ufo', name: 'UFO', s: [E(0, 0.2, 0.5, 0.52), E(0, -0.12, 1, 0.38)] },
  { id: 'car', name: '車', s: [P([-0.98, -0.35], [-0.98, 0.12], [-0.55, 0.18], [-0.35, 0.65], [0.42, 0.65], [0.66, 0.18], [0.98, 0.12], [0.98, -0.35]), C(-0.52, -0.38, 0.29), C(0.52, -0.38, 0.29)] },
  { id: 'snowman', name: 'ゆきだるま', s: [C(0, -0.38, 0.6), C(0, 0.46, 0.44)] },
  { id: 'ghost', name: 'おばけ', s: [C(0, 0.25, 0.68), box(-0.68, -0.88, 0.68, 0.25), cut(C(-0.34, -0.95, 0.2)), cut(C(0.34, -0.95, 0.2))] },
  { id: 'fish', name: '魚', s: [E(-0.22, 0, 0.74, 0.56), P([0.2, 0], [0.98, 0.62], [0.98, -0.62])] },
  { id: 'whale', name: 'くじら', s: [E(-0.32, -0.25, 0.72, 0.55), L(0.2, [0.15, -0.4], [0.53, -0.1], [0.55, 0.4]), E(0.3, 0.62, 0.32, 0.18, -0.5), E(0.77, 0.62, 0.3, 0.18, 0.5)] },
  { id: 'cat', name: 'ねこ', s: [E(0, -0.18, 0.9, 0.7), P([-0.86, 0], [-0.78, 0.92], [-0.08, 0.45]), P([0.86, 0], [0.78, 0.92], [0.08, 0.45])] },
  { id: 'bear', name: 'くま', s: [E(0, -0.14, 0.82, 0.74), C(-0.62, 0.56, 0.33), C(0.62, 0.56, 0.33)] },
  { id: 'rabbit', name: 'うさぎ', s: [E(0, -0.42, 0.68, 0.52), E(-0.3, 0.42, 0.2, 0.55, 0.12), E(0.3, 0.42, 0.2, 0.55, -0.12)] },
  { id: 'chick', name: 'ひよこ', s: [C(-0.25, 0.4, 0.46), E(0.08, -0.32, 0.72, 0.52), P([0.45, 0], [1, 0.3], [0.78, -0.4]), P([-0.6, 0.62], [-0.98, 0.35], [-0.6, 0.12])] },
  { id: 'penguin', name: 'ペンギン', s: [C(0, 0.55, 0.4), E(0, -0.15, 0.56, 0.75), E(-0.55, -0.05, 0.18, 0.5, -0.35), E(0.55, -0.05, 0.18, 0.5, 0.35), E(-0.28, -0.84, 0.28, 0.15), E(0.28, -0.84, 0.28, 0.15)] },
  { id: 'turtle', name: 'かめ', s: [E(0.12, -0.15, 0.74, 0.72), cut(box(-1, -1, 1, -0.2)), E(0.12, -0.2, 0.78, 0.18), C(-0.72, 0, 0.27), box(-0.42, -0.62, -0.06, -0.2), box(0.32, -0.62, 0.68, -0.2)] },
  { id: 'elephant', name: 'ぞう', s: [E(0.27, 0.12, 0.7, 0.56), C(-0.4, 0.3, 0.45), L(0.16, [-0.72, 0.15], [-0.8, -0.35], [-0.74, -0.68]), box(-0.18, -0.85, 0.22, 0), box(0.5, -0.85, 0.9, 0)] },
];

// For practising alone: things one body can manage, in the order they come up.
export const EASY_THEMES = [
  { id: 'ball', name: 'ボール', s: [C(0, 0, 0.5)] },
  { id: 'sausage', name: 'ソーセージ', s: [L(0.3, [-0.36, -0.2], [0.36, 0.2])] },
  { id: 'tofu', name: 'とうふ', s: [box(-0.5, -0.4, 0.5, 0.4)] },
  { id: 'egg', name: 'たまご', s: [E(0, 0, 0.45, 0.6)] },
  { id: 'pencil', name: 'えんぴつ', s: [box(-0.18, -0.72, 0.18, 0.72)], form: 1 }, // needs the thin form
];

export const THEME_BY_ID = Object.fromEntries([...THEMES, ...EASY_THEMES].map((t) => [t.id, t]));

function hit(s, x, y) {
  if (s.k === 'e') {
    let dx = x - s.x, dy = y - s.y;
    if (s.a) {
      const c = Math.cos(s.a), n = Math.sin(s.a);
      [dx, dy] = [dx * c + dy * n, dy * c - dx * n];
    }
    return (dx / s.rx) ** 2 + (dy / s.ry) ** 2 <= 1;
  }
  if (s.k === 'l') {
    for (let i = 1; i < s.pts.length; i++) {
      const [ax, ay] = s.pts[i - 1], [bx, by] = s.pts[i];
      const ex = bx - ax, ey = by - ay;
      const t = Math.min(1, Math.max(0, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey)));
      if ((x - ax - ex * t) ** 2 + (y - ay - ey * t) ** 2 <= s.r * s.r) return true;
    }
    return false;
  }
  let inside = false;
  for (let i = 0, j = s.pts.length - 1; i < s.pts.length; j = i++) {
    const [xi, yi] = s.pts[i], [xj, yj] = s.pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function insideTheme(theme, x, y) {
  let on = false;
  for (const s of theme.s) if (!!s.cut === on && hit(s, x, y)) on = !s.cut;
  return on;
}

export const THEME_EXTENT = 1.12; // the wall reaches a little beyond [-1, 1], to give the target some air
export const MASK_SIZE = 192;      // resolution of themes made from a picture

/** Row-major mask of the whole wall, top row first. scale: size of a drawing (not of a ready-made mask). */
export function themeMask(theme, size, scale = 1) {
  const out = new Uint8Array(size * size), M = MASK_SIZE, X = THEME_EXTENT / scale;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    if (theme.mask) {
      // Bilinear, so that enlarging stays smooth
      const x = Math.min(M - 1.001, Math.max(0, ((i + 0.5) / size) * M - 0.5)), y = Math.min(M - 1.001, Math.max(0, ((j + 0.5) / size) * M - 0.5));
      const k = (y | 0) * M + (x | 0), fx = x % 1, fy = y % 1, m = theme.mask;
      const v = (m[k] * (1 - fx) + m[k + 1] * fx) * (1 - fy) + (m[k + M] * (1 - fx) + m[k + M + 1] * fx) * fy;
      out[j * size + i] = +(v >= 0.5);
    } else {
      out[j * size + i] = +insideTheme(theme, X * ((2 * (i + 0.5)) / size - 1), X * (1 - (2 * (j + 0.5)) / size));
    }
  }
  return out;
}

export const cleanName = (name, fallback) =>
  String(name ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 12) || fallback;
