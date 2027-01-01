import { View } from './view.js';
import { Input } from './input.js';
import { drawTheme, guideCanvas, shareImage } from './picture.js';
import { play, music, musicSpeed, toggleMute, getVolume, setVolume } from './sound.js';
import { hostRoom, joinRoom, joinOpenRoom, isCode, isOpenCode, CODE_LENGTH } from './net.js';
import { setupOdai, takeOdai, isOdaiOpen } from './odai.js';
import { postText } from '../shared/comments.js';
import { makeStage, spawnState } from '../shared/stage.js';
import { unpackTheme, puzzle, puzzleIds } from '../shared/puzzle.js';
import { quatAxis, quatMul, mul, sub, add, mad } from '../shared/vec.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  n.append(...kids);
  return n;
};

const view = new View($('view'));
let session = null, hosting = false, open = false, room = null, myId = 0, round = null, result = null, shot = null, demo = null;
let seenKeys = false; // the controls are only shown during your first round
let nextAt = null; // when an open room moves on by itself
let timers = [];
const later = (f, ms) => timers.push(setTimeout(f, ms));
const cancelTimers = () => { timers.forEach(clearTimeout); timers = []; };

const screen = (s) => { document.body.dataset.screen = s; };
const current = () => document.body.dataset.screen;
const me = () => room?.players.find((p) => p.id === myId);

let toastTimer;
function toast(msg, ms = 3500) {
  $('toast').textContent = msg;
  $('toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), ms);
}

/** Huge text across the whole screen. kind: 'text' or 'count'. */
function alarm(text, kind, long = false) {
  const a = $('alarm');
  a.className = '';
  a.textContent = text;
  if (!text) return;
  void a.offsetWidth; // restart the animation
  a.className = `on ${kind}${long ? ' long' : ''}`;
}

// ---------- network ----------
const send = (m) => session?.send(m);
const receive = (m) => { if (Object.hasOwn(on, m.t)) on[m.t](m); };

/** Browsers talk to each other directly, which shows them each other's IP address: ask once, before the first time. */
function consent() {
  if (localStorage.getItem('kage.consent') === '1') return Promise.resolve();
  $('consent').showModal();
  // Backing out simply leaves this waiting, and the next question replaces it. (The dialog's close
  // event is no use here: it can arrive late, when the next question is already open.)
  return new Promise((resolve) => {
    $('consent-ok').onclick = () => {
      localStorage.setItem('kage.consent', '1');
      resolve();
    };
  });
}

let entering = false;
/** Makes or joins a room (isOpen: with strangers), keeping the menu locked while the browsers find each other. */
async function enter(asHost, isOpen, connect) {
  if (entering) return;
  entering = true;
  hosting = asHost;
  open = isOpen;
  const buttons = document.querySelectorAll('[data-enter]');
  buttons.forEach((b) => { b.disabled = true; });
  toast('つないでいます…', 30000);
  try {
    session = await connect();
    $('toast').classList.remove('on');
  } catch (e) {
    toast(e.message, 7000);
    if (e.none) openTab('create');
  }
  entering = false;
  buttons.forEach((b) => { b.disabled = false; });
}

function lost() {
  goTitle();
  toast('部屋を作った人との接続が切れました。', 6000);
}
addEventListener('pagehide', () => session?.leave());

const on = {
  joined: (m) => {
    myId = m.id;
    round = result = null;
    screen('lobby');
    music('title');
  },
  room: (m) => {
    room = m.room;
    nextAt = Number.isFinite(room.next) ? performance.now() + room.next : null;
    renderLobby();
    renderOk();
    renderHost();
  },
  round: startRound,
  st: (m) => {
    if (!round || round.done) return;
    view.setHumans(m.s.map((s) => (s.id === myId ? { ...s, ...input.me } : s)), myId, false);
  },
  reveal,
};

// ---------- title ----------
for (let n = 2; n <= 8; n++) {
  $('opt-max').append(el('label', {}, el('input', { type: 'radio', name: 'max', value: n, checked: n === 3 }), String(n)));
}
$('name').value = localStorage.getItem('kage.name') ?? '';
const myName = () => {
  const n = $('name').value.trim();
  localStorage.setItem('kage.name', n);
  return n;
};

function openTab(which) {
  for (const t of ['create', 'join']) {
    $(`tab-${t}`).setAttribute('aria-selected', String(t === which));
    $(`pane-${t}`).hidden = t !== which;
  }
}
$('tab-create').onclick = () => openTab('create');
$('tab-join').onclick = () => openTab('join');

$('pane-create').onsubmit = async (e) => {
  e.preventDefault();
  const max = +document.querySelector('input[name=max]:checked').value;
  const isOpen = e.submitter?.value === 'open';
  await consent();
  const own = isOpen ? {} : { takeTheme: takeOdai, busy: isOdaiOpen }; // strangers never get to see pictures
  enter(true, isOpen, () => hostRoom({ max, open: isOpen, name: myName(), ...own, onMessage: receive }));
};
$('practice').onclick = () => enter(true, false, () => hostRoom({ max: 1, name: myName(), onMessage: receive }));
$('join-open').onclick = async () => {
  await consent();
  enter(false, true, () => joinOpenRoom({
    name: myName(), onMessage: receive, onLost: lost, onLook: (a, b) => toast(`${a}〜${b}の部屋をさがしています…`, 30000),
  }));
};
$('join-form').onsubmit = async (e) => {
  e.preventDefault();
  const code = $('code').value.trim().toUpperCase();
  if (!isCode(code)) return toast(`${CODE_LENGTH}文字の部屋コードか、オープンな部屋の番号を入れてください。`);
  await consent();
  enter(false, isOpenCode(code), () => joinRoom({ code, name: myName(), onMessage: receive, onLost: lost }));
};

function goTitle() {
  cancelTimers();
  alarm('');
  session = room = round = result = null;
  input.active = false;
  screen('title');
  music('title');
  startDemo();
}
document.querySelectorAll('[data-leave]').forEach((b) => { b.onclick = () => { session?.leave(); goTitle(); }; });

// ---------- lobby ----------
function renderLobby() {
  $('lobby-code').textContent = room.code;
  $('lobby-kind').hidden = !open;
  $('lobby-players').replaceChildren(...Array.from({ length: room.max }, (_, i) => {
    const p = room.players[i];
    if (!p) return el('li', { className: 'empty', textContent: '待っています' });
    return el('li', { textContent: p.id === myId ? `${p.name}（あなた）` : p.name });
  }));
  const lobby = room.phase === 'lobby';
  $('start').hidden = !(lobby && hosting);
  tickNext();
}
$('start').onclick = () => session?.start();
$('copy-link').onclick = async () => {
  const url = `${location.origin}${location.pathname}?room=${room.code}`;
  try {
    await navigator.clipboard.writeText(url);
    toast('招待リンクをコピーしました。');
  } catch {
    toast(url, 10000);
  }
};

// ---------- round ----------
const input = new Input($('view'), {
  locked: () => !!me()?.ok,
  ok: () => toggleOk(),
  pose: () => play('pose'),
});

function startRound(m) {
  cancelTimers();
  alarm('');
  demo = result = null;
  if (shot) { URL.revokeObjectURL(shot.url); shot = null; }
  // In an open room a picture is refused here too, whatever the host's browser sends.
  const theme = unpackTheme(open ? { ...m.theme, bits: null } : m.theme), stage = makeStage(m.seed);
  round = { theme, stage, endsAt: performance.now() + m.ms, done: false, lastSent: '', left: null, meUntil: 0 };
  view.shift = 0;
  view.resize();
  view.setStage(stage);
  view.setGuide(guideCanvas(theme));
  view.setHumans([], myId);
  view.setHumans(m.states, myId);
  input.begin(stage, m.states.find((s) => s.id === myId));
  drawTheme($('goal'), theme);
  $('goal').title = theme.name;
  const go = () => {
    screen('play');
    input.active = true;
    round.meUntil = performance.now() + 4000;
    $('keys').classList.toggle('off', seenKeys && room.max > 1);
    if (room.max === 1) return; // the keys stay up while practising
    seenKeys = true;
    later(() => $('keys').classList.add('off'), 20000);
  };
  music('play');
  if (m.intro > 0) {
    input.active = false;
    drawTheme($('intro-goal'), theme);
    $('intro-name').textContent = theme.name;
    screen('intro');
    play('start');
    later(go, m.intro);
  } else go();
}

function renderOk() {
  const ok = !!me()?.ok;
  $('ok').setAttribute('aria-pressed', String(ok));
  $('ok-label').textContent = ok ? 'やっぱり待って' : 'OK！';
  $('ok-count').textContent = room.players.length > 1 ? `${room.players.filter((p) => p.ok).length}/${room.players.length}` : '';
}

function toggleOk() {
  if (!round || round.done || !input.active) return;
  const v = !me()?.ok;
  send({ t: 'ok', v, s: input.me });
  if (v) play('ok');
}
$('ok').onclick = () => { $('ok').blur(); toggleOk(); };

setInterval(() => {
  if (!round || round.done || !input.active || me()?.ok) return;
  const { p, q, i, b } = input.me;
  const r = (a) => a.map((x) => Math.round(x * 1e4) / 1e4);
  const s = JSON.stringify({ t: 's', p: r(p), q: r(q), i, b });
  if (s !== round.lastSent) { send(JSON.parse(s)); round.lastSent = s; }
}, 1000 / 15);

// Runs on a timer as well as on frames, so the calls still come when the tab is throttled.
function tickClock() {
  if (!round || round.done || !input.active) return;
  const left = Math.max(0, Math.ceil((round.endsAt - performance.now()) / 1000));
  if (left === round.left) return;
  const first = round.left === null;
  round.left = left;
  $('clock').textContent = left;
  $('clock').classList.toggle('hurry', left <= 10);
  if (left <= 10) musicSpeed(1.15);
  if (first && left !== 20 && left > 10) return;
  if (left === 20 || left === 10) {
    alarm(`残り${left}秒`, 'text', left === 20);
    play('call');
  } else if (left < 10 && left > 0) {
    alarm(String(left), 'count');
    play('tick');
  }
}
setInterval(tickClock, 100);

// ---------- result ----------
function reveal(m) {
  if (!round) return;
  cancelTimers();
  round.done = true;
  input.active = false;
  input.keys.clear();
  result = m;
  const r = round;
  view.setHumans(m.states, myId);
  screen('reveal');
  music(null); // silence before the light
  alarm('せーの', 'text');
  later(() => { alarm(''); play('light'); view.setLight(1); }, 1000);
  later(async () => {
    const blob = await shareImage(view, r.theme, m);
    if (round !== r) return;
    shot = { blob, url: URL.createObjectURL(blob) };
    $('shot').src = shot.url;
    $('shot').alt = `お題「${r.theme.name}」の影絵。${m.comment}。${m.score}点`;
    renderHost();
    screen('result');
    music('title');
    play('result');
  }, 4300);
}

function renderHost() {
  $('next').hidden = !hosting;
  document.querySelectorAll('[data-host]').forEach((b) => { b.hidden = !hosting || open || room.max === 1; });
  tickNext();
}
function tickNext() {
  if (!room) return;
  const put = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
  const left = nextAt === null ? null : Math.max(0, Math.ceil((nextAt - performance.now()) / 1000));
  put('res-wait', left !== null ? `あと${left}秒で次のお題へ進みます。` : hosting ? '' : '次のお題を待っています。');
  put('lobby-msg', room.phase !== 'lobby' ? '次のお題から参加します。'
    : (left !== null ? `あと${left}秒で始まります。そろえばすぐ始まります。` : 'そろったら始まります。')
      + (hosting ? 'この画面は開いたままにしてください。' : ''));
}
setInterval(tickNext, 250);
$('next').onclick = () => session?.start();

const fileName = () => `kage-a_${round.theme.id}.png`;
function saveImage() {
  el('a', { href: shot.url, download: fileName() }).click();
}
$('save').onclick = saveImage;

// X's web intent cannot attach files, so the image goes through the clipboard
// (or the OS share sheet on phones).
$('post').onclick = async () => {
  const text = postText(round.theme, result, new URL('.', location.href).href); // without ?room= and the like
  const file = new File([shot.blob], fileName(), { type: 'image/png' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], text }); } catch { /* closed by the user */ }
    return;
  }
  let copied = false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': shot.blob })]);
    copied = true;
  } catch {
    saveImage();
  }
  toast(copied ? '画像をコピーしました。Xの投稿画面で Ctrl+V（Macは ⌘V）で貼り付けてください。'
    : '画像を保存しました。Xの投稿画面で添付してください。', 9000);
  window.open(`https://x.com/intent/post?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
};

const slider = document.querySelector('#volume input');
slider.value = getVolume();
slider.oninput = () => setVolume(+slider.value);
slider.onchange = () => { play('ok'); slider.blur(); }; // a sample at the new volume
addEventListener('keydown', (e) => {
  if (e.code !== 'KeyM' || e.repeat || e.ctrlKey || e.metaKey || e.target.matches?.('input:not([type=range])')) return;
  toggleMute();
  slider.value = getVolume();
});

// ---------- title backdrop: a lit stage with a few posing mannequins ----------
function startDemo() {
  const stage = makeStage(11);
  view.shift = innerWidth > 900 ? 0.12 : 0;
  view.resize();
  view.setStage(stage);
  view.setHumans([], myId);
  const mid = add(stage.wall, mul(sub(stage.light, stage.wall), 0.4));
  const q = spawnState(stage, 0, 1).q;
  demo = { t: 0, base: [-1.1, 0, 1.1].map((x, i) => ({ id: -1 - i, p: mad(mid, stage.u, x), q })) };
  updateDemo(0, true);
  view.setLight(1);
  view.setDoors(1);
}
const DEMO_POSES = [1, 5, 3, 2, 4, 10, 6];
function updateDemo(dt, snap = false) {
  demo.t += dt;
  const beat = Math.floor(demo.t / 1.8);
  view.setHumans(demo.base.map((s, k) => ({
    ...s,
    p: [s.p[0], s.p[1] + Math.sin(demo.t * 0.8 + k * 2) * 0.15, s.p[2]],
    q: quatMul(quatAxis([0, 1, 0], Math.sin(demo.t * 0.5 + k) * 0.5), s.q),
    i: k ? (beat + k) % 3 : DEMO_POSES[beat % DEMO_POSES.length],
    b: [0, 2, 3][k],
  })), myId, snap);
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  // The first rAF timestamp can predate `last`, hence the lower bound.
  const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
  last = now;
  if (demo) updateDemo(dt);
  if (round && !round.done) {
    input.update(dt);
    const h = view.humans.get(myId);
    h?.set(input.me, false);
    const show = !!h && now < round.meUntil;
    $('me').hidden = !show;
    if (show) {
      const [x, y] = view.above(h);
      $('me').style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    }
  }
  view.update(dt, myId);
  view.render();
}

music('title');
setupOdai({
  changed: (n) => document.querySelectorAll('[data-odai]').forEach((b) => { b.textContent = `画像からお題をつくる${n ? `（${n}）` : ''}`; }),
  closed: () => { if (hosting) session?.startIfFull(); },
});
startDemo();
requestAnimationFrame(frame);
const invited = new URLSearchParams(location.search).get('room');
if (invited) {
  openTab('join');
  $('code').value = invited.toUpperCase().slice(0, CODE_LENGTH);
}
if (location.hash === '#themes') {
  screen('themes');
  // Contact sheet for checking the silhouettes after running tools/make-puzzles.js
  document.body.style.overflow = 'auto';
  const all = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => puzzleIds(n).map((id) => puzzle(id, n, 0)));
  document.body.replaceChildren(...all.map((t) => {
    const c = el('canvas', { width: 150, height: 150, title: `${t.name} (${t.n})` });
    drawTheme(c, t);
    return c;
  }));
}
