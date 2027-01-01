// Targets that can really be solved: each one is the shadow of bodies placed by tools/make-puzzles.js,
// so the same number of players can always reach 100 on the same stage.
import { THEMES, THEME_BY_ID, MASK_SIZE, cleanName } from './themes.js';
import { PUZZLES } from './puzzles.js';
import { makeStage } from './stage.js';
import { shadowMask } from './score.js';
import { quatNorm } from './vec.js';

/** Ids of the themes that n players can make. */
export const puzzleIds = (n) => Object.keys(PUZZLES[n]);
export const variants = (id, n) => PUZZLES[n][id].length;

/**
 * The k-th puzzle of a theme for n players, or null. solution: the player states that score 100.
 * ideal, scale: the drawing that the target imitates, and its size on the wall.
 */
export function puzzle(id, n, k) {
  // The arguments may come from someone else's browser.
  const row = Number.isInteger(n) && Number.isInteger(k) && Object.hasOwn(PUZZLES, n) && Object.hasOwn(PUZZLES[n], id) && PUZZLES[n][id][k];
  if (!row) return null;
  const [seed, scale, ...bodies] = row;
  const solution = bodies.map((b) => ({ p: b.slice(0, 3).map((x) => x / 1000), q: quatNorm(b.slice(3, 7).map((x) => x / 1000)), i: b[8] ?? 0, b: b[7] }));
  return { id, name: THEME_BY_ID[id].name, n, k, seed, ideal: THEME_BY_ID[id], scale: scale / 1000, solution, mask: shadowMask(makeStage(seed), solution, MASK_SIZE) };
}

/** Puzzles travel as a reference, picture themes as a name plus one bit per pixel. */
export function packTheme(theme) {
  if (theme.solution) return { id: theme.id, n: theme.n, k: theme.k };
  const bytes = new Uint8Array(theme.mask.length / 8);
  theme.mask.forEach((v, k) => { bytes[k >> 3] |= v << (k & 7); });
  return { name: theme.name, bits: btoa(String.fromCharCode(...bytes)) };
}

export function unpackTheme(t) {
  if (typeof t?.bits !== 'string') return puzzle(t?.id, t?.n, t?.k) ?? THEMES[0];
  const bytes = atob(t.bits), mask = new Uint8Array(MASK_SIZE * MASK_SIZE);
  if (bytes.length * 8 !== mask.length) return THEMES[0];
  for (let k = 0; k < mask.length; k++) mask[k] = (bytes.charCodeAt(k >> 3) >> (k & 7)) & 1;
  return { id: 'original', name: cleanName(t.name, 'これ'), mask };
}
