// Browser-to-browser connections (WebRTC through PeerJS). PeerJS' free public server only
// introduces the browsers to each other; the game traffic then goes directly between them.
import { Room } from './room.js';

const PREFIX = 'kage-a-v1-';
const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
export const CODE_LENGTH = 5;
// Open rooms are simply numbered, so that strangers can find them by trying the numbers in turn.
const openCode = (n) => String(n).padStart(CODE_LENGTH, '0');
export const isOpenCode = (code) => /^\d+$/.test(code);
export const isCode = (code) => /^([A-Z]{5}|\d{5})$/.test(code);
const AUTO_START_MS = 30000;
const AUTO_NEXT_MS = 24300; // 4.3 s of lights-on, then 20 s of result screen
const LOOK_AT_ONCE = 10, LOOK_MS = 8000, OPEN_TRIES = 300;
const BEAT_MS = 2000, SILENT_MS = 15000, CONNECT_MS = 20000;

const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(CODE_LENGTH)), (x) => ABC[x % ABC.length]).join('');

const reason = (e) => ({
  'peer-unavailable': 'その部屋は見つかりませんでした。コードを確かめてください。',
  'browser-incompatible': 'このブラウザでは遊べません。ChromeやEdge、Safariの新しい版を使ってください。',
}[e?.type] ?? '仲介サーバーにつながりませんでした。少し待ってからもう一度ためしてください。');

function openPeer(id) {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
    const fail = (e) => { clearTimeout(timer); peer.destroy(); reject(e); };
    const timer = setTimeout(() => fail(new Error('timeout')), CONNECT_MS);
    peer.once('open', () => { clearTimeout(timer); peer.off('error', fail); resolve(peer); });
    peer.on('error', fail);
  });
}

/** Watches for a connection that went quiet without closing (crash, sleep, lost wifi). */
function watch(conn, onSilent) {
  let last = Date.now();
  conn.on('data', () => { last = Date.now(); });
  const beat = setInterval(() => {
    if (Date.now() - last > SILENT_MS) return onSilent();
    if (conn.open) conn.send({ t: 'hi' });
  }, BEAT_MS);
  conn.on('close', () => clearInterval(beat));
  return () => clearInterval(beat);
}

/** Makes a room that runs in this browser. An open one takes the lowest number that is free. */
export async function hostRoom({ max, open: isOpen = false, name, takeTheme, busy, onMessage }) {
  let peer = null, code = '';
  if (max > 1) {
    for (let tries = 0; !peer; tries++) {
      code = isOpen ? openCode(tries + 1) : newCode();
      try {
        peer = await openPeer(PREFIX + code);
      } catch (e) {
        if (e.type !== 'unavailable-id' || tries >= (isOpen ? OPEN_TRIES : 5)) throw new Error(reason(e));
      }
    }
  }
  const room = new Room({ code, max, ...(isOpen && { autoStartMs: AUTO_START_MS, autoNextMs: AUTO_NEXT_MS }), takeTheme, busy });
  let open = true;
  // The host plays through the same messages as everybody else.
  const self = room.join({
    send: (m) => { const data = JSON.stringify(m); queueMicrotask(() => open && onMessage(JSON.parse(data))); },
    close: () => {},
  }, name);

  const guests = new Set();
  peer?.on('connection', (conn) => {
    if (guests.size >= 24) return conn.close();
    guests.add(conn);
    let player = null;
    const drop = () => {
      stop();
      clearTimeout(late);
      guests.delete(conn);
      if (player) room.leave(player);
      player = null;
      conn.close();
    };
    const stop = watch(conn, drop);
    const late = setTimeout(() => { if (!player) drop(); }, CONNECT_MS);
    const refuse = (msg) => { conn.send({ t: 'err', msg }); setTimeout(drop, 1000); };
    conn.on('data', (m) => {
      if (player) return room.receive(player, m);
      if (!open) return;
      if (m?.t === 'look') return conn.send({ t: 'seat', free: !room.isFull });
      if (m?.t !== 'join') return;
      player = room.join({ send: (x) => { if (conn.open) conn.send(x); }, close: drop }, m.name);
      if (!player) refuse('その部屋は満員です。');
    });
    conn.on('close', drop);
    conn.on('error', () => {});
  });
  // Losing the introduction server only stops new people from joining, so just keep trying.
  peer?.on('error', () => {});
  const retry = setInterval(() => { if (peer?.disconnected && !peer.destroyed) peer.reconnect(); }, 5000);

  return {
    send: (m) => room.receive(self, m),
    start: () => room.startRound(),
    startIfFull: () => room.startIfFull(),
    leave() {
      open = false;
      clearInterval(retry);
      room.close();
      setTimeout(() => peer?.destroy(), 300); // let the goodbyes out first
    },
  };
}

/** Joins a room in someone else's browser. */
export async function joinRoom({ code, name, onMessage, onLost }) {
  const peer = await openPeer().catch((e) => { throw new Error(reason(e)); });
  return new Promise((resolve, reject) => {
    const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    let joined = false, over = false, stop = () => {};
    const end = (msg) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      stop();
      peer.destroy();
      if (joined) onLost();
      else reject(new Error(msg));
    };
    const blocked = 'つながりませんでした。回線の組み合わせによっては遊べないことがあります。別の回線でもためしてください。';
    const timer = setTimeout(() => end(blocked), CONNECT_MS);
    peer.on('error', (e) => { if (!joined) end(e.type === 'peer-unavailable' ? reason(e) : blocked); });
    conn.on('error', () => { if (!joined) end(blocked); });
    conn.on('close', () => end(blocked));
    conn.on('open', () => {
      stop = watch(conn, () => end(blocked));
      conn.send({ t: 'join', name });
    });
    conn.on('data', (m) => {
      if (over || !m || typeof m !== 'object') return;
      if (m.t === 'err') return end(String(m.msg));
      if (m.t === 'joined' && !joined) {
        joined = true;
        clearTimeout(timer);
        resolve({
          send: (x) => { if (conn.open) conn.send(x); },
          leave() { over = true; stop(); conn.close(); setTimeout(() => peer.destroy(), 300); },
        });
      }
      onMessage(m);
    });
  });
}

/** Asks several open rooms at once whether they have a seat. seen: how many of them exist. */
function askForSeats(peer, codes) {
  return new Promise((resolve) => {
    const answers = new Map(), conns = [];
    let grace;
    const done = () => {
      clearTimeout(timer);
      clearTimeout(grace);
      peer.off('error', missing);
      conns.forEach((c) => c.close());
      const seen = codes.filter((c) => answers.get(c) !== 'none');
      resolve({ seen: seen.length, free: seen.filter((c) => answers.get(c) === 'free') });
    };
    const answer = (code, a) => {
      if (answers.has(code)) return;
      answers.set(code, a);
      if (answers.size === codes.length) done();
      else if (a === 'free') grace ??= setTimeout(done, 1200); // lower numbers get a moment to answer too
    };
    // PeerJS names the missing peer only in the text of the error.
    const missing = (e) => {
      const code = codes.find((c) => String(e.message).endsWith(PREFIX + c));
      if (e.type === 'peer-unavailable' && code) answer(code, 'none');
      else if (peer.destroyed || peer.disconnected) done();
    };
    const timer = setTimeout(done, LOOK_MS);
    peer.on('error', missing);
    for (const code of codes) {
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      if (!conn) continue;
      conns.push(conn);
      conn.on('error', () => {});
      conn.on('open', () => conn.send({ t: 'look' }));
      conn.on('data', (m) => { if (m?.t === 'seat') answer(code, m.free ? 'free' : 'full'); });
    }
  });
}

/** Goes through the open rooms from 00001 upwards and joins the first one with a free seat. */
export async function joinOpenRoom({ onLook = () => {}, ...player }) {
  const peer = await openPeer().catch((e) => { throw new Error(reason(e)); });
  try {
    // Closed rooms leave gaps, so one empty batch is not the end yet.
    for (let from = 1, empty = 0; empty < 2 && from < OPEN_TRIES; from += LOOK_AT_ONCE) {
      const codes = Array.from({ length: LOOK_AT_ONCE }, (_, i) => openCode(from + i));
      onLook(codes[0], codes.at(-1));
      const { seen, free } = await askForSeats(peer, codes);
      if (peer.destroyed || peer.disconnected) throw new Error(reason());
      for (const code of free) {
        try { return await joinRoom({ ...player, code }); } catch { /* filled up or closed just now */ }
      }
      empty = seen ? 0 : empty + 1;
    }
  } finally {
    peer.destroy();
  }
  throw Object.assign(new Error('いま入れるオープンな部屋がありません。つくって待ってみてください。'), { none: true });
}
