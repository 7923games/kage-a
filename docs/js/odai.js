// Theme maker: the host picks a picture, it becomes a silhouette, and it is played next.
// The picture never leaves this browser; only the finished silhouette is sent to the players.
import { binarize } from '../shared/binarize.js';
import { cleanName } from '../shared/themes.js';
import { drawTheme } from './picture.js';

const $ = (id) => document.getElementById(id);
const WORK = 256; // the picture is shrunk to this before processing
const MAX_QUEUE = 20;

const queue = [];
let source = null, made = null, onChange = () => {};

export const takeOdai = () => {
  const t = queue.shift() ?? null;
  if (t) renderQueue();
  return t;
};
export const isOdaiOpen = () => $('odai').open;

const hint = (text) => { $('odai-hint').textContent = text; $('odai-hint').hidden = !text; };

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const w = img.naturalWidth || WORK, h = img.naturalHeight || WORK, k = WORK / Math.max(w, h);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * k));
      c.height = Math.max(1, Math.round(h * k));
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(g.getImageData(0, 0, c.width, c.height));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('unreadable')); };
    img.src = url;
  });
}

function update(auto) {
  const res = binarize(source, { level: auto ? null : +$('odai-level').value, flip: $('odai-flip').checked });
  if (auto) $('odai-level').value = res.level;
  made = res.mask;
  $('odai-view').hidden = !made;
  $('odai-add').disabled = !made;
  if (made) drawTheme($('odai-view'), { mask: made });
  hint(made ? '' : '影にできる形が見つかりません。濃さを変えてみてください。');
}

async function open(file) {
  if (!file) return;
  try {
    source = await loadImage(file);
  } catch {
    return hint('この画像は読み込めませんでした。JPEGかPNGをえらんでください。');
  }
  $('odai-flip').checked = false;
  $('odai-name').value = '';
  $('odai-tune').hidden = false;
  $('odai-pick').textContent = '別の画像をえらぶ';
  update(true);
}

function reset() {
  source = made = null;
  $('odai-view').hidden = $('odai-tune').hidden = true;
  $('odai-pick').textContent = '画像をえらぶ';
  hint('形がはっきりした画像がおすすめです。');
}

function renderQueue() {
  $('odai-queue').hidden = !queue.length;
  $('odai-list').replaceChildren(...queue.map((t) => {
    const b = document.createElement('button'), c = document.createElement('canvas');
    b.type = 'button';
    b.title = b.ariaLabel = `${t.name}を取り消す`;
    c.width = c.height = 112;
    drawTheme(c, t);
    b.append(c);
    b.onclick = () => { queue.splice(queue.indexOf(t), 1); renderQueue(); };
    const li = document.createElement('li');
    li.append(b);
    return li;
  }));
  onChange(queue.length);
}

export function setupOdai({ changed, closed }) {
  onChange = changed;
  const box = $('odai'), drop = $('odai-drop');
  document.querySelectorAll('[data-odai]').forEach((b) => { b.onclick = () => { reset(); box.showModal(); }; });
  $('odai-close').onclick = () => box.close();
  box.addEventListener('close', closed);
  $('odai-pick').onclick = () => $('odai-file').click();
  $('odai-file').onchange = (e) => { open(e.target.files[0]); e.target.value = ''; };
  box.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  box.addEventListener('dragleave', () => drop.classList.remove('over'));
  box.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); open(e.dataTransfer.files[0]); });
  $('odai-level').oninput = () => update(false);
  $('odai-flip').onchange = () => update(false);
  $('odai-add').onclick = () => {
    if (queue.length >= MAX_QUEUE) return hint('お題は20個までです。');
    queue.push({ id: 'original', name: cleanName($('odai-name').value, 'これ'), mask: made });
    reset();
    hint('お題に入れました。続けてもう1枚えらべます。');
    renderQueue();
  };
}
