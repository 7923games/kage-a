// 2D drawing: theme silhouettes and the shareable image.
import { themeMask } from '../shared/themes.js';

const PAPER = [245, 232, 206], INK = [27, 22, 30];
const font = (px) => `900 ${px}px "Noto Sans JP", "Yu Gothic UI", sans-serif`;

export function drawTheme(canvas, theme) {
  const n = canvas.width, m = themeMask(theme, n * 2);
  const ctx = canvas.getContext('2d'), img = ctx.createImageData(n, n);
  for (let k = 0; k < n * n; k++) {
    // 2x2 supersampling
    const o = Math.floor(k / n) * 4 * n + (k % n) * 2;
    const t = (m[o] + m[o + 1] + m[o + n * 2] + m[o + n * 2 + 1]) / 4;
    img.data.set([...PAPER.map((p, i) => p + (INK[i] - p) * t), 255], k * 4);
  }
  ctx.putImageData(img, 0, 0);
}

/** Closed outlines of a mask as lists of pixel corners, walked with the filled side on the right. */
export function outlines(m, n) {
  const at = (x, y) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : m[y * n + x]);
  const next = new Map(), key = (x, y) => y * (n + 1) + x; // corner -> the corners its edges lead to
  const edge = (x0, y0, x1, y1) => { const k = key(x0, y0); if (!next.has(k)) next.set(k, []); next.get(k).push([x1, y1]); };
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!at(x, y)) continue;
    if (!at(x, y - 1)) edge(x, y, x + 1, y);
    if (!at(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
    if (!at(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
    if (!at(x - 1, y)) edge(x, y + 1, x, y);
  }
  const loops = [];
  for (const [start, ways] of next) while (ways.length) {
    const loop = [];
    let k = start;
    do {
      const p = next.get(k).pop();
      loop.push(p);
      k = key(...p);
    } while (k !== start);
    loops.push(loop);
  }
  return loops;
}

/**
 * The guide on the wall, on a transparent canvas: a pale fill where the shadow has to be (that is what
 * gets scored), and a dotted line around the clean drawing, which tells what it is meant to be.
 */
export function guideCanvas(theme) {
  const n = 192, size = 1024, c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d'), target = themeMask(theme, n);
  g.fillStyle = `rgba(${INK}, 0.2)`;
  g.beginPath();
  for (const loop of outlines(target, n)) {
    loop.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * size / n, y * size / n));
    g.closePath();
  }
  g.fill('evenodd');
  g.strokeStyle = `rgb(${INK})`;
  g.lineWidth = 11;
  g.lineCap = 'round';
  for (const loop of outlines(theme.ideal ? themeMask(theme.ideal, n, theme.scale) : target, n)) {
    if (loop.length < 40) continue; // pinholes would only be clutter
    const l = loop.length, R = 3, pts = loop.map((_, i) => {
      let x = 0, y = 0;
      for (let d = -R; d <= R; d++) { const p = loop[(i + d + l) % l]; x += p[0]; y += p[1]; }
      return [x / (2 * R + 1) * size / n, y / (2 * R + 1) * size / n];
    });
    const len = pts.reduce((a, p, i) => a + Math.hypot(p[0] - pts[(i + 1) % l][0], p[1] - pts[(i + 1) % l][1]), 0);
    g.setLineDash([0.1, len / Math.round(len / 28) - 0.1]); // round caps make dots; they close up evenly
    g.beginPath();
    pts.forEach((p) => g.lineTo(...p));
    g.closePath();
    g.stroke();
  }
  return c;
}

/** Shadow, crime scene, verdict. */
export async function shareImage(view, theme, { score, comment }) {
  await document.fonts.load(font(40), `KAGE-A お題点0123456789${comment}`).catch(() => {});
  const W = 1200, H = 675, S = 500, P = 24;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#131017';
  g.fillRect(0, 0, W, H);
  const card = (img, x, y, w, h, r = 12) => {
    g.save();
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.clip();
    g.drawImage(img, x, y, w, h);
    g.restore();
  };
  const right = P * 2 + S, rw = W - right - P;
  card(view.photoShadow(S * 2), P, P, S, S);
  card(view.photoScene(rw * 2, S * 2), right, P, rw, S);

  const y = P + S + 20, T = 111;
  const goal = document.createElement('canvas');
  goal.width = goal.height = T * 2;
  drawTheme(goal, theme);
  card(goal, P, y, T, T, 8);
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';

  g.textAlign = 'right';
  g.font = font(34);
  g.fillText('点', W - P, y + 72);
  g.font = font(92);
  g.fillText(String(score), W - P - 42, y + 56);
  const left = W - P - 42 - g.measureText(String(score)).width - 30;

  g.textAlign = 'left';
  const room = left - (P + T + 24);
  let px = 56;
  g.font = font(px);
  while (g.measureText(comment).width > room && px > 20) g.font = font(--px);
  g.fillText(comment, P + T + 24, y + 48);
  g.fillStyle = '#b7b0c0';
  g.font = font(20);
  g.fillText(`お題：${theme.name}　KAGE-A`, P + T + 24, y + 98);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
