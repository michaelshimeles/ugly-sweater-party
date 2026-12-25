// Present Slice. Every phone gets the same presents at the same moment and cuts them on its own screen.
import { pace, pick, placed, rand, shuffle } from './util.js';
import { ICE_MS, addCut, newRun } from './public/flight.js';

const ROUND_MS = [20_000, 23_000, 26_000].map(pace);
const COAL = [0.14, 0.22, 0.27];
const RUSH_MS = 3200; // the last few seconds are all presents
const LATE_MS = 1500; // how long a cut may take to get here
const TICK_MS = 120;

/** Everything that gets thrown in one round. */
export function packRound(round, length = ROUND_MS[round - 1]) {
  const items = [];
  const toss = (at, kind) => {
    const from = rand(0.16, 0.84);
    const to = Math.max(0.12, Math.min(0.88, from + rand(-0.34, 0.34)));
    items.push([Math.round(at), Math.round(rand(1750, 2350) - round * 90), +from.toFixed(3), +to.toFixed(3), +rand(0.68, 0.94).toFixed(3), kind]);
  };
  const rush = length - Math.min(RUSH_MS, length * 0.25);
  let first = true;
  for (let at = 500; at < rush - 700; at += rand(1050, 1500) - round * 130) {
    const size = 1 + Math.floor(rand(0, 1.6 + round));
    const kinds = Array.from({ length: size }, () => (first ? 'gift' : Math.random() < COAL[round - 1] ? 'coal' : Math.random() < 0.06 ? 'star' : 'gift'));
    if (size > 1 && kinds.every((k) => k === 'coal')) kinds[0] = 'gift';
    shuffle(kinds).forEach((kind, i) => toss(at + i * rand(40, 170), kind));
    first = false;
  }
  if (!items.some(([, , , , , kind]) => kind === 'star')) pick(items.filter(([, , , , , kind]) => kind === 'gift'))[5] = 'star';
  for (let at = rush; at < length; at += rand(150, 260)) toss(at, Math.random() < 0.08 ? 'star' : 'gift');
  return items;
}

export const slice = {
  startSlice() {
    this.sliceRound(1, new Map());
  },

  sliceRound(round, runs) {
    const here = this.online();
    if (here.length < 2) return this.lobby();
    for (const p of here) if (!runs.has(p.id)) runs.set(p.id, newRun());
    for (const run of runs.values()) Object.assign(run, { cut: new Set(), iceUntil: 0, chain: 0, stroke: -1 });
    this.go({ type: 'slice', phase: 'countdown', round, rounds: ROUND_MS.length, runs, items: packRound(round) }, pace(4500), () => {
      const s = this.scene;
      const over = Math.max(...s.items.map(([at, ms]) => at + ms)) + 500;
      this.go({ ...s, phase: 'play', startAt: Date.now() + 300, events: [], moved: false }, over + 300, () => this.sliceRoundEnd());
      this.ticker = setInterval(() => this.sliceTick(), TICK_MS);
    });
  },

  sliceCut(id, i, stroke, at) {
    const s = this.scene;
    const run = s.type === 'slice' && s.phase === 'play' && s.runs.get(id);
    const item = Number.isInteger(i) && run && s.items[i];
    if (!item || run.cut.has(i) || !Number.isInteger(stroke) || !Number.isFinite(at)) return;
    const now = Date.now() - s.startAt;
    if (now < item[0] - 200 || now > item[0] + item[1] + LATE_MS || now < run.iceUntil) return;
    run.cut.add(i);
    const kind = item[5];
    const { gain, chain } = addCut(run, kind, stroke, at);
    if (kind === 'coal') run.iceUntil = now + ICE_MS * 0.6; // the phone holds the full time, and the network may bunch things up
    else { const stats = this.players.get(id)?.stats; if (stats) stats.presents++; }
    s.events.push([id, i, gain, chain]);
    s.moved = true;
    return { t: 'cut', points: run.points };
  },

  sliceTick() {
    const s = this.scene;
    if (!s.moved) return;
    this.onTick({ p: this.slicePoints(), e: s.events }, true);
    s.events = [];
    s.moved = false;
  },

  slicePoints() {
    return Object.fromEntries([...this.scene.runs].filter(([id]) => this.players.has(id)).map(([id, r]) => [id, r.points]));
  },

  sliceRoundEnd() {
    const s = this.scene;
    if (s.round < s.rounds) return this.go({ ...s, phase: 'roundend' }, pace(5000), () => this.sliceRound(s.round + 1, s.runs));
    const ranking = placed([...s.runs].filter(([id]) => this.players.has(id)).map(([id, r]) => ({ id, score: r.points, cuts: r.cuts, coal: r.coal, best: r.best })));
    if (!ranking.length) return this.lobby();
    for (const r of ranking) this.award(r.id, r.points);
    this.go({ type: 'slice', phase: 'results', ranking });
  },

  sliceView(viewer, base) {
    const s = this.scene;
    if (s.phase === 'results') return { ...base, ranking: s.ranking };
    const mine = s.runs.get(viewer);
    const view = { ...base, playing: !!mine, scores: this.slicePoints() };
    if (s.phase === 'play') Object.assign(view, { items: s.items, startAt: s.startAt, cut: mine ? [...mine.cut] : [] });
    return view;
  },
};
