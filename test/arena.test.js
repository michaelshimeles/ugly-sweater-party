// Rules for the three real-time games: Snowball Fight, Quick Draw and Tug of War.
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Party } from '../game.js';

let party;
beforeEach(() => { mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 }); party = new Party(); });
afterEach(() => { party.dispose(); mock.timers.reset(); });
const crowd = (n) => Array.from({ length: n }, (_, i) => { const { player } = party.join(`Guest ${i + 1}`); party.setConnected(player.id, true); return player; });
const press = (what, extra = {}) => party.control({ do: what, sceneId: party.sceneId, ...extra });
const start = (game) => { press('start', { game }); press('begin'); };
const run = (ms, each = () => {}) => { for (let t = 0; t < ms; t += 33) { each(); mock.timers.tick(33); } };

// ---- Snowball Fight ----
function arena(n) {
  const guests = crowd(n);
  start('snow');
  mock.timers.tick(4000);
  assert.equal(party.scene.phase, 'play');
  return { guests, at: (g) => party.scene.fighters.get(g.id) };
}
const face = (f, other) => { const d = Math.hypot(other.x - f.x, other.y - f.y); f.fx = (other.x - f.x) / d; f.fy = (other.y - f.y) / d; };

test('snow: a hit costs a life, then you are safe for a moment, and three put you out', () => {
  const { guests: [a, b, c], at } = arena(3);
  Object.assign(at(a), { x: 600, y: 120 }); Object.assign(at(b), { x: 900, y: 120 }); Object.assign(at(c), { x: 800, y: 780 });
  face(at(a), at(b));
  party.act(a.id, { t: 'throw' }); party.act(a.id, { t: 'throw' });
  assert.equal(party.scene.balls.length, 1, 'no machine gun');
  run(860);
  assert.equal(at(b).lives, 2, 'the second ball lands while they are safe');
  run(1000); party.act(a.id, { t: 'throw' }); run(1500); party.act(a.id, { t: 'throw' }); run(500);
  assert.equal(at(b).lives, 0);
  assert.equal(at(a).hits, 3);
  assert.equal(party.scene.phase, 'play', 'two are still standing');
});

test('snow: holding throw keeps throwing while you run, and letting go stops', () => {
  const { guests: [a, b], at } = arena(2);
  Object.assign(at(a), { x: 100, y: 100 }); Object.assign(at(b), { x: 1500, y: 800 });
  let thrown = 0; let last = 0;
  const count = () => { if (at(a).threwAt !== last) { last = at(a).threwAt; thrown++; } };
  party.act(a.id, { t: 'move', x: 1, y: 0 });
  party.act(a.id, { t: 'fire', on: true });
  run(1900, count);
  assert.ok(thrown === 4 || thrown === 5, `about one every 450 ms, got ${thrown}`);
  assert.ok(at(a).x > 600, 'and still running');
  party.act(a.id, { t: 'fire', on: false });
  run(200, count); const now = thrown; run(1200, count);
  assert.equal(thrown, now);
  party.act(a.id, { t: 'fire', on: true });
  party.setConnected(a.id, false); run(100);
  assert.equal(at(a).firing, false, 'a dropped phone does not keep throwing');
});

test('snow: a tap during the reload is saved, not lost', () => {
  const { guests: [a, b], at } = arena(2);
  Object.assign(at(a), { x: 100, y: 100 }); Object.assign(at(b), { x: 1500, y: 800 });
  const tap = () => { party.act(a.id, { t: 'fire', on: true }); party.act(a.id, { t: 'fire', on: false }); };
  tap(); const first = at(a).threwAt; run(150); tap(); tap();
  assert.equal(at(a).threwAt, first);
  run(400); assert.ok(at(a).threwAt > first, 'it goes as soon as it can');
  const second = at(a).threwAt; run(900);
  assert.equal(at(a).threwAt, second, 'but mashing does not store up a pile');
});

test('snow: trees block snowballs, and you cannot walk off the field or through a tree', () => {
  const { guests: [a, b], at } = arena(2);
  Object.assign(at(a), { x: 250, y: 270 }); Object.assign(at(b), { x: 620, y: 270 }); face(at(a), at(b));
  party.act(a.id, { t: 'throw' }); run(600);
  assert.equal(at(b).lives, 3);
  party.act(a.id, { t: 'move', x: 1, y: 0 }); run(900);
  assert.ok(Math.hypot(at(a).x - 430, at(a).y - 270) > 65);
  party.act(b.id, { t: 'move', x: 0, y: -50 }); run(2000);
  assert.equal(at(b).y, 34);
  assert.equal(Math.hypot(at(b).dx, at(b).dy), 1, 'no speeding');
});

test('snow: junk from a phone changes nothing', () => {
  const { guests: [a], at } = arena(2);
  const before = { ...at(a) };
  for (const bad of [{ x: 'a', y: 1 }, { x: NaN, y: 0 }, { x: Infinity, y: 0 }, {}, { x: null, y: null }]) party.act(a.id, { t: 'move', ...bad });
  assert.deepEqual(at(a), before);
});

test('snow: the storm ends every round, even if nobody moves', () => {
  crowd(5);
  start('snow');
  for (let i = 0; i < 30 && party.scene.phase !== 'results'; i++) mock.timers.tick(10_000);
  assert.equal(party.scene.phase, 'results');
  assert.equal(party.scene.ranking.length, 5);
  assert.equal(party.scene.ranking.reduce((n, r) => n + r.wins, 0), 3, 'three rounds, one winner each');
});

test('snow: knocked-out players can still drop snowballs, with time to dodge', () => {
  const { guests: [a, b, c], at } = arena(3);
  party.scene.fighters.get(a.id).lives = 1; party.snowHurt(a.id, null);
  Object.assign(at(b), { x: 300, y: 450 }); Object.assign(at(c), { x: 300, y: 460 });
  party.act(a.id, { t: 'throw' });
  assert.equal(party.scene.drops.length, 0, 'not straight away');
  run(3600); party.act(a.id, { t: 'throw' });
  assert.equal(party.scene.drops.length, 1);
  party.act(b.id, { t: 'move', x: 1, y: 0 }); run(1300);
  assert.deepEqual([at(b).lives, at(c).lives], [3, 2]);
});

test('snow: leaving or being removed never freezes the round', () => {
  const { guests: [a, b, c] } = arena(3);
  party.setConnected(a.id, false); run(4500);
  assert.equal(party.scene.fighters.get(a.id).lives, 0);
  party.kick(b.id); run(100);
  assert.equal(party.scene.phase, 'roundend');
  assert.equal(party.scene.order[0], c.id);
  for (const viewer of ['host', c.id]) JSON.stringify(party.view(viewer));
});

// ---- Quick Draw ----
const duelists = () => { const { a, b } = party.scene.bracket[party.scene.r][party.scene.m]; return [a, b]; };
const toPhase = (phase) => { for (let i = 0; i < 400 && party.scene.phase !== phase; i++) mock.timers.tick(100); assert.equal(party.scene.phase, phase); };

test('duel: every size of tournament ends with one champion who won the final', () => {
  for (let n = 2; n <= 24; n++) {
    party.dispose(); party = new Party(); crowd(n); start('duel');
    let matches = 0;
    for (let guard = 0; guard < 200 && party.scene.phase !== 'results'; guard++) {
      if (party.scene.phase === 'ready' && party.scene.first) matches++;
      toPhase('go');
      const [a, b] = duelists();
      party.act(a, { t: 'draw', ms: 250 }); party.act(b, { t: 'draw', ms: 300 });
      while (party.scene.phase === 'point') mock.timers.tick(100);
    }
    assert.equal(party.scene.phase, 'results', `${n} players`);
    assert.equal(matches, n - 1, `${n} players need ${n - 1} matches`);
    assert.equal(party.scene.ranking[0].id, party.scene.champion);
  }
});

test('duel: the faster reaction wins even if it arrives second', () => {
  crowd(2); start('duel'); toPhase('go');
  const [a, b] = duelists();
  party.act(a, { t: 'draw', ms: 320 });
  mock.timers.tick(700);
  party.act(b, { t: 'draw', ms: 240 });
  assert.equal(party.scene.point.winner, b);
});

test('duel: tapping early loses the point, and so does an impossible time', () => {
  crowd(2); start('duel'); toPhase('wait');
  let [a, b] = duelists();
  party.act(a, { t: 'draw', early: true });
  assert.deepEqual([party.scene.point.winner, party.scene.point.early], [b, a]);
  toPhase('go');
  party.act(b, { t: 'draw', ms: 20 });
  assert.equal(party.scene.point.winner, a);
  toPhase('go');
  party.act(a, { t: 'draw', ms: 'fast' });
  assert.equal(party.scene.point.winner, b);
});

test('duel: nothing sent to a phone says when Santa is coming', () => {
  const [a] = crowd(2); start('duel'); toPhase('wait');
  for (const viewer of ['host', a.id]) { const { scene } = party.view(viewer); assert.equal(scene.endsAt, undefined); assert.notEqual(scene.show, 'santa'); }
});

test('duel: watchers can bet, duelists cannot, and a right guess pays', () => {
  const guests = crowd(3); start('duel');
  const [a, b] = duelists();
  const fan = guests.find((g) => g.id !== a && g.id !== b);
  party.act(fan.id, { t: 'bet', target: a }); party.act(a, { t: 'bet', target: b });
  assert.equal(party.scene.bets.size, 1);
  for (let i = 0; i < 2; i++) { toPhase('go'); party.act(a, { t: 'draw', ms: 200 }); party.act(b, { t: 'draw', ms: 300 }); if (i === 0) toPhase('ready'); }
  assert.equal(fan.score, 25);
});

test('duel: no-shows and leavers do not stall the tournament', () => {
  const guests = crowd(4); start('duel');
  party.setConnected(guests[0].id, false);
  for (let i = 0; i < 3000 && party.scene.phase !== 'results'; i++) mock.timers.tick(100);
  assert.equal(party.scene.phase, 'results');
});

// ---- Tug of War ----
function pull(play) {
  while (party.scene.phase === 'pull') {
    const s = party.scene;
    const k = s.next;
    for (const side of [0, 1]) for (const id of s.teams[side].ids) play(side, id, k);
    while (party.scene === s && s.phase === 'pull' && s.next === k) mock.timers.tick(60);
  }
}

test('tug: steady beats sloppy, and two pulls win it', () => {
  crowd(4); start('tug');
  for (let i = 0; i < 2; i++) { mock.timers.tick(5000); pull((side, id, k) => party.act(id, { t: 'pull', k, off: side ? (k % 2 ? 120 : -120) : 10 })); assert.equal(party.scene.side, 0); mock.timers.tick(5000); }
  assert.equal(party.scene.phase, 'results');
  assert.equal(party.scene.side, 0);
});

test('tug: mashing loses to one clean tap', () => {
  crowd(4); start('tug'); mock.timers.tick(5000);
  pull((side, id, k) => { party.act(id, { t: 'pull', k, off: 5 }); if (side) for (let i = 0; i < 5; i++) party.act(id, { t: 'pull', k, off: 5 }); });
  assert.equal(party.scene.side, 0);
});

test('tug: a TV with late sound does not hurt a steady team', () => {
  crowd(4); start('tug'); mock.timers.tick(5000);
  let last;
  for (let k = 0; k < 6; k++) { last = party.act(party.scene.teams[0].ids[0], { t: 'pull', k: party.scene.next, off: 110 }); mock.timers.tick(720); }
  assert.equal(last.word, 'Perfect');
});

test('tug: a bigger team has no edge, and junk taps are ignored', () => {
  crowd(5); start('tug'); mock.timers.tick(5000);
  const [big] = party.scene.teams; assert.equal(big.ids.length, 3);
  for (const bad of [{ k: 'x', off: 0 }, { k: 99, off: 0 }, { k: 0, off: NaN }, { k: 0, off: 5000 }, { k: -1, off: 0 }]) party.act(big.ids[0], { t: 'pull', ...bad });
  assert.equal(party.scene.taps.size, 0);
  for (let i = 0; i < 12; i++) { const k = party.scene.next; for (const t of party.scene.teams) for (const id of t.ids) party.act(id, { t: 'pull', k, off: 0 }); while (party.scene.next === k) mock.timers.tick(60); }
  assert.ok(Math.abs(party.scene.rope) < 1);
});

test('tug: idle teams and people leaving still reach an ending', () => {
  const guests = crowd(4); start('tug'); mock.timers.tick(5000);
  const { teams } = party.scene;
  for (const id of teams[0].ids) party.setConnected(id, false);
  mock.timers.tick(100);
  assert.equal(party.scene.side, 1);
  for (const id of teams[0].ids) party.setConnected(id, true);
  for (let i = 0; i < 40 && party.scene.phase !== 'results'; i++) mock.timers.tick(5000);
  assert.equal(party.scene.phase, 'results');
  assert.ok(guests.length === 4);
});
