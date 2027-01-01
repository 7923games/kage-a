import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../docs/js/room.js';
import { MASK_SIZE } from '../docs/shared/themes.js';
import { unpackTheme, puzzleIds } from '../docs/shared/puzzle.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function player(room, name) {
  const log = [];
  const p = room.join({ send: (m) => log.push(JSON.parse(JSON.stringify(m))), close: () => log.push({ t: 'closed' }) }, name);
  return { p, log, last: (t) => log.findLast((m) => m.t === t), send: (m) => room.receive(p, m) };
}

test('a full room starts, everyone OK reveals, and the next round follows', async (t) => {
  const room = new Room({ max: 2, introMs: 0 });
  t.after(() => room.close());
  const a = player(room, 'A');
  assert.equal(a.last('round'), undefined);
  const b = player(room, '  B\n<b>x</b> long long');
  assert.equal(room.join({ send() {}, close() {} }, 'C'), null);
  assert.deepEqual(a.last('round'), b.last('round'));
  assert.ok(a.last('room').room.players[1].name.length <= 12);

  const s = a.last('round').states[0];
  a.send({ t: 's', p: [s.p[0], 2, s.p[2]], q: [0, 0, 0, 2], i: 2, b: 3 });
  await sleep(150);
  assert.deepEqual(b.last('st').s[0].q, [0, 0, 0, 1]);

  a.send({ t: 'ok', v: true, s: { p: s.p, q: s.q, i: 5, b: 1 } });
  a.send({ t: 's', p: s.p, q: s.q, i: 7, b: 1 }); // locked while OK
  b.send({ t: 'ok', v: true });
  const r = b.last('reveal');
  assert.deepEqual(r, a.last('reveal'));
  assert.equal(r.states[0].i, 5);
  assert.ok(r.score >= 0 && r.score <= 100 && r.comment && !r.comment.includes('{t}'));

  room.startRound();
  assert.equal(room.round, 2);
  room.startRound(); // ignored while playing
  assert.equal(room.round, 2);
});

test('time up, hostile input, leaving', async (t) => {
  const room = new Room({ max: 3, introMs: 0, roundMs: 80 });
  t.after(() => room.close());
  const a = player(room), b = player(room);
  a.send({ t: 's', p: [1, 2, 3], q: [0, 0, 0, 1], i: 0, b: 0 }); // before the round
  room.startRound();
  const before = JSON.stringify(room.states());
  for (const m of [null, 1, 'x', {}, { t: 'constructor' }, { t: 's' }, { t: 's', p: [1, null, 3], q: [0, 0, 0, 1], i: 0, b: 0 },
    { t: 's', p: [1, 2, 3], q: [0, 0, 0, 1], i: 99, b: 0 }, { t: 's', p: [1, 2, 1e9], q: [0, 0, 0, 1], i: 0, b: 0 }, { t: 's', p: [1, 2, 3], q: [0, 0, 0, 1], i: 0, b: 4 }, { t: 's', p: [1, 2, 3], q: [0, 0, 0, 1], i: 0, b: 'x' }, { t: 's', p: [1, 2, 3], q: [0, 0, 0, 1], i: 3, b: 2 }, { t: 'start' }]) a.send(m);
  assert.equal(JSON.stringify(room.states()), before);
  await sleep(200);
  assert.ok(a.last('reveal'));

  room.roundMs = 5000;
  room.startRound();
  b.send({ t: 'ok', v: true });
  room.leave(a.p); // the only one who was not ready
  assert.equal(b.last('reveal').states.length, 1);
  const c = player(room); // joins during the result, plays from the next round
  assert.equal(c.last('round'), undefined);
  room.startRound();
  assert.equal(c.last('round').states.length, 2);
});

test("the host's own themes come first, and a full room waits while one is being made", (t) => {
  const mask = new Uint8Array(MASK_SIZE ** 2);
  for (let k = 0; k < mask.length; k++) mask[k] = +(k % MASK_SIZE > 50 && k % MASK_SIZE < 150 && k > 9000 && k < 29000);
  const mine = [{ id: 'original', name: 'うちの犬', mask }];
  let busy = true;
  const room = new Room({ max: 2, takeTheme: () => mine.shift() ?? null, busy: () => busy });
  t.after(() => room.close());
  const a = player(room), b = player(room);
  assert.equal(room.phase, 'lobby');
  busy = false;
  room.startIfFull();
  const msg = a.last('round');
  assert.ok(JSON.stringify(msg).length < 16000, 'fits in one data channel message');
  const theme = unpackTheme(msg.theme);
  assert.equal(theme.name, 'うちの犬');
  assert.deepEqual(theme.mask, mask);
  a.send({ t: 'ok', v: true });
  b.send({ t: 'ok', v: true });
  room.startRound();
  assert.ok(a.last('round').theme.id);
});

test('practising alone gives the easy shapes in order', (t) => {
  const room = new Room({ max: 1, takeTheme: () => assert.fail('not in practice') });
  t.after(() => room.close());
  const a = player(room), names = [];
  for (let k = 0; k <= puzzleIds(1).length; k++) {
    names.push(unpackTheme(a.last('round').theme).id);
    a.send({ t: 'ok', v: true });
    room.startRound();
  }
  assert.deepEqual(names, [...puzzleIds(1), puzzleIds(1)[0]]);
});

test('bad themes from the network fall back to a built-in one', () => {
  for (const t of [null, {}, { id: 'constructor' }, { id: 'heart' }, { id: 'heart', n: 'constructor', k: 0 }, { id: 'heart', n: 3, k: 'length' }, { id: 'heart', n: 3, k: 99 }, { bits: btoa('short'), name: 'x' }]) assert.ok(unpackTheme(t).s);
});

test('an open room moves on by itself, but not for someone alone', async (t) => {
  const room = new Room({ max: 3, introMs: 0, autoNextMs: 80 });
  t.after(() => room.close());
  const a = player(room);
  room.startRound();
  a.send({ t: 'ok', v: true });
  assert.equal(a.last('room').room.next, null);
  await sleep(160);
  assert.equal(room.round, 1);

  const b = player(room); // company arrives during the result
  assert.ok(a.last('room').room.next > 0 && b.last('room').room.next > 0);
  await sleep(160);
  assert.equal(room.round, 2);
  assert.equal(b.last('round').states.length, 2);
  assert.equal(b.last('room').room.next, null);

  a.send({ t: 'ok', v: true });
  b.send({ t: 'ok', v: true });
  room.startRound(); // the host did not wait
  await sleep(160);
  assert.equal(room.round, 3);
  a.send({ t: 'ok', v: true });
  b.send({ t: 'ok', v: true });
  room.leave(b.p);
  await sleep(160);
  assert.equal(room.round, 3);
});

test('an open room starts by itself once two people are there', async (t) => {
  const room = new Room({ max: 3, introMs: 0, autoStartMs: 80 });
  t.after(() => room.close());
  const a = player(room);
  await sleep(120);
  const b = player(room);
  assert.ok(b.last('room').room.next > 0);
  room.leave(b.p); // changed their mind: the countdown is off
  assert.equal(a.last('room').room.next, null);
  await sleep(120);
  assert.equal(room.phase, 'lobby');
  player(room);
  await sleep(120);
  assert.equal(room.phase, 'playing');
  assert.equal(room.round, 1);

  const closed = new Room({ max: 3, introMs: 0 }); // friends start when they like
  t.after(() => closed.close());
  player(closed);
  assert.equal(player(closed).last('room').room.next, null);
});

test('the players of a round can always reach 100', (t) => {
  for (let n = 2; n <= 8; n++) {
    const room = new Room({ max: 8, introMs: 0 });
    t.after(() => room.close());
    const all = Array.from({ length: n }, () => player(room));
    room.phase === 'lobby' && room.startRound();
    const theme = unpackTheme(all[0].last('round').theme);
    assert.equal(theme.n, n);
    all.forEach((p, i) => p.send({ t: 'ok', v: true, s: theme.solution[i] }));
    assert.equal(all[0].last('reveal').score, 100);
  }
});
