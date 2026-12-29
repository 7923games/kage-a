// Deterministic stage generation: the server only sends a seed, every client builds the same room.
import { add, sub, mad, mul, dot, cross, len, norm, clamp, quatAxis } from './vec.js';

export const WALL_HALF = 2.7; // the wall is a square, and the whole of it is the picture
export const FOV = 50;        // vertical FOV at 16:9

// Degrees away from the wall's normal
const LIGHT_SIDE = [4, 22], LIGHT_UP = [-6, 14], CAMERA_SIDE = [20, 45], TILT = 5;

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const RAD = Math.PI / 180;

/** Normalised screen position of a world point for the given camera at 16:9. */
export function project(cam, target, p) {
  const f = norm(sub(target, cam));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const d = sub(p, cam);
  const z = dot(d, f);
  const t = Math.tan((FOV / 2) * RAD);
  return [dot(d, r) / (z * t * (16 / 9)), dot(d, u) / (z * t), z];
}

export function makeStage(seed) {
  const rand = rng(seed);
  const range = (a, b) => a + (b - a) * rand();
  const sign = () => (rand() < 0.5 ? -1 : 1);

  // Wall
  const yaw = range(0, Math.PI * 2);
  const tilt = range(-TILT, TILT) * RAD;
  const n = [Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt)];
  const v = norm(sub([0, 1, 0], mul(n, n[1])));
  const u = cross(mul(n, -1), v); // "right" for someone facing the wall
  const wall = [range(-3, 3), range(2.9, 3.7), range(-3, 3)];

  // Light
  const la = Math.tan(range(...LIGHT_SIDE) * sign() * RAD);
  const le = Math.tan(range(...LIGHT_UP) * RAD);
  const ldir = norm(add(add(n, mul(u, la)), mul(v, le)));
  const light = mad(wall, ldir, range(7.5, 10));
  light[1] = clamp(light[1], 0.8, 8);

  // Camera: retry until the lamp and the whole wall are comfortably on screen.
  const target = mad(wall, n, 3.2);
  target[1] = 2.7;
  const mustSee = [light];
  for (const x of [-1, 1]) for (const y of [-1, 1]) {
    mustSee.push(add(wall, add(mul(u, x * WALL_HALF), mul(v, y * WALL_HALF))));
  }
  let camera;
  for (let k = 0; k < 400; k++) {
    const ca = range(...CAMERA_SIDE) * sign() * RAD;
    const dist = range(9.5, 12) + k * 0.03;
    const flat = norm([n[0], 0, n[2]]);
    const h = add(mul(flat, Math.cos(ca) * dist), mul(u, Math.sin(ca) * dist));
    camera = [wall[0] + h[0], range(2.5, 7), wall[2] + h[2]];
    if (len(sub(camera, light)) < 4) continue;
    if (mustSee.every((p) => {
      const [x, y, z] = project(camera, target, p);
      return z > 2 && Math.abs(x) < 0.86 && Math.abs(y) < 0.8;
    })) break;
  }
  return { seed, wall, n, u, v, light, camera, target };
}

/** Keep a player inside the playable volume. */
export function clampPos(st, p) {
  const flatN = norm([st.n[0], 0, st.n[2]]);
  const depth = dot(sub(st.light, st.wall), st.n);
  let out = [p[0], clamp(p[1], 0.2, 6), p[2]];
  // u and flatN are horizontal, so these two corrections never change the height.
  let d = sub(out, st.wall);
  const x = dot(d, st.u), a = dot(d, st.n);
  out = mad(out, st.u, clamp(x, -4, 4) - x);
  out = mad(out, flatN, (clamp(a, 1.1, depth) - a) / dot(flatN, st.n));
  d = sub(out, st.light);
  const l = len(d);
  if (l < 1.3) out = add(st.light, l > 1e-3 ? mul(d, 1.3 / l) : mul(st.n, -1.3));
  return out;
}

export function spawnState(st, idx, count) {
  // Line up on the floor in front of the wall, below the picture: doing nothing should not score.
  const mid = add(st.wall, mul(sub(st.light, st.wall), 0.45));
  const p = mad(mid, st.u, (idx - (count - 1) / 2) * Math.min(0.9, 3.2 / count));
  p[1] = 0.9;
  return { p: clampPos(st, p), q: quatAxis([0, 1, 0], Math.atan2(st.n[0], st.n[2])), i: 0, b: 2 }; // as a capsule, the easiest body to place
}
