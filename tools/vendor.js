// Copies the browser libraries into docs/vendor, so the published folder needs nothing else.
import { copyFileSync, mkdirSync } from 'node:fs';

const to = new URL('../docs/vendor/', import.meta.url);
mkdirSync(to, { recursive: true });
for (const [from, name] of [
  ['three/build/three.module.js', 'three.module.js'],
  ['three/build/three.core.js', 'three.core.js'],
  ['three/LICENSE', 'three.LICENSE.txt'],
  ['peerjs/dist/peerjs.min.js', 'peerjs.min.js'],
  ['peerjs/LICENSE', 'peerjs.LICENSE.txt'],
]) copyFileSync(new URL(`../node_modules/${from}`, import.meta.url), new URL(name, to));
