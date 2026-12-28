import test from 'node:test';
import assert from 'node:assert/strict';
import { outlines } from '../docs/js/picture.js';

test('outlines are closed loops, one for each edge of a shape and one for each hole', () => {
  const n = 5, m = Uint8Array.from([
    1, 1, 1, 0, 0,
    1, 0, 1, 0, 0,
    1, 1, 1, 0, 0,
    0, 0, 0, 1, 0, // touches the ring at a corner only
    0, 0, 0, 0, 0]);
  const loops = outlines(m, n);
  assert.equal(loops.reduce((a, l) => a + l.length, 0), 12 + 4 + 4);
  for (const l of loops) l.forEach((p, i) => {
    const q = l[(i + 1) % l.length];
    assert.equal(Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]), 1);
  });
  assert.deepEqual(outlines(new Uint8Array(25), n), []);
});
