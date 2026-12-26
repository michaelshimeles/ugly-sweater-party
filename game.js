import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CATEGORIES, WORDLE_WORDS, CHARADES, SKETCHES, TRIVIA } from './content.js';
import { addInk } from './public/ink.js';
import { pick, rand, shuffle } from './util.js';
import { snow } from './snow.js';
import { duel } from './duel.js';
import { tug } from './tug.js';
import { slice } from './slice.js';
import { flick } from './flick.js';

export const MAX_PLAYERS = 24;
export const RACE_GOAL = 160;
const FLINCH_COST = 8;
const MAX_STEPS_PER_SECOND = 25;
const IMPOSTOR_ROUNDS = 3;
const WORDLE_ROUNDS = 3;
const WORDLE_GUESSES = 6;
const CHARADES_MS = 60_000;
export const VERSION = Date.now().toString(36); // open pages reload themselves when this changes
const TRIVIA_QUESTIONS = 10;
const SKETCH_ROUNDS = 3;
const SKETCH_MS = 90_000;
const TEAM_SIZE_NEEDED = 6; // with fewer players, everyone acts for one guesser
const CAPTAIN_GRACE_MS = 30_000;
const KEEP_MS = 12 * 60 * 60_000;

export const GAMES = {
  race: { title: 'Reindeer Race', min: 2 },
  snow: { title: 'Snowball Fight', min: 2 },
  slice: { title: 'Present Slice', min: 2 },
  flick: { title: 'Snowball Flick', min: 2 },
  duel: { title: 'Quick Draw', min: 2 },
  tug: { title: 'Tug of War', min: 4 },
  impostor: { title: 'Elf Impostor', min: 3 },
  wordle: { title: 'Wordle Race', min: 2 },
  charades: { title: 'Reverse Charades', min: 3 },
  sketch: { title: 'Sketch-Off', min: 3 },
  trivia: { title: 'Christmas Bible Trivia', min: 2 },
};

const DICTIONARY = new Set([...readFileSync(new URL('./words5.txt', import.meta.url), 'utf8').trim().split('\n'), ...WORDLE_WORDS]);
const usedAnswers = new Set(); // shared by every room, because the same people play in more than one

/** g = right place, y = in the word elsewhere, x = not in the word (or no copies left). */
export function mark(guess, answer) {
  const marks = Array(5).fill('x');
  const left = {};
  for (let i = 0; i < 5; i++) {
    if (guess[i] === answer[i]) marks[i] = 'g';
    else left[answer[i]] = (left[answer[i]] ?? 0) + 1;
  }
  for (let i = 0; i < 5; i++) {
    if (marks[i] === 'g' || !left[guess[i]]) continue;
    marks[i] = 'y';
    left[guess[i]]--;
  }
  return marks.join('');
}

const freshStats = () => ({ flinches: 0, fooled: 0, caught: 0, solves: 0, charades: 0, sketches: 0, trivia: 0, snowballs: 0, presents: 0, flicks: 0, fastest: 0 });

const COLORS = ['#C0392B', '#1F6F54', '#2C5AA0', '#D9822B', '#7A3E9D', '#0E8C9B', '#B83B7C', '#8A5A2B', '#4B5563', '#7C8B1E', '#C98F00', '#1F2A5A'];
const MOTIFS = ['deer', 'tree', 'snowflake', 'gift', 'star', 'bell', 'mitten', 'gingerbread', 'heart', 'snowman'];


const isRight = (card) => card.options[card.pick] === card.item.a[0];
const clean = (text, max) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max).trim();

function tally(votes, ids) {
  const counts = new Map(ids.map((id) => [id, 0]));
  for (const target of votes.values()) counts.set(target, (counts.get(target) ?? 0) + 1);
  const top = Math.max(0, ...counts.values());
  const leaders = top ? ids.filter((id) => counts.get(id) === top) : [];
  return { counts, top, leaders };
}

/** One party: the players, the scores and whichever game is on screen. */
export class Party {
  constructor({ onChange = () => {}, onRace = () => {}, onTick = () => {}, onTell = () => {} } = {}) {
    this.onChange = onChange;
    this.onRace = onRace;
    this.onTick = onTick; // fast updates while a game is moving
    this.onTell = onTell; // a word to one phone
    this.players = new Map();
    this.captainId = null; // who has the admin buttons on their phone
    this.admin = undefined; // a name picked on the big screen, null for nobody, undefined for whoever joins first
    this.sceneId = 0;
    this.scene = { type: 'lobby' };
    this.usedWords = new Set();
    this.pastImpostors = new Set();
    this.charadeDeck = [];
    this.sketchDeck = [];
    this.triviaDeck = [];
    this.gallery = new Map(); // art id to strokes, filled when a round's drawings go on show
  }

  dispose() {
    clearTimeout(this.timer);
    clearInterval(this.ticker);
    clearTimeout(this.captainTimer);
  }

  // ---- players ----

  join(rawName) {
    const name = clean(rawName, 14);
    if (!name) return { error: 'Type a name first.' };
    const same = [...this.players.values()].find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (same && !same.connected) return { player: same }; // same person on a new link or browser
    if (same) return { error: `${same.name} is taken. Add an initial?` };
    if (this.players.size >= MAX_PLAYERS) return { error: `The party is full (${MAX_PLAYERS} players).` };

    const taken = [...this.players.values()];
    const leastUsed = (list, key) => [...list].sort((a, b) => taken.filter((p) => p[key] === a).length - taken.filter((p) => p[key] === b).length)[0];
    const player = {
      id: randomUUID().slice(0, 8),
      token: randomUUID(),
      name,
      color: leastUsed(COLORS, 'color'),
      motif: leastUsed(MOTIFS, 'motif'),
      connected: false,
      score: 0,
      stats: freshStats(),
    };
    this.players.set(player.id, player);
    return { player };
  }

  findByToken(token) {
    return [...this.players.values()].find((p) => p.token === token);
  }

  setConnected(id, connected) {
    const player = this.players.get(id);
    if (!player || player.connected === connected) return;
    player.connected = connected;
    if (connected && this.admin === undefined && !this.players.has(this.captainId)) this.captainId = id;
    if (this.isAdmin(player)) this.captainId = id;
    this.watchCaptain();
    const s = this.scene;
    if (connected && s.type === 'trivia' && s.phase === 'play' && !s.runs.has(id)) s.runs.set(id, this.triviaRun(s.items)); // never too late to start
    if (!connected) this.checkWaiting();
    this.changed();
  }

  isAdmin(player) {
    return typeof this.admin === 'string' && player.name.toLowerCase() === this.admin.toLowerCase();
  }

  /** Chosen on the big screen, and kept by name so it survives leaving and coming back. */
  setAdmin(name) {
    this.admin = typeof name === 'string' ? clean(name, 14) || null : name === null ? null : undefined;
    if (this.admin !== undefined) this.captainId = [...this.players.values()].find((p) => this.isAdmin(p))?.id ?? null;
    else if (!this.players.has(this.captainId)) this.captainId = this.online()[0]?.id ?? null;
    this.watchCaptain();
    this.changed();
  }

  /** Everything worth keeping when a new version goes online. */
  snapshot() {
    const players = [...this.players.values()].map(({ id, token, name, color, motif, score, stats }) => ({ id, token, name, color, motif, score, stats }));
    return { at: Date.now(), admin: this.admin, captainId: this.captainId, players };
  }

  restore({ at, admin, captainId, players }) {
    if (!(Date.now() - at < KEEP_MS) || !Array.isArray(players)) return; // last week's party is over
    for (const p of players.slice(0, MAX_PLAYERS)) {
      this.players.set(p.id, { ...p, token: p.token ?? randomUUID(), score: Number(p.score) || 0, connected: false, stats: { ...freshStats(), ...p.stats } });
    }
    this.captainId = this.players.has(captainId) ? captainId : null;
    if (admin !== undefined) this.setAdmin(admin);
  }

  /** A locked phone should not cost the captain their job, so wait before replacing them. */
  watchCaptain() {
    clearTimeout(this.captainTimer);
    if (this.admin !== undefined || this.players.get(this.captainId)?.connected) return;
    this.captainTimer = setTimeout(() => {
      const next = this.online()[0];
      if (next) this.captainId = next.id;
      this.changed();
    }, CAPTAIN_GRACE_MS);
    this.captainTimer.unref?.();
  }

  kick(id) {
    if (!this.players.delete(id)) return;
    if (this.captainId === id) this.captainId = this.admin === undefined ? this.online()[0]?.id ?? null : null;
    this.checkWaiting();
    this.changed();
  }

  online() {
    return [...this.players.values()].filter((p) => p.connected);
  }

  award(id, points) {
    const player = this.players.get(id);
    if (player) player.score += points;
    return points;
  }

  // ---- scenes ----

  changed() {
    this.onChange();
  }

  go(scene, ms = 0, next = null) {
    clearTimeout(this.timer);
    clearInterval(this.ticker);
    this.scene = scene;
    this.sceneId++;
    delete scene.endsAt;
    if (ms) {
      scene.endsAt = Date.now() + ms;
      this.timer = setTimeout(next, ms);
    }
    this.changed();
  }

  lobby() {
    this.go({ type: 'lobby' });
  }

  /** Buttons for the big screen and for the captain's phone. */
  controls() {
    const s = this.scene;
    const end = { do: 'end', label: 'End game', quiet: true };
    switch (`${s.type}/${s.phase ?? ''}`) {
      case 'intro/': return [{ do: 'begin', label: 'Start' }, { do: 'end', label: 'Back', quiet: true }];
      case 'snow/results': return [{ do: 'again', label: 'Fight again' }, { do: 'end', label: 'Pick another game', quiet: true }];
      case 'duel/results': return [{ do: 'again', label: 'New tournament' }, { do: 'end', label: 'Pick another game', quiet: true }];
      case 'tug/results': return [{ do: 'again', label: 'Rematch' }, { do: 'end', label: 'Pick another game', quiet: true }];
      case 'slice/results': return [{ do: 'again', label: 'Slice again' }, { do: 'end', label: 'Pick another game', quiet: true }];
      case 'flick/results': return [{ do: 'again', label: 'Flick again' }, { do: 'end', label: 'Pick another game', quiet: true }];
      case 'slice/countdown': case 'slice/play': case 'slice/roundend': case 'flick/countdown': case 'flick/play': case 'flick/roundend': return [end];
      case 'snow/play': case 'snow/countdown': case 'snow/roundend': case 'duel/ready': case 'duel/wait': case 'duel/go': case 'duel/point': case 'tug/countdown': case 'tug/pull': case 'tug/pullend': return [end];
      case 'race/results': return [{ do: 'again', label: 'Race again' }, { do: 'end', label: 'Pick another game', quiet: true }];
      case 'impostor/deal': return [{ do: 'next', label: 'Start the clues' }, end];
      case 'impostor/clues': return [{ do: 'next', label: 'Next person' }, end];
      case 'impostor/discuss': return [{ do: 'next', label: 'Vote now' }, end];
      case 'impostor/vote': return [{ do: 'next', label: 'Close the vote' }, end];
      case 'impostor/result': return s.round < s.rounds ? [{ do: 'next', label: 'Next round' }, end] : [{ do: 'end', label: 'See the scores' }];
      case 'wordle/play': return [{ do: 'next', label: 'End this round', quiet: true }, end];
      case 'wordle/result': return s.round < s.rounds ? [{ do: 'next', label: 'Next word' }, end] : [{ do: 'end', label: 'See the scores' }];
      case 'charades/ready': return [{ do: 'next', label: 'Start the clock' }, end];
      case 'charades/act': return [{ do: 'next', label: 'End this turn', quiet: true }, end];
      case 'charades/tally': return s.round < s.rounds ? [{ do: 'next', label: 'Next turn' }, end] : [{ do: 'end', label: 'See the scores' }];
      case 'trivia/play': return [{ do: 'next', label: 'Finish now', quiet: true }, end];
      case 'trivia/results': return [{ do: 'again', label: 'Ten more questions' }, { do: 'end', label: 'Pick another game', quiet: true }];
      case 'sketch/draw': return [{ do: 'next', label: 'Pencils down', quiet: true }, end];
      case 'sketch/vote': return [{ do: 'next', label: 'Close the vote' }, end];
      case 'sketch/result': return s.round < s.rounds ? [{ do: 'next', label: 'Next drawing' }, end] : [{ do: 'end', label: 'See the scores' }];
      case 'finale/': return [{ do: 'end', label: 'Keep playing' }, { do: 'reset', label: 'Reset scores', quiet: true }];
      default: return [];
    }
  }

  /** A button press from the big screen or the captain. */
  control(msg) {
    if (msg.sceneId !== this.sceneId) return; // two people pressed the same button
    const s = this.scene;
    if (msg.do === 'start' && s.type === 'lobby') {
      const game = GAMES[msg.game];
      if (Object.hasOwn(GAMES, msg.game) && this.online().length >= game.min) this.go({ type: 'intro', game: msg.game });
      return;
    }
    if (msg.do === 'finale' && s.type === 'lobby') return this.go({ type: 'finale' });
    if (!this.controls().some((c) => c.do === msg.do)) return;
    if (msg.do === 'end') return this.lobby();
    if (msg.do === 'reset') return this.reset();
    if (msg.do === 'begin') return this.begin(s.game);
    if (msg.do === 'again') return this.begin(s.type);
    if (msg.do === 'next') return this.advance();
  }

  begin(game) {
    if (this.online().length < GAMES[game].min) return this.lobby();
    if (game === 'race') this.startRace();
    if (game === 'snow') this.startSnow();
    if (game === 'slice') this.startSlice();
    if (game === 'flick') this.startFlick();
    if (game === 'duel') this.startDuel();
    if (game === 'tug') this.startTug();
    if (game === 'impostor') this.impostorRound(1);
    if (game === 'wordle') this.wordleRound(1);
    if (game === 'charades') this.startCharades();
    if (game === 'sketch') this.sketchRound(1);
    if (game === 'trivia') this.startTrivia();
  }

  advance() {
    const s = this.scene;
    switch (`${s.type}/${s.phase}`) {
      case 'impostor/deal': return this.go({ ...s, phase: 'clues', turn: 0 });
      case 'impostor/clues': return this.nextClue();
      case 'impostor/discuss': return this.impostorVote();
      case 'impostor/vote': return this.impostorTally();
      case 'wordle/play': return this.wordleResult();
      case 'wordle/result': return this.online().length < GAMES.wordle.min ? this.lobby() : this.wordleRound(s.round + 1);
      case 'trivia/play': return this.triviaResults();
      case 'sketch/draw': return this.sketchVote();
      case 'sketch/vote': return this.sketchResult();
      case 'sketch/result': return this.online().length < GAMES.sketch.min ? this.lobby() : this.sketchRound(s.round + 1);
      case 'charades/ready': return this.charadesAct();
      case 'charades/act': return this.charadesTally();
      case 'charades/tally': return this.charadesTurn(s.round + 1, s);
      case 'impostor/result': return this.online().length < GAMES.impostor.min ? this.lobby() : this.impostorRound(s.round + 1);
    }
  }

  reset() {
    for (const p of this.players.values()) {
      p.score = 0;
      p.stats = freshStats();
    }
    this.lobby();
  }

  /** Move on when nobody connected is still being waited for. */
  checkWaiting() {
    const s = this.scene;
    const done = (ids, has) => {
      const here = ids.filter((id) => this.players.get(id)?.connected);
      return here.length > 0 && here.every(has);
    };
    if (s.type === 'impostor' && s.phase === 'deal' && done(s.order, (id) => s.ready.has(id))) this.advance();
    else if (s.type === 'impostor' && s.phase === 'vote' && done(s.order, (id) => s.votes.has(id))) this.impostorTally();
    else if (s.type === 'wordle' && s.phase === 'play' && done([...s.boards.keys()], (id) => s.boards.get(id).done)) this.wordleResult();
    else if (s.type === 'sketch' && s.phase === 'draw' && done([...s.drawings.keys()], (id) => s.drawings.get(id).done)) this.sketchVote();
    else if (s.type === 'sketch' && s.phase === 'vote' && done(this.sketchVoters(), (id) => s.votes.has(id))) this.sketchResult();
    else if (s.type === 'trivia' && s.phase === 'play' && done([...s.runs.keys()], (id) => s.runs.get(id).at >= s.items.length)) this.triviaResults();
  }

  /** Anything a player does on their phone. A returned object goes back to that phone only. */
  act(id, msg) {
    const player = this.players.get(id);
    const s = this.scene;
    if (!player) return;
    switch (msg.t) {
      case 'control':
        if (id === this.captainId) this.control(msg);
        return;
      case 'move': return this.snowMove(id, msg.x, msg.y);
      case 'throw': return this.snowThrow(id);
      case 'fire': return this.snowFire(id, msg.on);
      case 'cut': return this.sliceCut(id, msg.i, msg.s, msg.at);
      case 'flick': return this.flickThrow(id, msg.x, msg.y);
      case 'draw': return this.duelTap(id, msg);
      case 'bet': return this.duelBet(id, msg.target);
      case 'pull': return this.tugTap(id, msg.k, msg.off);
      case 'tap': return this.tap(id, msg.n);
      case 'flinch': return this.flinch(id);
      case 'vote': return this.vote(id, msg.target);
      case 'ink': case 'undo': case 'redraw': case 'done': case 'mydrawing': return this.sketch(id, msg);
      case 'pick': return this.pickSketch(id, msg.art);
      case 'choose': return this.choose(id, msg.option);
      case 'onward': return this.onward(id, msg.at);
      case 'word': return this.guessWord(id, msg.word);
      case 'call': return this.callCharade(id, msg.got === true, msg.n);
      case 'ready':
        if (s.type === 'charades' && s.phase === 'ready' && s.guesserId === id) return this.charadesAct();
        if (s.type === 'impostor' && s.phase === 'deal' && s.order.includes(id)) {
          s.ready.add(id);
          this.changed();
          this.checkWaiting();
        }
        return;
      case 'said':
        if (s.type === 'impostor' && s.phase === 'clues' && s.turns[s.turn] === id) this.nextClue();
        return;
      case 'guess':
        if (s.type === 'impostor' && s.phase === 'guess' && s.impostorId === id && s.words.includes(msg.word)) this.impostorResult(msg.word);
        return;
    }
  }

  vote(id, target) {
    const s = this.scene;
    if (s.phase !== 'vote') return;
    if (s.type !== 'impostor' || id === target || !s.order.includes(id) || !s.order.includes(target)) return;
    s.votes.set(id, target);
    this.changed();
    this.checkWaiting();
  }

  // ---- Reindeer Race ----

  startRace() {
    const runners = new Map(this.online().map((p) => [p.id, { steps: 0, budget: 10, budgetAt: 0, finishedAt: 0, flinches: 0, flinchedAt: 0 }]));
    this.go({ type: 'race', phase: 'countdown', runners }, 3500, () => this.runRace());
  }

  runRace() {
    const s = { ...this.scene, phase: 'run', frozen: false, startedAt: Date.now(), changeAt: Date.now() + rand(3500, 5500), frozenAt: 0 };
    this.go(s);
    this.ticker = setInterval(() => this.raceTick(), 100);
  }

  raceTick() {
    const s = this.scene;
    const now = Date.now();
    if (now >= s.changeAt) {
      s.frozen = !s.frozen;
      if (s.frozen) s.frozenAt = now;
      s.changeAt = now + (s.frozen ? rand(2000, 3400) : rand(2800, 5500));
      this.changed();
    }
    this.onRace(this.raceProgress());
    const racing = [...s.runners].filter(([id]) => this.players.get(id)?.connected).map(([, r]) => r);
    const finishes = [...s.runners.values()].map((r) => r.finishedAt).filter(Boolean);
    const first = finishes.length ? Math.min(...finishes) : 0;
    if (racing.every((r) => r.finishedAt) || (first && now - first > 12_000) || now - s.startedAt > 90_000) this.finishRace();
  }

  raceProgress() {
    const now = Date.now();
    const out = {};
    for (const [id, r] of this.scene.runners) out[id] = [r.steps, now - r.flinchedAt < 700 ? 1 : 0];
    return out;
  }

  tap(id, count) {
    const s = this.scene;
    const r = s.type === 'race' && s.phase === 'run' && s.runners.get(id);
    if (!r || r.finishedAt) return;
    const now = Date.now();
    if (s.frozen && now - s.frozenAt > 900) return; // only taps already on their way count
    const n = Math.max(0, Math.min(20, Math.floor(Number(count)) || 0));
    r.budget = Math.min(12, r.budget + ((now - (r.budgetAt || now)) / 1000) * MAX_STEPS_PER_SECOND);
    r.budgetAt = now;
    const steps = Math.min(n, Math.floor(r.budget));
    r.budget -= steps;
    r.steps = Math.min(RACE_GOAL, r.steps + steps);
    if (r.steps >= RACE_GOAL) {
      r.finishedAt = now;
      this.changed();
    }
  }

  flinch(id) {
    const s = this.scene;
    const r = s.type === 'race' && s.phase === 'run' && s.runners.get(id);
    const now = Date.now();
    if (!r || r.finishedAt || now - r.flinchedAt < 350 || now - s.frozenAt > 5000) return;
    r.flinchedAt = now;
    r.flinches++;
    r.steps = Math.max(0, r.steps - FLINCH_COST);
    const player = this.players.get(id);
    if (player) player.stats.flinches++;
  }

  finishRace() {
    const s = this.scene;
    const table = [500, 400, 300, 250, 200, 150];
    const ranking = [...s.runners]
      .filter(([id]) => this.players.has(id))
      .sort(([, a], [, b]) => (a.finishedAt || Infinity) - (b.finishedAt || Infinity) || b.steps - a.steps)
      .map(([id, r], i) => ({
        id,
        points: this.award(id, table[i] ?? 100),
        seconds: r.finishedAt ? (r.finishedAt - s.startedAt) / 1000 : null,
        flinches: r.flinches,
      }));
    if (!ranking.length) return this.lobby(); // every racer was removed
    this.go({ type: 'race', phase: 'results', ranking });
  }

  // ---- Elf Impostor ----

  impostorRound(round) {
    const ids = this.online().map((p) => p.id);
    if (ids.every((id) => this.pastImpostors.has(id))) this.pastImpostors.clear();
    const impostorId = pick(ids.filter((id) => !this.pastImpostors.has(id)));
    this.pastImpostors.add(impostorId);

    let categories = CATEGORIES.filter((c) => !this.usedWords.has(c.name));
    if (!categories.length) {
      this.usedWords.clear();
      categories = CATEGORIES;
    }
    const category = pick(categories);
    this.usedWords.add(category.name);

    // Going first with no information is brutal, so make it rare without ruling it out.
    let order = shuffle(ids);
    if (order[0] === impostorId && Math.random() < 0.7) order = [...order.slice(1), order[0]];
    this.go({
      type: 'impostor', phase: 'deal', round, rounds: IMPOSTOR_ROUNDS,
      category: category.name, words: shuffle(category.words), word: pick(category.words),
      impostorId, order, turns: ids.length <= 5 ? [...order, ...order] : order, turn: 0,
      ready: new Set(), votes: new Map(),
    });
  }

  nextClue() {
    const s = this.scene;
    let turn = s.turn + 1;
    while (turn < s.turns.length && !this.players.get(s.turns[turn])?.connected) turn++;
    if (turn < s.turns.length) this.go({ ...s, turn });
    else this.go({ ...s, phase: 'discuss' }, 90_000, () => this.impostorVote());
  }

  impostorVote() {
    this.go({ ...this.scene, phase: 'vote', votes: new Map() }, 45_000, () => this.impostorTally());
  }

  impostorTally() {
    const s = this.scene;
    const { counts, leaders } = tally(s.votes, s.order);
    const caught = leaders.length === 1 && leaders[0] === s.impostorId;
    const accusations = s.order
      .filter((id) => counts.get(id))
      .map((id) => ({ id, voters: [...s.votes].filter(([, t]) => t === id).map(([v]) => v) }))
      .sort((a, b) => b.voters.length - a.voters.length);
    const next = { ...s, caught, accusations, tied: leaders.length > 1 };
    if (caught) return this.go({ ...next, phase: 'guess' }, 25_000, () => this.impostorResult(null));
    this.scene = next;
    this.impostorResult(null);
  }

  impostorResult(guess) {
    const s = this.scene;
    const stole = s.caught && guess === s.word;
    const gains = {};
    const gain = (id, points) => { gains[id] = (gains[id] ?? 0) + this.award(id, points); };
    for (const [voter, target] of s.votes) if (target === s.impostorId) gain(voter, 200);
    if (!s.caught) gain(s.impostorId, 400);
    if (stole) gain(s.impostorId, 200);
    const stats = this.players.get(s.impostorId)?.stats;
    if (stats) stats[s.caught ? 'caught' : 'fooled']++;
    this.go({ ...s, phase: 'result', guess, stole, gains });
  }

  // ---- Wordle Race ----

  wordleRound(round) {
    let pool = WORDLE_WORDS.filter((w) => !usedAnswers.has(w));
    if (!pool.length) {
      usedAnswers.clear();
      pool = WORDLE_WORDS;
    }
    const answer = pick(pool);
    usedAnswers.add(answer);
    const boards = new Map(this.online().map((p) => [p.id, { rows: [], done: false, place: null, seconds: null }]));
    this.go({ type: 'wordle', phase: 'play', round, rounds: WORDLE_ROUNDS, answer, boards, startedAt: Date.now() }); // no clock: it ends when everyone is done, or someone ends the round
  }

  guessWord(id, raw) {
    const s = this.scene;
    const board = s.type === 'wordle' && s.phase === 'play' && s.boards.get(id);
    if (!board || board.done) return;
    const word = String(raw ?? '').toLowerCase();
    if (!/^[a-z]{5}$/.test(word)) return { t: 'notice', message: 'Needs five letters' };
    if (!DICTIONARY.has(word)) return { t: 'notice', message: 'Not in the word list' };
    if (board.rows.some((row) => row.word === word)) return { t: 'notice', message: 'You tried that one' };
    board.rows.push({ word, marks: mark(word, s.answer) });
    if (word === s.answer) {
      board.done = true;
      board.place = [...s.boards.values()].filter((b) => b.place).length + 1;
      board.seconds = Math.round((Date.now() - s.startedAt) / 1000);
      if (board.place === 1) this.players.get(id).stats.solves++;
    } else if (board.rows.length === WORDLE_GUESSES) board.done = true;
    this.changed();
    this.checkWaiting();
  }

  wordleResult() {
    const s = this.scene;
    const table = [500, 300, 200];
    const ranking = [...s.boards]
      .filter(([id]) => this.players.has(id))
      .sort(([, a], [, b]) => (a.place ?? Infinity) - (b.place ?? Infinity))
      .map(([id, b]) => ({ id, place: b.place, seconds: b.seconds, tries: b.rows.length, points: b.place ? this.award(id, table[b.place - 1] ?? 100) : 0 }));
    this.go({ ...s, phase: 'result', ranking });
  }

  // ---- Christmas Bible Trivia ----
  // Everyone gets the same ten questions in their own order, and moves on when they like.

  startTrivia() {
    if (this.triviaDeck.length < TRIVIA_QUESTIONS) { // use up what is left before anything comes round again
      this.triviaDeck = [...shuffle(TRIVIA.filter((t) => !this.triviaDeck.includes(t))), ...this.triviaDeck];
    }
    const items = this.triviaDeck.splice(-TRIVIA_QUESTIONS);
    const runs = new Map(this.online().map((p) => [p.id, this.triviaRun(items)]));
    this.go({ type: 'trivia', phase: 'play', items, runs });
  }

  /** One player's way through the questions. A different order each, so nobody can shout the next answer. */
  triviaRun(items) {
    return { at: 0, cards: shuffle(items).map((item) => ({ item, options: shuffle(item.a), pick: null })) };
  }

  choose(id, option) {
    const s = this.scene;
    const run = s.type === 'trivia' && s.phase === 'play' && s.runs.get(id);
    const card = run && run.cards[run.at];
    if (!card || card.pick !== null || !Number.isInteger(option) || !card.options[option]) return;
    card.pick = option;
    this.changed();
  }

  /** Next question, for this player only. The number stops a double tap from skipping one. */
  onward(id, at) {
    const s = this.scene;
    const run = s.type === 'trivia' && s.phase === 'play' && s.runs.get(id);
    if (!run || run.at !== at || run.cards[at]?.pick == null) return;
    run.at++;
    this.changed();
    this.checkWaiting();
  }

  triviaResults() {
    const s = this.scene;
    const marks = (run) => run.cards.filter((c) => c.pick !== null).map(isRight);
    const ranking = [...s.runs]
      .filter(([id]) => this.players.has(id))
      .map(([id, run]) => ({ id, right: marks(run).filter(Boolean).length }))
      .sort((a, b) => b.right - a.right);
    for (const r of ranking) {
      r.points = this.award(r.id, r.right * 100);
      this.players.get(r.id).stats.trivia += r.right;
    }
    const tried = s.items.map((item) => {
      const cards = [...s.runs.values()].map((run) => run.cards.find((c) => c.item === item)).filter((c) => c.pick !== null);
      return { item, asked: cards.length, right: cards.filter(isRight).length };
    }).filter((t) => t.asked && t.right < t.asked);
    const [toughest] = tried.sort((a, b) => a.right / a.asked - b.right / b.asked || b.asked - a.asked);
    this.go({ ...s, phase: 'results', ranking, toughest: toughest ? { q: toughest.item.q, answer: toughest.item.a[0], ref: toughest.item.ref, note: toughest.item.note ?? null, right: toughest.right, asked: toughest.asked } : null });
  }

  // ---- Sketch-Off ----

  sketchRound(round) {
    if (!this.sketchDeck.length) this.sketchDeck = shuffle(SKETCHES);
    const drawings = new Map(this.online().map((p) => [p.id, { art: randomUUID(), strokes: [], done: false }]));
    this.go({ type: 'sketch', phase: 'draw', round, rounds: SKETCH_ROUNDS, prompt: this.sketchDeck.pop(), drawings, votes: new Map() }, SKETCH_MS, () => this.sketchVote());
  }

  sketch(id, msg) {
    const s = this.scene;
    const drawing = s.type === 'sketch' && s.phase === 'draw' && s.drawings.get(id);
    if (!drawing) return;
    if (msg.t === 'mydrawing') return { t: 'drawing', strokes: drawing.strokes }; // after a reload
    if (msg.t === 'ink') addInk(drawing.strokes, msg);
    if (msg.t === 'undo') drawing.strokes.pop();
    if (msg.t === 'redraw' && Array.isArray(msg.strokes)) {
      drawing.strokes = [];
      for (const stroke of msg.strokes) addInk(drawing.strokes, stroke);
    }
    if (msg.t === 'done') {
      drawing.done = msg.done === true;
      this.changed();
      this.checkWaiting();
    }
  }

  /** Hang the drawings in a random order, with ids that say nothing about who made them. */
  sketchVote() {
    const s = this.scene;
    const show = shuffle([...s.drawings].filter(([, d]) => d.strokes.length).map(([artist, d]) => ({ art: d.art, artist })));
    for (const { artist, art } of show) this.gallery.set(art, s.drawings.get(artist).strokes);
    this.scene = { ...s, show };
    if (show.length < 2) return this.sketchResult();
    this.go({ ...s, phase: 'vote', show }, 60_000, () => this.sketchResult());
  }

  /** Everyone here can vote, even if they arrived too late to draw. */
  sketchVoters() {
    return this.online().map((p) => p.id).filter((id) => this.scene.show.some((d) => d.artist !== id));
  }

  pickSketch(id, art) {
    const s = this.scene;
    if (s.type !== 'sketch' || s.phase !== 'vote') return;
    const drawing = s.show.find((d) => d.art === art);
    if (!drawing || drawing.artist === id) return;
    s.votes.set(id, art);
    this.changed();
    this.checkWaiting();
  }

  sketchResult() {
    const s = this.scene;
    const { counts, leaders } = tally(s.votes, s.show.map((d) => d.art));
    const winners = s.show.length === 1 ? [s.show[0].art] : leaders; // the only drawing wins by default
    const gains = {};
    const gain = (id, points) => { gains[id] = (gains[id] ?? 0) + this.award(id, points); };
    const table = [400, 200, 100];
    const levels = [...new Set(counts.values())].filter(Boolean).sort((a, b) => b - a);
    const ranking = s.show.map((d) => ({ ...d, votes: counts.get(d.art) })).sort((a, b) => b.votes - a.votes);
    for (const { art, artist, votes } of ranking) {
      const points = winners.includes(art) ? table[0] : votes ? table[levels.indexOf(votes)] ?? 50 : 0;
      if (points) gain(artist, points);
      const stats = winners.includes(art) && this.players.get(artist)?.stats;
      if (stats) stats.sketches++;
    }
    for (const [voter, art] of s.votes) if (winners.includes(art)) gain(voter, 50);
    this.go({ ...s, phase: 'result', ranking, winners, gains });
  }

  // ---- Reverse Charades ----

  startCharades() {
    const ids = shuffle(this.online().map((p) => p.id));
    const teams = ids.length >= TEAM_SIZE_NEEDED
      ? [{ name: 'Team Naughty', ids: ids.filter((_, i) => i % 2 === 0), total: 0 }, { name: 'Team Nice', ids: ids.filter((_, i) => i % 2), total: 0 }]
      : [{ name: null, ids, total: 0 }];
    const rounds = teams.length === 2 ? 2 * Math.min(3, teams[1].ids.length) : ids.length;
    this.charadesTurn(1, { teams, rounds, guessed: new Set() });
  }

  charadesTurn(round, { teams, rounds, guessed }) {
    for (const p of this.online()) { // anyone who arrived late joins the smaller team
      if (!teams.some((t) => t.ids.includes(p.id))) [...teams].sort((a, b) => a.ids.length - b.ids.length)[0].ids.push(p.id);
    }
    const team = (round - 1) % teams.length;
    const here = teams[team].ids.filter((id) => this.players.get(id)?.connected);
    if (here.length < 2) return this.lobby(); // nobody left to act
    let waiting = here.filter((id) => !guessed.has(id));
    if (!waiting.length) {
      for (const id of here) guessed.delete(id);
      waiting = here;
    }
    guessed.add(waiting[0]);
    this.go({ type: 'charades', phase: 'ready', round, rounds, teams, guessed, team, guesserId: waiting[0], calls: [] });
  }

  dealCharade() {
    if (!this.charadeDeck.length) this.charadeDeck = shuffle(CHARADES);
    return this.charadeDeck.pop();
  }

  charadesAct() {
    this.go({ ...this.scene, phase: 'act', word: this.dealCharade(), dealtAt: Date.now(), calls: [] }, CHARADES_MS, () => this.charadesTally());
  }

  /** Any actor can call it. The number and the short pause stop two thumbs from scoring twice. */
  callCharade(id, got, n) {
    const s = this.scene;
    if (s.type !== 'charades' || s.phase !== 'act' || id === s.guesserId || !s.teams[s.team].ids.includes(id)) return;
    if (n !== s.calls.length || Date.now() - s.dealtAt < 800) return;
    s.calls.push({ word: s.word, got });
    s.word = this.dealCharade();
    s.dealtAt = Date.now();
    this.changed();
  }

  charadesTally() {
    const s = this.scene;
    const right = s.calls.filter((c) => c.got).length;
    const team = s.teams[s.team];
    const gains = {};
    const gain = (id, points) => { if (points) gains[id] = (gains[id] ?? 0) + this.award(id, points); };
    team.total += right;
    for (const id of team.ids) gain(id, right * (s.teams.length === 2 || id === s.guesserId ? 50 : 20));
    const guesser = this.players.get(s.guesserId);
    if (guesser) guesser.stats.charades += right;
    let winner = null;
    if (s.round === s.rounds && s.teams.length === 2 && s.teams[0].total !== s.teams[1].total) {
      winner = s.teams[0].total > s.teams[1].total ? 0 : 1;
      for (const id of s.teams[winner].ids) gain(id, 200);
    }
    this.go({ ...s, phase: 'tally', right, gains, winner });
  }

  // ---- what each screen is allowed to see ----

  view(viewer) {
    const me = this.players.get(viewer);
    const lead = viewer === 'host' || viewer === this.captainId;
    const pub = ({ id, name, color, motif, connected, score }) => ({ id, name, color, motif, connected, score });
    return {
      version: VERSION,
      now: Date.now(),
      sceneId: this.sceneId,
      me: me ? { ...pub(me), captain: viewer === this.captainId } : null,
      captainId: this.captainId,
      ...(viewer === 'host' && { admin: this.admin }),
      players: [...this.players.values()].map(pub),
      games: Object.entries(GAMES).map(([id, g]) => ({ id, title: g.title, min: g.min, ready: this.online().length >= g.min })),
      controls: lead ? this.controls() : [],
      scene: this.sceneView(viewer),
    };
  }

  sceneView(viewer) {
    const s = this.scene;
    const base = { type: s.type, phase: s.phase, endsAt: s.endsAt, round: s.round, rounds: s.rounds };
    if (s.type === 'intro') return { ...base, game: s.game };
    if (s.type === 'snow') return this.snowView(viewer, base);
    if (s.type === 'slice') return this.sliceView(viewer, base);
    if (s.type === 'flick') return this.flickView(viewer, base);
    if (s.type === 'duel') return this.duelView(viewer, base);
    if (s.type === 'tug') return this.tugView(viewer, base);
    if (s.type === 'finale') return { ...base, awards: this.awards() };

    if (s.type === 'race') {
      if (s.phase === 'results') return { ...base, ranking: s.ranking };
      const mine = s.runners.get(viewer);
      return {
        ...base, goal: RACE_GOAL, frozen: !!s.frozen, runners: [...s.runners.keys()].filter((id) => this.players.has(id)),
        progress: this.raceProgress(), playing: !!mine, finished: !!mine?.finishedAt,
        place: mine?.finishedAt ? [...s.runners.values()].filter((r) => r.finishedAt && r.finishedAt <= mine.finishedAt).length : null,
      };
    }

    if (s.type === 'impostor') {
      const view = {
        ...base, category: s.category, order: s.order, turns: s.turns, turn: s.turn, playing: s.order.includes(viewer),
        ready: [...s.ready], voted: [...s.votes.keys()], myVote: s.votes.get(viewer) ?? null,
      };
      if (view.playing) view.secret = viewer === s.impostorId ? { impostor: true } : { word: s.word };
      if (s.phase === 'guess') Object.assign(view, { impostorId: s.impostorId, words: s.words, accusations: s.accusations });
      if (s.phase === 'result') {
        const { impostorId, word, guess, stole, caught, tied, accusations, gains } = s;
        Object.assign(view, { impostorId, word, guess, stole, caught, tied, accusations, gains });
      }
      return view;
    }

    if (s.type === 'wordle') {
      const mine = s.boards.get(viewer);
      const view = { ...base, playing: !!mine, mine: mine ?? null, solved: [...s.boards.values()].filter((b) => b.place).length };
      const racing = [...s.boards].filter(([id]) => this.players.get(id)?.connected);
      Object.assign(view, { finished: racing.filter(([, b]) => b.done).length, racing: racing.length });
      const over = s.phase === 'result';
      if (over) Object.assign(view, { answer: s.answer, ranking: s.ranking });
      // The big screen gets colours only, until the round is over.
      if (viewer === 'host') view.boards = [...s.boards].filter(([id]) => this.players.has(id)).map(([id, b]) => ({ id, done: b.done, place: b.place, rows: b.rows.map((row) => (over ? row : { marks: row.marks })) }));
      return view;
    }

    if (s.type === 'trivia') {
      const runs = [...s.runs].filter(([id]) => this.players.has(id));
      const total = s.items.length;
      const mine = s.runs.get(viewer);
      const view = { ...base, total, playing: !!mine };
      const review = (run) => run.cards.filter((c) => c.pick !== null && !isRight(c)).map(({ item, options, pick }) => ({ q: item.q, said: options[pick], answer: item.a[0], ref: item.ref }));
      if (s.phase === 'results') return { ...view, ranking: s.ranking, toughest: s.toughest, missed: mine ? review(mine) : [] };
      Object.assign(view, { racing: runs.filter(([id]) => this.players.get(id).connected).length, finished: runs.filter(([id, r]) => r.at >= total && this.players.get(id).connected).length });
      // The big screen gets ticks and crosses only. Someone may still be on the question you just answered.
      if (viewer === 'host') return { ...view, board: runs.map(([id, r]) => ({ id, at: r.at, marks: r.cards.filter((c) => c.pick !== null).map(isRight) })) };
      if (!mine) return view;
      const right = mine.cards.filter((c) => c.pick !== null && isRight(c)).length;
      if (mine.at >= total) return { ...view, mine: { done: true, at: total, right, missed: review(mine) } };
      const { item, options, pick } = mine.cards[mine.at];
      const card = { at: mine.at, right, question: item.q, options, pick };
      if (pick !== null) Object.assign(card, { answer: options.indexOf(item.a[0]), ref: item.ref, note: item.note ?? null });
      return { ...view, mine: card };
    }

    if (s.type === 'sketch') {
      const mine = s.drawings.get(viewer);
      const view = { ...base, prompt: s.prompt, playing: !!mine };
      if (s.phase === 'draw') {
        const artists = [...s.drawings.keys()].filter((id) => this.players.has(id));
        return { ...view, done: !!mine?.done, artists, finished: artists.filter((id) => s.drawings.get(id).done) };
      }
      if (s.phase === 'vote') return { ...view, show: s.show.map((d) => d.art), mine: s.show.find((d) => d.artist === viewer)?.art ?? null, pick: s.votes.get(viewer) ?? null, voted: s.votes.size, voters: this.sketchVoters().length };
      return { ...view, ranking: s.ranking, winners: s.winners, gains: s.gains };
    }

    if (s.type === 'charades') {
      const team = s.teams[s.team];
      const role = viewer === s.guesserId ? 'guesser' : team.ids.includes(viewer) ? 'actor' : 'rival';
      const view = {
        ...base, role, guesserId: s.guesserId, team: s.team, right: s.calls.filter((c) => c.got).length, n: s.calls.length,
        teams: s.teams.map((t) => ({ name: t.name, total: t.total, ids: t.ids.filter((id) => this.players.has(id)) })),
      };
      if (s.phase === 'act' && this.players.has(viewer) && role !== 'guesser') view.word = s.word;
      if (s.phase === 'tally') Object.assign(view, { calls: s.calls, gains: s.gains, winner: s.winner });
      return view;
    }
    return base;
  }

  awards() {
    const best = (key) => {
      const top = [...this.players.values()].sort((a, b) => b.stats[key] - a.stats[key])[0];
      return top?.stats[key] ? { id: top.id, count: top.stats[key] } : null;
    };
    const quickest = () => {
      const top = [...this.players.values()].filter((p) => p.stats.fastest).sort((a, b) => a.stats.fastest - b.stats.fastest)[0];
      return top ? { id: top.id, count: top.stats.fastest } : null;
    };
    const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const earned = [
      ['Bible scholar', best('trivia'), (n) => `Got ${plural(n, 'question')} right`],
      ['Best liar', best('fooled'), (n) => `Got away with it ${plural(n, 'time')}`],
      ['Sharpest speller', best('solves'), (n) => `First to solve ${plural(n, 'word')}`],
      ['Best artist', best('sketches'), (n) => `Won ${plural(n, 'sketch')}`.replace('sketchs', 'sketches')],
      ['Mind reader', best('charades'), (n) => `Guessed ${plural(n, 'charade')}`],
      ['Best arm', best('snowballs'), (n) => `Landed ${plural(n, 'snowball')}`],
      ['Sharpest blade', best('presents'), (n) => `Sliced ${plural(n, 'present')}`],
      ['Flick master', best('flicks'), (n) => `Hit ${plural(n, 'target')}`],
      ['Fastest hands', quickest(), (n) => `${n} ms in Quick Draw`],
      ['Cannot sit still', best('flinches'), (n) => `Santa caught them ${plural(n, 'time')}`],
    ].filter(([, w]) => w).map(([title, w, line]) => ({ title, id: w.id, line: line(w.count) }));
    // Four fit on the screen. Spread them around before anyone gets a second one.
    const seen = new Set();
    const first = earned.filter((a) => !seen.has(a.id) && seen.add(a.id));
    return [...first, ...earned.filter((a) => !first.includes(a))].slice(0, 4);
  }
}

Object.assign(Party.prototype, snow, duel, tug, slice, flick);
