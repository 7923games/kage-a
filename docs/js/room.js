// The game itself: players, rounds, scoring. It runs in the browser of whoever made the room and
// knows nothing about the network: a connection is anything with send(msg) and close().
import { makeStage, spawnState, clampPos } from '../shared/stage.js';
import { cleanName } from '../shared/themes.js';
import { puzzle, puzzleIds, variants, packTheme } from '../shared/puzzle.js';
import { evaluate } from '../shared/score.js';
import { pickComment } from '../shared/comments.js';
import { POSE_COUNT, BODY_COUNT } from '../shared/poses.js';
import { quatNorm } from '../shared/vec.js';

export const MAX_PLAYERS = 8;
export const ROUND_SEC = 60;
const STATE_MS = 60;
const pick = (n) => Math.floor(Math.random() * n);

export class Room {
  /**
   * takeTheme: returns the host's next own theme, or null for a random puzzle.
   * autoStartMs, autoNextMs: when set, the first and the following rounds begin by themselves once two
   * people are there, so nobody waits for a host who walked off.
   * busy: while true (the host is preparing a theme) a full room does not start by itself.
   */
  constructor({ code = '', max = 3, introMs = 3500, roundMs = ROUND_SEC * 1000, autoStartMs = 0, autoNextMs = 0, takeTheme = () => null, busy = () => false }) {
    Object.assign(this, { code, introMs, roundMs, autoStartMs, autoNextMs, takeTheme, busy });
    this.max = Math.min(MAX_PLAYERS, Math.max(1, max));
    this.phase = 'lobby';
    this.round = 0;
    this.players = [];
    this.used = new Set();
    this.nextId = 1;
    this.lastSync = 0;
  }

  get isFull() { return this.players.length >= this.max; }

  broadcast(msg) { for (const p of this.players) p.conn.send(msg); }

  pushRoom() {
    this.broadcast({
      t: 'room',
      room: {
        code: this.code, max: this.max, phase: this.phase,
        next: this.nextTimer ? Math.max(0, this.nextAt - Date.now()) : null,
        players: this.players.map((p) => ({ id: p.id, name: p.name, ok: p.ok })),
      },
    });
  }

  states() { return this.players.filter((p) => p.state).map((p) => ({ id: p.id, ...p.state })); }

  roundMsg(intro) {
    return { t: 'round', theme: packTheme(this.theme), seed: this.stage.seed, intro, ms: Math.max(0, this.endsAt - Date.now()), states: this.states() };
  }

  join(conn, name) {
    if (this.isFull) return null;
    const p = { id: this.nextId++, conn, name: cleanName(name, 'ななしさん'), ok: false, state: null };
    this.players.push(p);
    conn.send({ t: 'joined', id: p.id });
    if (this.phase === 'playing') {
      p.state = spawnState(this.stage, this.players.length - 1, this.players.length);
      conn.send(this.roundMsg(0));
    }
    this.planNext();
    this.pushRoom();
    this.startIfFull();
    return p;
  }

  leave(p) {
    if (!this.players.includes(p)) return;
    this.players = this.players.filter((q) => q !== p);
    this.planNext();
    this.pushRoom();
    this.checkAllOk();
  }

  startIfFull() {
    if (this.phase === 'lobby' && this.isFull && !this.busy()) this.startRound();
  }

  /** Starts or stops the countdown to the next round. Someone alone is left in peace. */
  planNext() {
    const wait = { lobby: this.autoStartMs, result: this.autoNextMs }[this.phase];
    if (wait && this.players.length > 1) {
      if (this.nextTimer) return;
      this.nextAt = Date.now() + wait;
      this.nextTimer = setTimeout(() => this.startRound(), wait);
    } else {
      clearTimeout(this.nextTimer);
      this.nextTimer = null;
    }
  }

  /** Host only: begins the first round, or the next one after a result. */
  startRound() {
    if (this.phase === 'playing' || !this.players.length) return;
    this.theme = (this.max > 1 && this.takeTheme()) || this.randomTheme();
    this.stage = makeStage(this.theme.seed ?? pick(2 ** 31));
    this.phase = 'playing';
    this.planNext();
    this.round++;
    this.players.forEach((p, i) => {
      p.ok = false;
      p.state = spawnState(this.stage, i, this.players.length);
    });
    this.endsAt = Date.now() + this.introMs + this.roundMs;
    this.timer = setTimeout(() => this.reveal(), this.introMs + this.roundMs);
    this.pushRoom();
    this.broadcast(this.roundMsg(this.introMs));
  }

  /** A puzzle made for exactly as many players as there are now. */
  randomTheme() {
    const n = this.players.length, ids = puzzleIds(n);
    let id;
    if (this.max === 1) id = ids[this.round % ids.length]; // practice goes in order
    else {
      let pool = ids.filter((x) => !this.used.has(x));
      if (!pool.length) {
        this.used.clear();
        pool = ids.filter((x) => x !== this.theme?.id);
      }
      id = pool[pick(pool.length)];
      this.used.add(id);
    }
    return puzzle(id, n, pick(variants(id, n)));
  }

  checkAllOk() {
    if (this.phase === 'playing' && this.players.length && this.players.every((p) => p.ok)) this.reveal();
  }

  reveal() {
    if (this.phase !== 'playing') return;
    clearTimeout(this.timer);
    clearTimeout(this.syncTimer);
    this.syncTimer = null;
    this.phase = 'result';
    const states = this.states();
    const result = evaluate(this.stage, this.theme, states);
    this.broadcast({ t: 'reveal', states, score: result.score, comment: pickComment(this.theme, result) });
    this.planNext();
    this.pushRoom();
  }

  /** Handles a message from a player. Guests are other people's browsers, so nothing is trusted. */
  receive(p, m) {
    if (this.phase !== 'playing' || !p.state || !this.players.includes(p)) return;
    if (m?.t === 's' && !p.ok) this.setState(p, m);
    if (m?.t === 'ok') {
      if (m.v && !p.ok) this.setState(p, m.s); // the final pose travels with the OK
      p.ok = !!m.v;
      this.pushRoom();
      this.checkAllOk();
    }
  }

  setState(p, m) {
    const nums = (a, n) => Array.isArray(a) && a.length === n && a.every((x) => Number.isFinite(x) && Math.abs(x) < 1e3);
    if (!m || !nums(m.p, 3) || !nums(m.q, 4)) return;
    const index = (x, n) => Number.isInteger(x) && x >= 0 && x < n;
    if (!index(m.i, POSE_COUNT) || !index(m.b, BODY_COUNT)) return;
    p.state = { p: clampPos(this.stage, m.p), q: quatNorm(m.q), i: m.i, b: m.b };
    this.sync();
  }

  /** Driven by incoming moves rather than an interval, so it keeps going if the host's tab is hidden. */
  sync() {
    const wait = this.lastSync + STATE_MS - Date.now();
    if (wait > 0) {
      this.syncTimer ??= setTimeout(() => { this.syncTimer = null; this.sync(); }, wait);
      return;
    }
    this.lastSync = Date.now();
    if (this.phase === 'playing') this.broadcast({ t: 'st', s: this.states() });
  }

  close() {
    clearTimeout(this.timer);
    clearTimeout(this.syncTimer);
    this.phase = 'closed';
    this.planNext();
    for (const p of this.players) p.conn.close();
    this.players = [];
  }
}
