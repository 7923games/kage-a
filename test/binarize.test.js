import test from 'node:test';
import assert from 'node:assert/strict';
import { binarize } from '../docs/shared/binarize.js';
import { MASK_SIZE } from '../docs/shared/themes.js';

// Paints a picture from a function returning [r, g, b, a].
function picture(w, h, f) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(f(x, y), (y * w + x) * 4);
  return { width: w, height: h, data };
}
const disc = (x, y) => (x - 60) ** 2 + (y - 90) ** 2 < 30 ** 2;
const isBigCentredDisc = ({ mask }) => {
  assert.ok(mask);
  const on = (x, y) => mask[Math.round(y * MASK_SIZE) * MASK_SIZE + Math.round(x * MASK_SIZE)];
  assert.ok(on(0.5, 0.5) && on(0.5, 0.08) && on(0.08, 0.5) && on(0.92, 0.5));
  assert.ok(!on(0.1, 0.1) && !on(0.9, 0.9) && !on(0.5, 0.01));
};

test('finds the figure whatever its colours, crops and centres it', () => {
  isBigCentredDisc(binarize(picture(256, 160, (x, y) => (disc(x, y) ? [40, 30, 90, 255] : [240, 240, 230, 255]))));
  isBigCentredDisc(binarize(picture(256, 160, (x, y) => (disc(x, y) ? [250, 240, 200, 255] : [30, 60, 40, 255]))));
  // Transparent PNG: the colour does not matter, even white on nothing
  isBigCentredDisc(binarize(picture(256, 160, (x, y) => (disc(x, y) ? [255, 255, 255, 255] : [0, 0, 0, 0]))));
});

test('ignores specks and pinholes', () => {
  isBigCentredDisc(binarize(picture(256, 160, (x, y) => {
    if (x > 240 && x < 246 && y > 10 && y < 16) return [0, 0, 0, 255];
    if (Math.abs(x - 60) < 2 && Math.abs(y - 90) < 2) return [255, 255, 255, 255];
    return disc(x, y) ? [20, 20, 20, 255] : [255, 255, 255, 255];
  })));
});

test('blank pictures give nothing; flip and level are respected', () => {
  assert.equal(binarize(picture(64, 64, () => [128, 128, 128, 255])).mask, null);
  const img = picture(160, 160, (x, y) => ((x - 80) ** 2 + (y - 80) ** 2 < 900 ? [0, 0, 0, 255] : [255, 255, 255, 255]));
  const flipped = binarize(img, { flip: true });
  assert.ok(flipped.area > 0.6);
  const steps = picture(160, 160, (x) => [x, x, x, 255]);
  assert.equal(binarize(steps, { level: 40 }).level, 40);
});
