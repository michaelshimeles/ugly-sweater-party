// Rules for the two swiping games: Present Slice and Snowball Flick.
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Party } from '../game.js';
import { packRound } from '../slice.js';
import { placed } from '../util.js';
import { FIELD, addCut, middleOf, newRun, power, powerFor, presentAt, speedFor, targetX, throwFrom } from '../public/flight.js';

let party; let told; let ticks;
beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  told = []; ticks = [];
  party = new Party({ onTell: (id, msg) => told.push([id, msg]), onTick: (tick, everyone) => ticks.push([structuredClone(tick), everyone]) });
});
afterEach(() => { party.dispose(); mock.timers.reset(); });
const crowd = (n) => Array.from({ length: n }, (_, i) => { const { player } = party.join(`Guest ${i + 1}`); party.setConnected(player.id, true); return player; });
const press = (what, extra = {}) => party.control({ do: what, sceneId: party.sceneId, ...extra });
const start = (game) => { press('start', { game }); press('begin'); };
const run = (ms, each = () => {}) => { for (let t = 0; t < ms; t += 33) { each(); mock.timers.tick(33); } };
const clock = () => Date.now() - party.scene.startAt;
const toPhase = (phase, guard = 4000) => { for (let i = 0; i < guard && party.scene.phase !== phase; i++) mock.timers.tick(50); assert.equal(party.scene.phase, phase); };

test('a tie shares the better place, and nobody is paid for a zero', () => {
  assert.deepEqual(placed([{ score: 3 }, { score: 9 }, { score: 9 }, { score: 0 }]).map((r) => [r.score, r.place, r.points]), [[9, 1, 500], [9, 1, 500], [3, 3, 300], [0, 4, 0]]);
});

// ---- Present Slice ----
test('slice: every round is playable, starts with a present, and ends with a coal-free rush', () => {
  for (let i = 0; i < 300; i++) for (const round of [1, 2, 3]) {
    const items = packRound(round);
    const length = [20_000, 23_000, 26_000][round - 1];
    assert.notEqual([...items].sort((a, b) => a[0] - b[0])[0][5], 'coal');
    assert.ok(items.some((x) => x[5] === 'star'));
    assert.ok(items.filter((x) => x[5] === 'coal').every((x) => x[0] < length - 2600));
    for (const item of items) {
      const top = presentAt(item, item[0] + item[1] / 2);
      assert.ok(top.y > 0.15 && top.y < 0.5, `peaks on the screen: ${top.y}`);
      assert.ok(item[2] >= 0.12 && item[2] <= 0.88 && item[3] >= 0.12 && item[3] <= 0.88);
      assert.ok(presentAt(item, item[0]).y > 1.1 && presentAt(item, item[0] + item[1]).y > 1.1, 'starts and ends off the screen');
    }
  }
});

test('slice: three in one swipe pays extra, separate swipes do not', () => {
  const one = newRun();
  assert.deepEqual([0, 100, 200, 300].map((at) => addCut(one, 'gift', 1, at).gain), [1, 1, 4, 2]);
  assert.deepEqual([one.points, one.best], [8, 4]);
  const two = newRun();
  assert.deepEqual([1, 2, 3].map((stroke) => addCut(two, 'gift', stroke, 100).gain), [1, 1, 1]);
  const slow = newRun();
  assert.deepEqual([0, 500, 1000].map((at) => addCut(slow, 'gift', 1, at).gain), [1, 1, 1], 'a finger that never lifts is not a combo');
  assert.equal(addCut(two, 'star', 4, 0).gain, 3);
  assert.equal(addCut(two, 'coal', 5, 0).gain, -5);
  assert.deepEqual([addCut(two, 'coal', 6, 0).gain, two.points], [-1, 0], 'never below zero');
});

function kitchen(n) { const guests = crowd(n); start('slice'); toPhase('play'); return guests; }
const wait = (i) => { while (clock() < party.scene.items[i][0] + 400) mock.timers.tick(20); };
const cut = (g, i, s = i) => party.act(g.id, { t: 'cut', i, s, at: clock() });

test('slice: everyone gets the same presents, and one person cutting one takes nothing from the others', () => {
  const [a, b] = kitchen(2);
  assert.deepEqual(party.view(a.id).scene.items, party.view(b.id).scene.items);
  wait(0);
  assert.equal(cut(a, 0).points, 1);
  assert.equal(cut(b, 0).points, 1);
  assert.equal(cut(a, 0), undefined, 'the same present only counts once');
  assert.deepEqual(party.view(a.id).scene.cut, [0], 'a phone that reloads knows what it already cut');
  mock.timers.tick(200);
  const [tick, everyone] = ticks.at(-1);
  assert.deepEqual([tick.p, everyone], [{ [a.id]: 1, [b.id]: 1 }, true]);
});

test('slice: you cannot cut a present before it is thrown or long after it lands, and junk is ignored', () => {
  const [a] = kitchen(2);
  assert.equal(cut(a, 0), undefined);
  assert.equal(cut(a, party.scene.items.length - 1), undefined);
  for (const bad of [{ i: 'x' }, { i: -1 }, { i: 1.5 }, { i: 9999 }, { i: 0, s: 'a', at: 1 }, { i: 0, s: 1, at: NaN }, {}]) assert.equal(party.act(a.id, { t: 'cut', ...bad }), undefined);
  while (clock() < party.scene.items[0][0] + party.scene.items[0][1] + 1600) mock.timers.tick(20);
  assert.equal(cut(a, 0), undefined);
  assert.equal(party.scene.runs.get(a.id).points, 0);
});

test('slice: coal costs five and stops the blade', () => {
  const [a] = kitchen(2);
  mock.timers.tick(700);
  party.scene.items[1] = [clock() - 300, 2000, 0.5, 0.5, 0.8, 'coal'];
  party.scene.items[2] = [clock() - 300, 2000, 0.5, 0.5, 0.8, 'star'];
  party.scene.runs.get(a.id).points = 12;
  assert.equal(cut(a, 1).points, 7);
  assert.equal(cut(a, 2), undefined);
  mock.timers.tick(1000);
  assert.equal(cut(a, 2).points, 10);
});

test('slice: three rounds add up, the best blade gets 500, and the presents count toward an award', () => {
  const [a, b, c] = crowd(3); start('slice');
  let cuts = 0;
  for (let i = 0; i < 4000 && party.scene.phase !== 'results'; i++) {
    if (party.scene.phase === 'play') party.scene.items.forEach((item, k) => { if (item[5] !== 'coal' && clock() > item[0] + 500 && clock() < item[0] + 600 && cut(a, k, k)) cuts++; });
    if (party.scene.phase === 'play' && party.scene.round === 1) cut(b, 0);
    mock.timers.tick(50);
  }
  const { ranking } = party.scene;
  assert.deepEqual(ranking.map((r) => [r.id, r.points]), [[a.id, 500], [b.id, 400], [c.id, 0]]);
  assert.ok(cuts > 100);
  assert.deepEqual([a.score, a.stats.presents, ranking[0].cuts], [500, cuts, cuts]);
  press('end'); press('finale');
  assert.ok(party.view('host').scene.awards.some((w) => w.title === 'Sharpest blade' && w.id === a.id));
});

test('slice: leaving, coming back, being removed and arriving late never stall it', () => {
  const [a, b, c] = kitchen(3);
  party.setConnected(a.id, false); party.kick(b.id);
  const { player: late } = party.join('Late'); party.setConnected(late.id, true);
  assert.equal(party.view(late.id).scene.playing, false);
  party.setConnected(a.id, true);
  assert.equal(party.view(a.id).scene.playing, true);
  toPhase('roundend');
  toPhase('play');
  assert.equal(party.view(late.id).scene.playing, true, 'in from the next round');
  toPhase('results');
  for (const viewer of ['host', a.id, c.id, late.id]) JSON.stringify(party.view(viewer));
  press('again'); party.setConnected(a.id, false); party.setConnected(c.id, false); party.setConnected(late.id, false);
  for (let i = 0; i < 900; i++) mock.timers.tick(50);
  assert.equal(party.scene.type, 'lobby', 'an empty room goes back to the lobby');
});

// ---- Snowball Flick ----
test('flick: a harder flick always goes farther, and every row can be reached with a normal thumb', () => {
  const speeds = [300, 500, 700, 1200, 1600, 2500, 3500, 6000];
  const far = speeds.map((v) => throwFrom(800, 0, v).y);
  assert.deepEqual([...far].sort((a, b) => b - a), far);
  for (const row of [0, 1, 2]) {
    const p = powerFor(middleOf(row));
    assert.ok(Math.abs(power(speedFor(p)) - p) < 1e-9);
    assert.ok(speedFor(p) > 500 && speedFor(p) < 3300, `row ${row} needs ${Math.round(speedFor(p))} px a second`);
  }
  const angled = throwFrom(800, 500, 1000);
  assert.ok(Math.abs((angled.x - 800) / (FIELD.hand - angled.y) - 0.5) < 1e-9, 'it leaves at the angle of the thumb');
});

function gallery(n) { const guests = crowd(n); start('flick'); toPhase('play'); Object.assign(party.scene, { targets: [], spawnAt: 1e9, runnerAt: 1e9 }); return guests; }
const put = (kind, row, x, ms = 20_000) => { const g = [++party.scene.made, kind, row, x, x, clock(), ms]; party.scene.targets.push(g); return g; };
/** The flick that would hit this target dead on. */
const aim = (g, target, miss = 0) => {
  const from = party.scene.spots.get(g.id);
  const y = middleOf(target[2]);
  const { ms } = throwFrom(from, 0, speedFor(powerFor(y)));
  const slope = (targetX(target, clock() + ms) + miss - from) / (FIELD.hand - y);
  const v = speedFor(powerFor(y));
  const up = v / Math.hypot(1, slope);
  return { t: 'flick', x: slope * up, y: up };
};

test('flick: hits pay by distance, and the phone hears about it when the ball lands', () => {
  const [a] = gallery(2);
  for (const [kind, row, gain] of [['snowman', 0, 1], ['gingerbread', 1, 2], ['bell', 2, 3], ['runner', 2, 5]]) {
    const target = put(kind, row, 800);
    party.act(a.id, aim(a, target));
    assert.equal(party.scene.targets.length, 1, 'still there while the ball is in the air');
    run(1000);
    assert.equal(party.scene.targets.length, 0);
    assert.deepEqual([told.at(-1)[0], told.at(-1)[1].kind, told.at(-1)[1].gain], [a.id, kind, gain]);
  }
  assert.equal(party.scene.runs.get(a.id).points, 11);
  assert.deepEqual(ticks.flatMap(([t]) => t.e).map((e) => e[5]), [1, 2, 3, 5]);
  assert.ok(ticks.every(([, everyone]) => everyone === false), 'fast updates only go to the TV');
});

test('flick: moving targets need a lead, and a hopeless throw misses', () => {
  const [a] = gallery(2);
  const mover = [99, 'gingerbread', 1, 300, 1300, clock(), 5000]; party.scene.targets.push(mover);
  run(500); party.act(a.id, aim(a, mover)); run(1000);
  assert.equal(party.scene.runs.get(a.id).points, 2);
  const still = put('bell', 2, 800);
  party.act(a.id, aim(a, still, 400)); run(1000);
  assert.deepEqual([told.at(-1)[1].kind, told.at(-1)[1].gain, party.scene.targets.includes(still)], [null, 0, true]);
});

test('flick: a near miss gets a nudge, but never toward Santa', () => {
  const [a] = gallery(2);
  party.act(a.id, aim(a, put('snowman', 0, 800), 120)); run(1000);
  assert.equal(told.at(-1)[1].kind, 'snowman');
  const santa = put('santa', 0, 800);
  party.act(a.id, aim(a, santa, 120)); run(1000);
  assert.equal(told.at(-1)[1].kind, null);
  party.scene.runs.get(a.id).points = 10;
  party.act(a.id, aim(a, santa)); run(1000);
  assert.deepEqual([told.at(-1)[1].kind, party.scene.runs.get(a.id).points], ['santa', 7]);
});

test('flick: the first ball down gets the target', () => {
  const [a, b] = gallery(2);
  const target = put('bell', 2, 800);
  party.act(a.id, aim(a, target)); mock.timers.tick(60); party.act(b.id, aim(b, target)); run(1100);
  assert.deepEqual([party.scene.runs.get(a.id).points, party.scene.runs.get(b.id).points], [3, 0]);
});

test('flick: no machine gun, no backward throws, and junk is ignored', () => {
  const [a] = gallery(2);
  for (const bad of [{ x: 0, y: -900 }, { x: 900, y: 10 }, { x: 'a', y: 900 }, { x: 0, y: Infinity }, { x: NaN, y: 1 }, {}]) party.act(a.id, { t: 'flick', ...bad });
  assert.equal(party.scene.balls.length, 0);
  for (let i = 0; i < 20; i++) party.act(a.id, { t: 'flick', x: 0, y: 900 });
  assert.equal(party.scene.balls.length, 1);
  run(400); party.act(a.id, { t: 'flick', x: 0, y: 1e12 });
  assert.equal(party.scene.runs.get(a.id).throws, 2);
  assert.ok(Number.isFinite(party.scene.balls.at(-1).y));
});

test('flick: there is always something to hit, in every round', () => {
  crowd(6); start('flick');
  for (const round of [1, 2, 3]) {
    toPhase('play'); assert.equal(party.scene.round, round);
    const kinds = new Set(); let least = 99;
    while (party.scene.phase === 'play') {
      if (clock() > 2500 && clock() < 29_000) least = Math.min(least, party.scene.targets.length);
      for (const g of party.scene.targets) kinds.add(g[1]);
      assert.ok(party.scene.targets.filter((g) => g[1] === 'santa').length <= 1);
      mock.timers.tick(33);
    }
    assert.ok(least >= 5, `round ${round} went down to ${least}`);
    assert.ok(kinds.size >= 4, [...kinds].join());
  }
});

test('flick: three rounds, a ranking, party points and an award', () => {
  const [a, b] = crowd(2); start('flick');
  for (let i = 0; i < 9000 && party.scene.phase !== 'results'; i++) {
    const target = party.scene.phase === 'play' && party.scene.targets.find((g) => g[1] !== 'santa' && clock() < g[5] + g[6] - 1200 && Math.abs(targetX(g, clock() + 700) - 800) < 500);
    if (target) party.act(a.id, aim(a, target));
    mock.timers.tick(33);
  }
  const { ranking } = party.scene;
  assert.deepEqual(ranking.map((r) => [r.id, r.points]), [[a.id, 500], [b.id, 0]]);
  assert.ok(ranking[0].hits > 40 && ranking[0].hits <= ranking[0].throws, `${ranking[0].hits} of ${ranking[0].throws}`);
  press('end'); press('finale');
  assert.ok(party.view('host').scene.awards.some((w) => w.title === 'Flick master' && w.id === a.id));
});

test('flick: people leaving, being removed or arriving late never break it', () => {
  const [a, b, c] = gallery(3);
  party.act(a.id, { t: 'flick', x: 0, y: 900 }); party.kick(a.id); run(1200);
  party.setConnected(b.id, false);
  const { player: late } = party.join('Late'); party.setConnected(late.id, true);
  for (const viewer of ['host', c.id, late.id]) JSON.stringify(party.view(viewer));
  assert.equal(party.view(late.id).scene.playing, false);
  assert.equal(party.view(c.id).scene.state, undefined, 'phones are not told where the targets are');
  toPhase('roundend'); toPhase('play');
  assert.equal(party.view(late.id).scene.playing, true);
  toPhase('results');
});
