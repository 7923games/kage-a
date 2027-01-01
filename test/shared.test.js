import test from 'node:test';
import assert from 'node:assert/strict';
import { makeStage, project, clampPos, spawnState, WALL_HALF } from '../docs/shared/stage.js';
import { sub, add, mul, mad, dot, len, cross } from '../docs/shared/vec.js';
import { shadowMask, matchPercent, targetMask, evaluate } from '../docs/shared/score.js';
import { puzzle, puzzleIds, variants } from '../docs/shared/puzzle.js';
import { THEMES, EASY_THEMES } from '../docs/shared/themes.js';
import { COMMENTS, pickComment, postText } from '../docs/shared/comments.js';
import { BONES, CAPSULES, BLOCKS } from '../docs/shared/poses.js';
import { overlap, onScreen, TOUCH } from '../tools/solve.js';

test('stages are deterministic and keep lamp and wall on screen', () => {
  for (let seed = 0; seed < 500; seed++) {
    const s = makeStage(seed);
    assert.deepEqual(s, makeStage(seed));
    const pts = [s.light];
    for (const x of [-1, 1]) for (const y of [-1, 1]) {
      pts.push(add(s.wall, add(mul(s.u, x * WALL_HALF), mul(s.v, y * WALL_HALF))));
    }
    for (const p of pts) {
      const [x, y, z] = project(s.camera, s.target, p);
      assert.ok(z > 0 && Math.abs(x) < 0.9 && Math.abs(y) < 0.85, `${seed} off screen: ${[x, y, z]}`);
      assert.ok(p[1] > 0, 'above the floor');
    }
    assert.ok(dot(sub(s.camera, s.wall), s.n) > 1, 'camera faces the wall');
    assert.ok(dot(cross(s.u, s.v), s.n) > 0.99, 'wall axes are right-handed');
  }
});

test('players stay between the wall and the lamp', () => {
  const s = makeStage(5);
  for (const p of [[99, 99, 99], [-99, -99, -99], s.light, s.wall]) {
    const c = clampPos(s, p);
    assert.ok(len(sub(c, s.light)) >= 1.29);
    assert.ok(dot(sub(c, s.wall), s.n) > 0.4);
  }
});

test('shadow is centred for a player on the light axis, and grows near the lamp', () => {
  const s = makeStage(1);
  const at = (t) => ({ ...spawnState(s, 0, 1), p: add(s.wall, mul(sub(s.light, s.wall), t)) });
  const size = 96;
  const stats = (m) => {
    let n = 0, x = 0, y = 0;
    m.forEach((on, k) => { if (on) { n++; x += k % size; y += Math.floor(k / size); } });
    return { n, x: x / n, y: y / n };
  };
  const far = stats(shadowMask(s, [at(0.3)], size)), near = stats(shadowMask(s, [at(0.55)], size));
  assert.ok(near.n > far.n * 1.5);
  assert.ok(Math.abs(far.x - size / 2) < 6 && Math.abs(far.y - size / 2) < 8);
  // Moving along +u moves the shadow to the viewer's right.
  const moved = at(0.3);
  moved.p = mad(moved.p, s.u, 0.7);
  assert.ok(stats(shadowMask(s, [moved], size)).x > far.x + 5);
});

test('scoring rewards filling the target and punishes spilling', () => {
  const target = Uint8Array.from([1, 1, 1, 1, 0, 0, 0, 0]);
  const score = (...m) => matchPercent(Uint8Array.from(m), target);
  assert.equal(score(1, 1, 1, 1, 0, 0, 0, 0), 100);
  assert.equal(score(1, 1, 0, 0, 0, 0, 0, 0), 50);
  assert.equal(score(1, 1, 1, 1, 1, 0, 0, 0), 75);
  assert.equal(score(1, 1, 1, 1, 1, 1, 1, 1), 0); // covering the whole wall is worth nothing
  assert.deepEqual(evaluate(makeStage(1), THEMES[0], []), { score: 0, empty: true });
});

test('every theme is chunky', () => {
  const n = 80;
  for (const t of [...THEMES, ...EASY_THEMES]) {
    const rad = t.form ? 3 : 5, disc = []; // opening with a disc about as wide as the shadow of a limb, or of the thin form
    for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y <= rad * rad) disc.push([x, y]);
    const m = targetMask(t, n);
    const at = (a, x, y) => (x < 0 || y < 0 || x >= n || y >= n ? 0 : a[y * n + x]);
    const eroded = m.map((_, k) => +disc.every(([x, y]) => at(m, (k % n) + x, Math.floor(k / n) + y)));
    const opened = m.map((_, k) => +disc.some(([x, y]) => at(eroded, (k % n) + x, Math.floor(k / n) + y)));
    const area = (a) => a.reduce((p, c) => p + c, 0);
    assert.ok(area(opened) / area(m) > 0.88, `${t.id} is too thin: ${area(opened) / area(m)}`);
    const [lo, hi] = EASY_THEMES.includes(t) ? [0.08, 0.25] : [0.25, 0.65]; // small enough for one body, or enough for a crowd
    assert.ok(area(m) / m.length > lo && area(m) / m.length < hi, `${t.id} fill ${area(m) / m.length}`);
  }
});

test('bodies have limbs of one constant thickness', () => {
  for (const caps of BONES[0]) assert.equal(new Set(caps.slice(2).map((c) => c[2])).size, 1);
  for (const bars of BONES[1]) assert.equal(new Set(bars.slice(4).map((c) => String(c[2]))).size, 1);
});

test('standing boxy body shows daylight between arms, trunk and legs', () => {
  const st = { wall: [0, 0, 0], n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0], light: [0, 0, 9] };
  const n = 192, m = shadowMask(st, [{ p: [0, 0, 4.5], q: [0, 0, 0, 1], i: 0, b: 1 }], n);
  const runs = [];
  for (let y = 0; y < n; y++) {
    let c = 0;
    for (let x = 1; x < n; x++) if (m[y * n + x] && !m[y * n + x - 1]) c++;
    if (c) runs.push(c);
  }
  assert.ok(runs.filter((c) => c === 3).length > 12, 'arm, trunk, arm');
  assert.ok(runs.at(-3) === 2, 'two separate legs');
});

test('plain shapes have three forms, none of them a ball or a cube', () => {
  assert.deepEqual(BONES.map((b) => b.length), [12, 12, 3, 3]);
  for (const [r, half] of CAPSULES) assert.ok((r + half) / r > 1.4);
  for (const sides of BLOCKS) {
    const [a, b, c] = [...sides].sort((x, y) => x - y);
    assert.ok(b / a > 1.35 && c / b > 1.35, String(sides));
  }
});

test('standing at the start scores nothing, whatever the body', () => {
  for (const id of puzzleIds(1)) for (let k = 0; k < variants(id, 1); k++) {
    const p = puzzle(id, 1, k), st = makeStage(p.seed);
    for (const b of [2, 3]) for (const i of [0, 1, 2]) assert.equal(evaluate(st, p, [{ ...spawnState(st, 0, 1), b, i }]).score, 0);
  }
});

test('overlap is measured between capsules and blocks', () => {
  const at = (x, b) => ({ p: [x, 2, 0], q: [0, 0, 0, 1], i: 0, b });
  for (const a of [2, 3]) for (const b of [2, 3]) {
    assert.ok(overlap([at(0, a), at(0.1, b)]) > 0.1);
    assert.equal(overlap([at(0, a), at(1.2, b)]), 0);
  }
  const depth = (x, a, b) => Math.round(overlap([at(0, a), at(x, b)]) * 1000) / 1000;
  assert.deepEqual([depth(0.5, 2, 2), depth(0.56, 2, 3), depth(0.62, 3, 3)], [0.1, 0.1, 0.1]);
});

test('comments', () => {
  for (let score = 0; score <= 100; score++) for (const r of [0, 0.5, 0.999]) {
    assert.ok(!/undefined|\{t\}/.test(pickComment(THEMES[0], { score, empty: false }, () => r)));
  }
  assert.ok(COMMENTS.every(([, l]) => l.length > 2));
  assert.equal(pickComment(THEMES[0], { score: 0, empty: true }, () => 0), '壁です');
});

test('a post asks for the solution only while it is open', () => {
  const p = puzzle(puzzleIds(3)[0], 3, 0), url = 'https://example.com/kage/';
  assert.equal(postText(p, { score: 29, comment: 'あ' }, url), 'お題「ハート」\n結果「あ」29点\n100点の並び方、わかる人いる？\n#KAGEA #影絵ゲーム\nhttps://example.com/kage/');
  assert.ok(!postText(p, { score: 100, comment: 'あ' }, url).includes('わかる人'));
  assert.ok(!postText({ name: '絵' }, { score: 29, comment: 'あ' }, url).includes('わかる人'));
});

test('every puzzle can be solved for 100 within the limits of the game, with nobody inside another or out of sight', () => {
  for (let n = 1; n <= 8; n++) {
    const ids = puzzleIds(n);
    assert.ok(ids.length >= (n === 1 ? 3 : 15), `${n} players have only ${ids.length} themes`);
    for (const id of ids) for (let k = 0; k < variants(id, n); k++) {
      const p = puzzle(id, n, k), st = makeStage(p.seed);
      assert.equal(p.solution.length, n);
      const states = p.solution.map((s) => ({ ...s, p: clampPos(st, s.p) }));
      assert.equal(evaluate(st, p, states).score, 100, `${id} ${n} ${k}`);
      assert.ok(overlap(states) <= TOUCH + 0.005, `${id} ${n} ${k}: bodies overlap by ${overlap(states)}`);
      assert.ok(states.every((s) => onScreen(st, s.p)), `${id} ${n} ${k}: somebody is off screen`);
    }
  }
});
