import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { Party, RACE_GOAL, mark } from '../game.js';
import { WORDLE_WORDS, CHARADES, TRIVIA } from '../content.js';
import { toSvg, addInk } from '../public/ink.js';

let party;
beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 });
  party = new Party();
});
afterEach(() => {
  party.dispose();
  mock.timers.reset();
});

function crowd(n) {
  return Array.from({ length: n }, (_, i) => {
    const { player } = party.join(`Guest ${i + 1}`);
    party.setConnected(player.id, true);
    return player;
  });
}
const press = (what, extra = {}) => party.control({ do: what, sceneId: party.sceneId, ...extra });
const start = (game) => { press('start', { game }); press('begin'); };

test('names are unique, and a returning guest keeps their score', () => {
  const [a] = crowd(1);
  a.score = 300;
  assert.match(party.join('guest 1').error, /taken/);
  party.setConnected(a.id, false);
  assert.equal(party.join('Guest 1').player.score, 300);
  assert.ok(party.join('   ').error);
});

test('the captain keeps the job through a locked phone, then hands it on', () => {
  const [a, b] = crowd(2);
  assert.equal(party.captainId, a.id);
  party.setConnected(a.id, false);
  mock.timers.tick(10_000);
  assert.equal(party.captainId, a.id);
  mock.timers.tick(25_000);
  assert.equal(party.captainId, b.id);
});

test('two people pressing Next at once only advances once', () => {
  crowd(3);
  start('sketch');
  press('next');
  assert.equal(party.scene.phase, 'result');
  const sceneId = party.sceneId;
  party.control({ do: 'next', sceneId });
  party.control({ do: 'next', sceneId });
  assert.equal(party.scene.round, 2);
  assert.equal(party.scene.phase, 'draw');
});

test('only the captain can press buttons from a phone', () => {
  const [a, b] = crowd(3);
  party.act(b.id, { t: 'control', do: 'start', game: 'wordle', sceneId: party.sceneId });
  assert.equal(party.scene.type, 'lobby');
  party.act(a.id, { t: 'control', do: 'start', game: 'wordle', sceneId: party.sceneId });
  assert.equal(party.scene.type, 'intro');
});

test('games refuse to start without enough players', () => {
  crowd(2);
  press('start', { game: 'impostor' });
  assert.equal(party.scene.type, 'lobby');
  press('start', { game: 'toString' });
  assert.equal(party.scene.type, 'lobby');
});

test('race: taps move you, speed is capped, and the race ends when everyone is home', () => {
  const [a, b] = crowd(2);
  start('race');
  mock.timers.tick(3500);
  assert.equal(party.scene.phase, 'run');
  party.act(a.id, { t: 'tap', n: 9999 });
  assert.ok(party.scene.runners.get(a.id).steps <= 12);
  for (let i = 0; i < 600 && party.scene.phase === 'run'; i++) {
    mock.timers.tick(100);
    if (party.scene.phase !== 'run' || party.scene.frozen) continue;
    party.act(a.id, { t: 'tap', n: 2 });
    if (i % 2) party.act(b.id, { t: 'tap', n: 2 });
  }
  assert.equal(party.scene.phase, 'results');
  assert.deepEqual(party.scene.ranking.map((r) => r.id), [a.id, b.id]);
  assert.equal(a.score, 500);
  assert.equal(b.score, 400);
});

test('race: moving during a freeze costs steps and never goes below zero', () => {
  const [a] = crowd(2);
  start('race');
  mock.timers.tick(3500);
  party.act(a.id, { t: 'tap', n: 10 });
  party.act(a.id, { t: 'flinch' });
  assert.equal(party.scene.runners.get(a.id).flinches, 0, 'no penalty before the first freeze');
  while (!party.scene.frozen) mock.timers.tick(100);
  mock.timers.tick(1000);
  party.act(a.id, { t: 'tap', n: 10 });
  assert.equal(party.scene.runners.get(a.id).steps, 10, 'late taps are ignored');
  party.act(a.id, { t: 'flinch' });
  assert.equal(party.scene.runners.get(a.id).steps, 2);
  mock.timers.tick(400);
  party.act(a.id, { t: 'flinch' });
  assert.equal(party.scene.runners.get(a.id).steps, 0);
  assert.ok(RACE_GOAL > 0);
});

test('race: ends even if nobody taps', () => {
  crowd(2);
  start('race');
  mock.timers.tick(3500);
  mock.timers.tick(95_000);
  assert.equal(party.scene.phase, 'results');
});

test('impostor: the secret never reaches the wrong screen', () => {
  const guests = crowd(5);
  start('impostor');
  const { impostorId, word } = party.scene;
  const check = () => {
    // Only the scene: the word "Elf" also appears in the game title "Elf Impostor".
    const host = JSON.stringify(party.view('host').scene);
    assert.ok(!host.includes(word) && !host.includes('impostorId') && !host.includes('"secret"'));
    for (const g of guests) {
      const { secret } = party.view(g.id).scene;
      assert.deepEqual(secret, g.id === impostorId ? { impostor: true } : { word });
    }
    assert.ok(!JSON.stringify(party.view(impostorId).scene).includes(word));
  };
  check();
  for (const g of guests) party.act(g.id, { t: 'ready' });
  assert.equal(party.scene.phase, 'clues');
  check();
  for (const id of [...party.scene.turns]) party.act(id, { t: 'said' });
  assert.equal(party.scene.phase, 'discuss');
  check();
  press('next');
  assert.equal(party.scene.phase, 'vote');
  check();
});

function toVote(guests) {
  start('impostor');
  press('next');
  while (party.scene.phase === 'clues') press('next');
  press('next');
  const { impostorId } = party.scene;
  return { impostor: guests.find((g) => g.id === impostorId), crew: guests.filter((g) => g.id !== impostorId) };
}

test('impostor: caught, then steals points with a correct guess', () => {
  const { impostor, crew } = toVote(crowd(4));
  for (const g of crew) party.act(g.id, { t: 'vote', target: impostor.id });
  party.act(impostor.id, { t: 'vote', target: crew[0].id });
  assert.equal(party.scene.phase, 'guess');
  party.act(crew[0].id, { t: 'guess', word: party.scene.word });
  assert.equal(party.scene.phase, 'guess', 'only the impostor can guess');
  party.act(impostor.id, { t: 'guess', word: party.scene.word });
  assert.equal(party.scene.phase, 'result');
  assert.equal(impostor.score, 200);
  assert.ok(crew.every((g) => g.score === 200));
});

test('impostor: a tied vote lets them escape', () => {
  const { impostor, crew } = toVote(crowd(4));
  party.act(crew[0].id, { t: 'vote', target: impostor.id });
  party.act(crew[1].id, { t: 'vote', target: impostor.id });
  party.act(crew[2].id, { t: 'vote', target: crew[0].id });
  party.act(impostor.id, { t: 'vote', target: crew[0].id });
  assert.equal(party.scene.phase, 'result');
  assert.equal(party.scene.caught, false);
  assert.equal(impostor.score, 400);
});

test('impostor: timers carry the round to the end if everyone wanders off', () => {
  crowd(4);
  start('impostor');
  press('next');
  while (party.scene.phase === 'clues') press('next');
  mock.timers.tick(90_000);
  assert.equal(party.scene.phase, 'vote');
  mock.timers.tick(45_000);
  assert.equal(party.scene.phase, 'result');
});

test('removing a guest mid-game does not break any screen', () => {
  const guests = crowd(14);
  for (const game of ['race', 'snow', 'slice', 'flick', 'duel', 'tug', 'impostor', 'wordle', 'charades', 'sketch', 'trivia']) {
    start(game);
    const { player } = party.join(`Extra ${game}`);
    party.setConnected(player.id, true);
    party.kick(guests.pop().id);
    for (const viewer of ['host', ...party.players.keys()]) JSON.stringify(party.view(viewer));
    party.lobby();
  }
  press('finale');
  assert.equal(party.view('host').scene.type, 'finale');
});

test('wordle: repeated letters are marked like the real thing', () => {
  assert.equal(mark('santa', 'santa'), 'ggggg');
  assert.equal(mark('eerie', 'elves'), 'gyxxx');
  assert.equal(mark('allay', 'jolly'), 'xyg' + 'xg');
  assert.equal(mark('sassy', 'snack'), 'gyxxx');
  assert.equal(mark('cocoa', 'comet'), 'ggxxx');
});

test('wordle: every answer is five letters and listed once', () => {
  assert.ok(WORDLE_WORDS.every((w) => /^[a-z]{5}$/.test(w)));
  assert.equal(new Set(WORDLE_WORDS).size, WORDLE_WORDS.length);
  assert.equal(new Set(CHARADES).size, CHARADES.length);
});

test('wordle: there are too many answers to learn by heart', () => {
  assert.ok(WORDLE_WORDS.length >= 1000, `only ${WORDLE_WORDS.length} answers`);
});

test('wordle: a new room does not bring back words another room just had', () => {
  const other = new Party();
  const seen = [];
  for (let i = 0; i < 150; i++) for (const room of [party, other]) { room.wordleRound(1); seen.push(room.scene.answer); }
  other.dispose();
  assert.equal(new Set(seen).size, seen.length, `${seen.length - new Set(seen).size} of ${seen.length} words came up twice`);
});

test('wordle: first to solve wins, and there is no clock for anyone else', () => {
  const [a, b, c] = crowd(3);
  start('wordle');
  const { answer } = party.scene;
  const wrong = answer === 'crane' ? 'moist' : 'crane';
  assert.equal(party.act(a.id, { t: 'word', word: 'qqqqq' }).message, 'Not in the word list');
  assert.equal(party.act(a.id, { t: 'word', word: 'abc' }).message, 'Needs five letters');
  assert.equal(party.act(a.id, { t: 'word', word: wrong.toUpperCase() }), undefined);
  assert.equal(party.act(a.id, { t: 'word', word: wrong }).message, 'You tried that one');
  assert.equal(party.scene.boards.get(a.id).rows.length, 1, 'refused words do not use up a guess');
  mock.timers.tick(60 * 60_000);
  assert.equal(party.scene.phase, 'play', 'an hour later it is still going');
  party.act(b.id, { t: 'word', word: answer });
  mock.timers.tick(60 * 60_000);
  assert.equal(party.scene.phase, 'play', 'solving it does not start a countdown');
  assert.equal(party.view(a.id).scene.endsAt, undefined);
  assert.deepEqual([party.view('host').scene.finished, party.view('host').scene.racing], [1, 3]);
  party.act(a.id, { t: 'word', word: answer });
  press('next');
  assert.equal(party.scene.phase, 'result', 'the captain or the TV can end the round');
  assert.deepEqual([a.score, b.score, c.score], [300, 500, 0]);
});

test('wordle: the round ends once everyone has solved it or run out', () => {
  const [a, b] = crowd(2);
  start('wordle');
  const { answer } = party.scene;
  const misses = ['crane', 'moist', 'bulky', 'fjord', 'vibes', 'whelp', 'dumpy'].filter((w) => w !== answer).slice(0, 6);
  for (const word of misses) party.act(a.id, { t: 'word', word });
  assert.equal(party.scene.boards.get(a.id).done, true);
  assert.equal(party.scene.phase, 'play');
  party.act(b.id, { t: 'word', word: answer });
  assert.equal(party.scene.phase, 'result');
  press('next');
  assert.equal(party.scene.round, 2);
  assert.notEqual(party.scene.answer, answer);
});

test('wordle: no screen learns the answer or anyone else\'s guesses early', () => {
  const [a, b] = crowd(3);
  start('wordle');
  party.scene.answer = 'fudge';
  party.act(a.id, { t: 'word', word: 'crane' });
  for (const viewer of ['host', a.id, b.id]) {
    const seen = JSON.stringify(party.view(viewer).scene);
    assert.ok(!seen.includes('fudge') && !seen.includes('answer'));
    if (viewer !== a.id) assert.ok(!seen.includes('crane'));
  }
});

test('charades: the word reaches the actors, never the guesser or the big screen', () => {
  const guests = crowd(7);
  start('charades');
  assert.deepEqual(party.scene.teams.map((t) => t.ids.length), [4, 3]);
  const guesser = party.scene.guesserId;
  party.act(guests.find((g) => g.id !== guesser).id, { t: 'ready' });
  assert.equal(party.scene.phase, 'ready', 'only the guesser says when they are ready');
  party.act(guesser, { t: 'ready' });
  assert.equal(party.scene.phase, 'act');
  const { word } = party.scene;
  assert.ok(!JSON.stringify(party.view('host')).includes(word));
  assert.ok(!JSON.stringify(party.view(guesser)).includes(word));
  for (const g of guests) if (g.id !== guesser) assert.equal(party.view(g.id).scene.word, word);
});

test('charades: two thumbs on the same word score once, and only the acting team can call it', () => {
  crowd(6);
  start('charades');
  const { guesserId, teams } = party.scene;
  const [one, two] = teams[0].ids.filter((id) => id !== guesserId);
  press('next');
  party.act(one, { t: 'call', got: true, n: 0 });
  assert.equal(party.scene.calls.length, 0, 'too soon after the word appeared');
  mock.timers.tick(1000);
  party.act(guesserId, { t: 'call', got: true, n: 0 });
  party.act(teams[1].ids[0], { t: 'call', got: true, n: 0 });
  assert.equal(party.scene.calls.length, 0);
  party.act(one, { t: 'call', got: true, n: 0 });
  party.act(two, { t: 'call', got: true, n: 0 });
  party.act(two, { t: 'call', got: true, n: 1 });
  assert.equal(party.scene.calls.length, 1);
  mock.timers.tick(1000);
  party.act(two, { t: 'call', got: false, n: 1 });
  mock.timers.tick(59_000);
  assert.equal(party.scene.phase, 'tally');
  assert.ok(teams[0].ids.every((id) => party.players.get(id).score === 50));
  assert.ok(teams[1].ids.every((id) => party.players.get(id).score === 0));
});

test('charades: a small group takes turns guessing, and everyone gets one', () => {
  const guests = crowd(4);
  start('charades');
  const guessers = [];
  while (party.scene.type === 'charades') {
    guessers.push(party.scene.guesserId);
    press('next');
    press('next');
    if (party.scene.round === party.scene.rounds) press('end'); else press('next');
  }
  assert.deepEqual([...guessers].sort(), guests.map((g) => g.id).sort());
});

test('charades: the winning team gets a bonus, and late guests join a team', () => {
  crowd(6);
  start('charades');
  const { player: late } = party.join('Late');
  party.setConnected(late.id, true);
  for (let turn = 1; turn <= 6; turn++) {
    assert.equal(party.scene.round, turn);
    press('next');
    mock.timers.tick(1000);
    const { teams, team, guesserId } = party.scene;
    if (team === 0) party.act(teams[0].ids.find((id) => id !== guesserId), { t: 'call', got: true, n: 0 });
    press('next');
    if (turn < 6) press('next');
  }
  assert.equal(party.scene.winner, 0);
  assert.ok(party.scene.teams.some((t) => t.ids.includes(late.id)));
  const winners = party.scene.teams[0].ids.filter((id) => id !== late.id);
  assert.ok(winners.every((id) => party.players.get(id).score === 350));
});

const line = (k = 1) => ({ t: 'ink', k, c: 1, w: 1, p: [100, 100, 200, 200] });

test('sketch: ink builds up, undo removes a whole stroke, and a reload gets it back', () => {
  const [a] = crowd(3);
  start('sketch');
  party.act(a.id, line(1));
  party.act(a.id, { ...line(1), p: [300, 300] });
  party.act(a.id, line(2));
  assert.deepEqual(party.act(a.id, { t: 'mydrawing' }).strokes.map((s) => s.p.length), [6, 4]);
  party.act(a.id, { t: 'undo' });
  assert.deepEqual(party.act(a.id, { t: 'mydrawing' }).strokes.map((s) => s.p.length), [6]);
  party.act(a.id, { t: 'redraw', strokes: [line(7), line(8), line(9)] });
  assert.equal(party.act(a.id, { t: 'mydrawing' }).strokes.length, 3);
});

test('sketch: nothing but numbers and known colors can get into a drawing', () => {
  const strokes = [];
  addInk(strokes, { k: 1, c: 0, w: 0, p: ['"/><script>', -50, 5000, 12.4] });
  assert.deepEqual(strokes[0].p, [0, 0, 1000, 12]);
  for (const bad of [null, { k: 1 }, { k: 2, c: 99, w: 0, p: [1, 2] }, { k: 3, c: 'x', w: 0, p: [1, 2] }, { k: 4, c: 0, w: 0, p: 'no' }, { k: 'a', c: 0, w: 0, p: [1, 2] }]) addInk(strokes, bad);
  assert.equal(strokes.length, 1);
  assert.ok(!toSvg(strokes).includes('script'));
  addInk(strokes, { k: 5, c: 0, w: 0, p: Array(50_000).fill(1) });
  assert.equal(strokes.length, 1, 'a giant stroke is refused');
});

test('sketch: artists stay secret until the vote closes', () => {
  const guests = crowd(4);
  start('sketch');
  for (const g of guests) party.act(g.id, line());
  assert.equal(party.gallery.size, 0, 'drawings cannot be fetched while people are drawing');
  for (const g of guests) party.act(g.id, { t: 'done', done: true });
  assert.equal(party.scene.phase, 'vote');
  assert.equal(party.gallery.size, 4);
  for (const viewer of ['host', guests[0].id]) assert.ok(!JSON.stringify(party.view(viewer).scene).includes('artist'));
  const own = party.view(guests[0].id).scene.mine;
  party.act(guests[0].id, { t: 'pick', art: own });
  assert.equal(party.scene.votes.size, 0, 'no voting for yourself');
});

test('sketch: most votes wins, and backing the winner pays too', () => {
  const [a, b, c, d] = crowd(4);
  start('sketch');
  for (const g of [a, b, c, d]) party.act(g.id, line());
  press('next');
  const artOf = (g) => party.scene.show.find((x) => x.artist === g.id).art;
  const [artA, artB] = [artOf(a), artOf(b)];
  party.act(b.id, { t: 'pick', art: artA });
  party.act(c.id, { t: 'pick', art: artA });
  party.act(d.id, { t: 'pick', art: artB });
  assert.equal(party.scene.phase, 'vote');
  party.act(a.id, { t: 'pick', art: artB });
  assert.equal(party.scene.phase, 'result');
  assert.equal(party.scene.winners.length, 2, 'two votes each is a tie, and both win');
  assert.deepEqual([a.score, b.score, c.score, d.score], [450, 450, 50, 50]);
});

test('sketch: blank pages are left out, and a round with one drawing or none still ends', () => {
  const [a] = crowd(3);
  start('sketch');
  mock.timers.tick(90_000);
  assert.equal(party.scene.phase, 'result');
  assert.deepEqual(party.scene.winners, []);
  press('next');
  party.act(a.id, line());
  mock.timers.tick(90_000);
  assert.equal(party.scene.phase, 'result');
  assert.equal(a.score, 400);
  press('next');
  assert.equal(party.scene.round, 3);
});

test('sketch: someone who arrives late can still vote', () => {
  const guests = crowd(3);
  start('sketch');
  const { player: late } = party.join('Late');
  party.setConnected(late.id, true);
  assert.equal(party.view(late.id).scene.playing, false);
  for (const g of guests) { party.act(g.id, line()); party.act(g.id, { t: 'done', done: true }); }
  const { show } = party.scene;
  for (const g of [...guests, late]) party.act(g.id, { t: 'pick', art: show.find((x) => x.artist !== g.id).art });
  assert.equal(party.scene.phase, 'result');
  assert.equal(party.scene.votes.size, 4);
});

test('awards: four at most, shared around', () => {
  const guests = crowd(3);
  for (const key of Object.keys(guests[0].stats)) guests[0].stats[key] = 5;
  guests[1].stats.solves = 9;
  guests[2].stats.sketches = 9;
  const awards = party.awards();
  assert.equal(awards.length, 4);
  assert.equal(new Set(awards.map((x) => x.id)).size, 3);
});

test('trivia: every question has four different answers and a verse', () => {
  assert.equal(new Set(TRIVIA.map((t) => t.q)).size, TRIVIA.length);
  for (const t of TRIVIA) {
    assert.equal(new Set(t.a).size, 4, t.q);
    assert.match(t.ref, /^(1 )?[A-Z][a-z]+ \d+:\d+(-\d+)?$/, t.q);
  }
});

const cardOf = (g) => { const run = party.scene.runs.get(g.id); return run.cards[run.at]; };
const answerWell = (g) => party.act(g.id, { t: 'choose', option: cardOf(g).options.indexOf(cardOf(g).item.a[0]) });
const answerBadly = (g) => party.act(g.id, { t: 'choose', option: cardOf(g).options.findIndex((o) => o !== cardOf(g).item.a[0]) });
const nextFor = (g) => party.act(g.id, { t: 'onward', at: party.scene.runs.get(g.id).at });

test('trivia: one player can finish while another is still on question one', () => {
  const [a, b] = crowd(2);
  start('trivia');
  for (let i = 0; i < 10; i++) { answerWell(a); nextFor(a); }
  assert.equal(party.view(a.id).scene.mine.done, true);
  assert.equal(party.view(b.id).scene.mine.at, 0);
  mock.timers.tick(60 * 60_000);
  assert.equal(party.scene.phase, 'play', 'nobody is rushed');
  for (let i = 0; i < 10; i++) { if (i < 3) answerWell(b); else answerBadly(b); nextFor(b); }
  assert.equal(party.scene.phase, 'results');
  assert.deepEqual([a.score, b.score], [1000, 300]);
  assert.equal(party.view(b.id).scene.missed.length, 7);
});

test('trivia: same questions for everyone, in a different order', () => {
  const guests = crowd(5);
  start('trivia');
  const orders = guests.map((g) => party.scene.runs.get(g.id).cards.map((c) => c.item.q));
  assert.equal(new Set(orders.map((o) => [...o].sort().join())).size, 1);
  assert.ok(new Set(orders.map((o) => o.join())).size > 1);
});

test('trivia: one answer each, no skipping ahead, and a double tap on Next moves one', () => {
  const [a] = crowd(2);
  start('trivia');
  nextFor(a);
  assert.equal(party.view(a.id).scene.mine.at, 0, 'answer first');
  for (const bad of [-1, 4, 1.5, '0', null, 'length']) party.act(a.id, { t: 'choose', option: bad });
  assert.equal(party.view(a.id).scene.mine.pick, null);
  answerBadly(a);
  answerWell(a);
  assert.equal(party.view(a.id).scene.mine.right, 0, 'the first answer stands');
  party.act(a.id, { t: 'onward', at: 0 });
  party.act(a.id, { t: 'onward', at: 0 });
  assert.equal(party.view(a.id).scene.mine.at, 1);
});

test('trivia: nobody sees an answer before giving their own', () => {
  const [a, b] = crowd(2);
  start('trivia');
  answerWell(a);
  const host = JSON.stringify(party.view('host').scene);
  for (const { q, a: options } of party.scene.items) assert.ok(!host.includes(q) && !host.includes(options[0]), 'the big screen shows progress only');
  for (const key of ['answer', 'ref', 'note']) assert.ok(!(key in party.view(b.id).scene.mine));
  assert.ok('answer' in party.view(a.id).scene.mine);
});

test('trivia: you can join late, leave without holding anyone up, or be ended early', () => {
  const [a, b] = crowd(2);
  start('trivia');
  answerWell(a);
  const { player: late } = party.join('Late');
  party.setConnected(late.id, true);
  assert.equal(party.view(late.id).scene.mine.at, 0);
  answerWell(late);
  party.setConnected(b.id, false);
  press('next');
  assert.equal(party.scene.phase, 'results');
  assert.deepEqual([a.score, b.score, late.score], [100, 0, 100]);
  press('again');
  assert.equal(party.scene.phase, 'play');
});

test('trivia: every question comes up once before any repeat', () => {
  crowd(2);
  const asked = [];
  start('trivia');
  for (let game = 0; game < TRIVIA.length / 10; game++) {
    asked.push(...party.scene.items.map((t) => t.q));
    press('next');
    press('again');
  }
  assert.equal(new Set(asked).size, TRIVIA.length);
  assert.ok(TRIVIA.length >= 150);
});

test('someone who leaves does not hold up the others', () => {
  const [a, b] = crowd(2);
  start('trivia');
  for (let i = 0; i < 10; i++) { answerWell(a); nextFor(a); }
  assert.equal(party.scene.phase, 'play');
  party.setConnected(b.id, false);
  assert.equal(party.scene.phase, 'results');
});

test('games that were taken out cannot be started', () => {
  const [a] = crowd(3);
  for (const game of ['mlt', 'said']) press('start', { game });
  assert.equal(party.scene.type, 'lobby');
  party.act(a.id, { t: 'prompt', text: 'hello' });
  const seen = JSON.stringify([party.view('host'), party.view(a.id)]);
  assert.ok(!/most likely|prompt|who said/i.test(seen));
});

test('race: removing every racer goes back to the lobby', () => {
  const guests = crowd(2);
  start('race');
  mock.timers.tick(3500);
  for (const g of guests) party.kick(g.id);
  mock.timers.tick(200);
  assert.equal(party.scene.type, 'lobby');
});

test('admin: the big screen picks one, and it sticks through leaving, coming back and being removed', () => {
  const [a, b, c] = crowd(3);
  party.setAdmin(b.name);
  assert.equal(party.captainId, b.id);
  party.act(a.id, { t: 'control', do: 'start', game: 'trivia', sceneId: party.sceneId });
  assert.equal(party.scene.type, 'lobby', 'the first to join is no longer in charge');
  party.setConnected(b.id, false);
  mock.timers.tick(10 * 60_000);
  assert.equal(party.captainId, b.id, 'nobody else is promoted while they are away');
  party.setConnected(b.id, true);
  assert.equal(party.view(b.id).me.captain, true);
  party.kick(b.id);
  assert.equal(party.captainId, null);
  const { player } = party.join(b.name.toUpperCase());
  party.setConnected(player.id, true);
  assert.equal(party.captainId, player.id, 'the name gets it back');
  assert.ok(!('admin' in party.view(c.id)), 'phones are not told');
});

test('admin: can be set before they arrive, switched off, or left to the first to join', () => {
  party.setAdmin('Guest 2');
  const [a, b] = crowd(2);
  assert.equal(party.captainId, b.id);
  party.setAdmin(null);
  assert.equal(party.captainId, null);
  party.setConnected(a.id, false); party.setConnected(a.id, true);
  assert.equal(party.captainId, null);
  party.setAdmin(undefined);
  assert.equal(party.captainId, a.id);
  for (const junk of [{}, 7, ['x'], '   ']) party.setAdmin(junk);
  assert.ok(party.view('host'));
});

test('an update keeps players, scores, stats and the admin', () => {
  const [a, b] = crowd(2);
  a.score = 700; b.stats.snowballs = 4;
  party.setAdmin(b.name);
  const saved = JSON.parse(JSON.stringify(party.snapshot()));
  const next = new Party();
  next.restore(saved);
  assert.equal(next.findByToken(a.token).score, 700);
  assert.equal(next.players.get(b.id).stats.snowballs, 4);
  next.setConnected(a.id, true); next.setConnected(b.id, true);
  assert.equal(next.captainId, b.id);
  const old = new Party();
  old.restore({ ...saved, at: Date.now() - 13 * 60 * 60_000 });
  assert.equal(old.players.size, 0, 'yesterday is over');
  const partial = new Party(); // a save from a version that had no tokens
  partial.restore({ at: Date.now(), players: [{ id: 'x', name: 'Bee', color: '#C0392B', motif: 'deer', score: 75 }] });
  assert.equal(partial.join('bee').player.score, 75);
  next.dispose(); old.dispose(); partial.dispose();
});
