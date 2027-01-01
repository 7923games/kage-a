// Two people share the same poses: a round one made of capsules and a boxy one made of square bars.
// Both are just head, trunk and four limbs of one constant thickness. Besides them there are two plain
// shapes without limbs, a capsule and a block, which come in a few proportions instead of poses ("forms").
// Rendering and scoring both use these exact shapes, so what players see is what gets scored.
import { add, mad, sub, mul, dot, cross, norm, rotate } from './vec.js';

const TRUNK = 0.5, HEAD = 0.31, ARM = 0.32, LEG = 0.42;
const R_TRUNK = 0.16, R_HEAD = 0.18, R_LIMB = 0.085;

const U = [0, 1, 0], D = [0, -1, 0], F = [0, 0, 1], BACK = [0, 0, -1];
const mirror = ([x, y, z]) => [-x, y, z];
const both = (...bones) => [bones.map(mirror), bones];

// Bone directions in body space (the body faces +Z). Limbs are [-X side, +X side], each [upper, lower].
// boxyArms replaces arms where the boxy body's wide shoulders would put an arm across the head.
const POSES = [
  { name: 'きをつけ', arms: both([0.15, -1, 0], D), legs: both(D, D) },
  { name: '大の字', arms: both([1, 0.25, 0], [1, 0.25, 0]), legs: both([0.65, -1, 0], [0.65, -1, 0]) },
  { name: 'バンザイ', arms: both([0.6, 1, 0], [0.4, 1, 0]), legs: both(D, D) },
  { name: 'ガニ股', arms: both([1, 0.05, 0], [0, 1, 0]), legs: both([1, -0.35, 0], [-0.1, -1, 0]) },
  { name: 'シェー', arms: [[[-1, -0.5, 0], [0.8, -0.9, 0]], [[0.8, 1, 0], [-0.3, 1, 0]]], legs: [[D, D], [[1, -0.35, 0], [-0.8, -1, 0]]] },
  { name: 'バレリーナ', arms: both([0.7, 1, 0], [-0.6, 1, 0]), legs: [[D, D], [[1, 0.15, 0], [1, 0.15, 0]]] },
  { name: 'だんごむし', spine: [0, 0.75, 0.65], head: [0, -0.35, 1], arms: both([0.2, -1, 0.3], [-0.3, -0.7, -0.5]), legs: both([0, 0.3, 1], [0, -1, -0.5]) },
  { name: 'エル字', arms: both([0.1, 0.05, 1], F), legs: both(F, F) },
  { name: 'おじぎ', spine: [0, 0.1, 1], arms: both(D, D), legs: both(D, D) },
  { name: 'よつんばい', spine: [0, 0.05, 1], head: [0, 0.6, 1], arms: both(D, D), legs: both(D, BACK) },
  { name: '三日月', spine: [0.45, 1, 0], head: [0.85, 1, 0], arms: [[[0.75, 1, 0], [1, 0.6, 0]], [[1, 0.75, 0], [1, 0.3, 0]]], boxyArms: [[[-1, -0.2, 0], [-0.7, -1, 0]], [[1, 0.1, 0], [1, -0.6, 0]]], legs: both(D, D).map(() => [[0.1, -1, 0], [0.6, -1, 0]]) },
  { name: 'ダッシュ', spine: [0, 1, 0.35], arms: [[[0, -0.5, 1], [0, 0.8, 0.8]], [[0, -0.6, -1], [0, -0.9, 0.3]]], legs: [[[0, -0.6, -0.9], [0, 0.15, -1]], [[0, -0.2, 1], [0, -1, 0.1]]] },
];

const mid = (lo, hi) => mul(add(lo, hi), -0.5);

/** The body's own axes for a pose. */
function frame(p) {
  const spine = norm(p.spine ?? U);
  // Shoulder/hip axis: body X made perpendicular to the spine.
  return { spine, side: norm(sub([1, 0, 0], mul(spine, spine[0]))), headDir: norm(p.head ?? spine) };
}

/** Moves the bones so that the body turns around the middle of its bounding box. */
function centre(bones, reach) {
  const lo = [9, 9, 9], hi = [-9, -9, -9];
  for (const bone of bones) for (const q of [bone[0], bone[1]]) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], q[k] - reach(bone));
    hi[k] = Math.max(hi[k], q[k] + reach(bone));
  }
  const c = mid(lo, hi);
  return bones.map(([a, b, ...rest]) => [add(a, c), add(b, c), ...rest]);
}

/** Round body: capsules [a, b, radius]. */
function buildRound(p) {
  const { spine, side, headDir } = frame(p);
  const pelvis = [0, 0, 0];
  const chest = mad(pelvis, spine, TRUNK);
  const head = mad(chest, headDir, HEAD);
  const caps = [[pelvis, chest, R_TRUNK], [head, mad(head, headDir, 0.02), R_HEAD]];
  [-1, 1].forEach((s, i) => {
    const limb = (from, [a, b], l) => {
      const joint = mad(from, norm(a), l);
      caps.push([from, joint, R_LIMB], [joint, mad(joint, norm(b), l), R_LIMB]);
    };
    limb(mad(mad(chest, spine, 0.04), side, 0.15 * s), p.arms[i], ARM);
    limb(mad(pelvis, side, 0.09 * s), p.legs[i], LEG);
  });
  return centre(caps, ([, , r]) => r);
}

// The boxy body has its own proportions: wide shoulders, a neck and slimmer, shorter limbs,
// so that daylight shows between arms, trunk and legs and every pose stays readable.
const B = { trunk: 0.46, waist: 0.18, depth: 0.12, limb: 0.065, shoulder: 0.33, hip: 0.115, neck: 0.09, head: 0.31, arm: 0.27, leg: 0.36 };

/** Boxy body: square bars [a, b, [half width, half depth], extra length at a, extra length at b]. */
function buildBoxy(p) {
  const { spine, side, headDir } = frame(p);
  const w = [B.limb, B.limb];
  const top = mul(spine, B.trunk), across = mad(top, spine, -B.limb), chin = mad(top, headDir, B.neck);
  const bars = [
    [[0, 0, 0], top, [B.waist, B.depth], 0, 0],
    [mad(across, side, -B.shoulder), mad(across, side, B.shoulder), w, B.limb, B.limb],
    [top, chin, [0.06, 0.06], 0.05, 0],
    [chin, mad(chin, headDir, B.head), [B.head / 2, B.head / 2], 0, 0],
  ];
  [-1, 1].forEach((s, i) => {
    // The upper bar runs on to square off the elbow or knee; the ends are cut straight.
    const limb = (from, [a, b], l) => {
      const joint = mad(from, norm(a), l);
      bars.push([from, joint, w, 0, B.limb], [joint, mad(joint, norm(b), l), w, 0, 0]);
    };
    limb(mad(across, side, B.shoulder * s), (p.boxyArms ?? p.arms)[i], B.arm);
    limb(mul(side, B.hip * s), p.legs[i], B.leg);
  });
  return centre(bars, () => B.limb);
}

// The plain shapes stand upright and face +Z like everybody else. Their forms: normal, long and thin, short.
// None of them is a ball or a cube, and no two sides of a block are alike, so turning always changes the shadow.
export const CAPSULES = [[0.3, 0.4], [0.17, 0.62], [0.34, 0.17]];                    // radius, half length of the straight part
export const BLOCKS = [[0.36, 0.65, 0.2], [0.17, 0.8, 0.12], [0.44, 0.31, 0.2]];     // half width, height and depth
const capsule = ([r, half]) => [[[0, -half, 0], [0, half, 0], r]];
const block = ([w, h, d]) => [[[0, -h, 0], [0, h, 0], [w, d], 0, 0]];

/**
 * Bones in body space by body type, then by pose or form. Types: 0 = round person, 1 = boxy person, 2 = capsule,
 * 3 = block. So the odd ones are made of bars and the even ones of capsules.
 */
export const BONES = [POSES.map(buildRound), POSES.map(buildBoxy), CAPSULES.map(capsule), BLOCKS.map(block)];
export const BODY_COUNT = BONES.length;
export const isBars = (type) => type % 2 === 1;
/** Is it a plain shape, which has a face? */
export const isPlain = (type) => type > 1;

/** Oriented box { c, axes, half } of a bar, kept square to the front of the body. */
export function boxOf([a, b, [w, h], e0, e1]) {
  const d = sub(b, a), l = Math.sqrt(dot(d, d));
  const z = l > 1e-6 ? mul(d, 1 / l) : U;
  const ref = Math.abs(z[2]) > 0.8 ? U : F;
  const y = norm(mad(ref, z, -dot(ref, z)));
  return { c: mad(mul(add(a, b), 0.5), z, (e1 - e0) / 2), axes: [cross(y, z), y, z], half: [w, h, (l + e0 + e1) / 2] };
}

const size = (v) => Math.sqrt(dot(v, v));
/** Bounding radius around the body's centre, [body type][pose or form]. */
export const REACH = BONES.map((poses, type) => poses.map((bones) => Math.max(...(isBars(type)
  ? bones.map(boxOf).map(({ c, half }) => size(c) + size(half))
  : bones.flatMap(([a, b, r]) => [size(a) + r, size(b) + r])))));

/** World-space parts of a player state { p, q, i, b }: capsules or boxes, depending on the body type b. */
export function worldParts(s) {
  const at = (v) => add(rotate(s.q, v), s.p);
  if (!isBars(s.b)) return BONES[s.b][s.i].map(([a, b, r]) => ({ a: at(a), b: at(b), r }));
  return BONES[s.b][s.i].map(boxOf).map(({ c, axes, half }) => ({ c: at(c), axes: axes.map((v) => rotate(s.q, v)), half }));
}
