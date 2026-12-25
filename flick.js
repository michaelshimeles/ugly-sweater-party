// Snowball Flick. Phones flick, the big screen is the shooting gallery, and the first ball to land gets the target.
import { pace, placed, rand, shuffle } from './util.js';
import { FIELD, PRIZE, middleOf, targetX, throwFrom } from './public/flight.js';

const ROUNDS = 3;
const ROUND_MS = pace(30_000);
const LANDING_MS = 1000; // time for the last balls to come down
const TICK_MS = 33;
const RELOAD_MS = 350;
const KINDS = ['snowman', 'gingerbread', 'bell'];
const ASPECT = { snowman: 1, gingerbread: 1, bell: 1, runner: 1.5, santa: 0.82 };
const MOVING = [0.35, 0.65, 0.85];
const SPEED = [[80, 140], [110, 190], [150, 260]];

export const flick = {
  startFlick() {
    this.flickRound(1, new Map());
  },

  flickRound(round, runs) {
    const here = this.online();
    if (here.length < 2) return this.lobby();
    for (const p of here) if (!runs.has(p.id)) runs.set(p.id, { points: 0, hits: 0, throws: 0, santa: 0 });
    // Everyone gets their own spot along the bottom, and a new one each round.
    const ids = shuffle([...runs.keys()].filter((id) => this.players.has(id)));
    const gap = Math.min(200, 1400 / Math.max(1, ids.length - 1));
    const spots = new Map(ids.map((id, i) => [id, Math.round(FIELD.w / 2 + (i - (ids.length - 1) / 2) * gap)]));
    for (const run of runs.values()) run.threwAt = -RELOAD_MS;
    this.go({ type: 'flick', phase: 'countdown', round, rounds: ROUNDS, runs, spots, targets: [], balls: [], events: [], made: 0 }, pace(5000), () => {
      this.go({ ...this.scene, phase: 'play', startAt: Date.now(), spawnAt: 0, runnerAt: rand(4000, 8000), sentAt: 0, moved: true }, ROUND_MS + LANDING_MS, () => this.flickRoundEnd());
      this.flickTick();
      this.ticker = setInterval(() => this.flickTick(), TICK_MS);
    });
  },

  flickSpawn(t, kind = null) {
    const s = this.scene;
    const { round } = s;
    const roll = Math.random();
    const row = kind === 'runner' ? 2 : roll < 0.4 ? 0 : roll < 0.76 ? 1 : 2;
    const { scale } = FIELD.rows[row];
    kind ??= row < 2 && Math.random() < 0.2 && !s.targets.some(([, k]) => k === 'santa') ? 'santa' : KINDS[row];
    const add = (from, to, ms) => { s.targets.push([++s.made, kind, row, Math.round(from), Math.round(to), Math.round(t), Math.round(ms)]); s.moved = true; };
    const edge = Math.random() < 0.5 ? [-90, FIELD.w + 90] : [FIELD.w + 90, -90];
    if (kind === 'runner') return add(...edge, 4600 - round * 300);
    if (Math.random() < MOVING[round - 1]) return add(...edge, ((FIELD.w + 180) / (rand(...SPEED[round - 1]) * (0.5 + scale / 2))) * 1000);
    for (let tries = 0; tries < 12; tries++) {
      const x = rand(130, FIELD.w - 130);
      if (s.targets.some((g) => g[2] === row && Math.abs(targetX(g, t) - x) < 180 * scale)) continue;
      return add(x, x, rand(5200, 7600) - round * 700);
    }
  },

  /** across and up are how fast the thumb was going, in px a second. */
  flickThrow(id, across, up) {
    const s = this.scene;
    const run = s.type === 'flick' && s.phase === 'play' && s.runs.get(id);
    if (!run || !s.spots.has(id) || !Number.isFinite(across) || !Number.isFinite(up) || up <= 0 || up < Math.abs(across) * 0.35) return;
    const t = Date.now() - s.startAt;
    if (t > ROUND_MS || t - run.threwAt < RELOAD_MS * 0.7) return; // some slack for a bumpy network
    run.threwAt = t;
    run.throws++;
    const from = s.spots.get(id);
    const ball = { n: run.throws, by: id, from, at: t, ...throwFrom(from, across, up) };
    // A thumb on glass is not a pitching arm, so close throws drift toward what they were meant for.
    const lands = t + ball.ms;
    const meant = s.targets.filter((g) => g[1] !== 'santa' && lands < g[5] + g[6])
      .map((g) => ({ x: targetX(g, lands), y: middleOf(g[2]) })).map((g) => ({ ...g, off: Math.hypot(g.x - ball.x, g.y - ball.y) }))
      .filter((g) => g.off < 125).sort((a, b) => a.off - b.off)[0];
    if (meant) { ball.x += (meant.x - ball.x) * 0.5; ball.y += (meant.y - ball.y) * 0.5; }
    s.balls.push(ball);
    s.moved = true;
  },

  flickLand(ball) {
    const s = this.scene;
    const at = ball.at + ball.ms;
    const run = s.runs.get(ball.by);
    const struck = s.targets.filter((g) => at >= g[5] && at <= g[5] + g[6]).map((g) => {
      const { size, scale } = FIELD.rows[g[2]];
      const reach = 24 * scale;
      return { g, off: Math.hypot((targetX(g, at) - ball.x) / (size * ASPECT[g[1]] * 0.45 + reach), (middleOf(g[2]) - ball.y) / (size * 0.5 + reach)) };
    }).filter(({ off }) => off <= 1).sort((a, b) => a.off - b.off)[0]?.g;
    let gain = 0;
    if (struck) {
      const kind = struck[1];
      const before = run.points;
      run.points = Math.max(0, run.points + PRIZE[kind]);
      gain = run.points - before;
      s.targets = s.targets.filter((g) => g !== struck);
      s.spawnAt = Math.max(s.spawnAt, at + 350);
      if (kind === 'santa') run.santa++;
      else { run.hits++; const stats = this.players.get(ball.by)?.stats; if (stats) stats.flicks++; }
    }
    s.events.push([Math.round(at), struck?.[0] ?? 0, Math.round(ball.x), Math.round(ball.y), ball.by, gain]);
    s.moved = true;
    this.onTell(ball.by, { t: 'landed', kind: struck?.[1] ?? null, gain, scores: this.flickScores(), power: +ball.p.toFixed(2) });
  },

  flickTick() {
    const s = this.scene;
    const t = Date.now() - s.startAt;
    const down = s.balls.filter((b) => b.at + b.ms <= t).sort((a, b) => a.at + a.ms - b.at - b.ms);
    s.balls = s.balls.filter((b) => b.at + b.ms > t);
    for (const ball of down) this.flickLand(ball);
    s.targets = s.targets.filter((g) => t < g[5] + g[6]);
    if (t < ROUND_MS - 600) {
      const want = Math.min(10, 4 + Math.ceil(s.spots.size / 2));
      if (t > s.runnerAt) { this.flickSpawn(t, 'runner'); s.runnerAt = t + rand(7000, 11_000); }
      if (t >= s.spawnAt && s.targets.length < want) { this.flickSpawn(t); s.spawnAt = t + 160; }
    }
    if (!s.moved && t - s.sentAt < 500) return;
    this.onTick(this.flickState(), false);
    Object.assign(s, { events: [], moved: false, sentAt: t });
  },

  flickState() {
    const s = this.scene;
    return {
      g: s.targets,
      b: s.balls.map((b) => [`${b.by}${b.n}`, b.by, b.from, Math.round(b.x), Math.round(b.y), b.at, b.ms]),
      e: s.events,
      p: this.flickScores(),
    };
  },

  flickScores() {
    const { spots, runs } = this.scene;
    return Object.fromEntries([...spots.keys()].filter((id) => this.players.has(id)).map((id) => [id, runs.get(id).points]));
  },

  flickRoundEnd() {
    const s = this.scene;
    const next = { ...s, phase: 'roundend', targets: [], balls: [], events: [] };
    if (s.round < s.rounds) return this.go(next, pace(5000), () => this.flickRound(s.round + 1, s.runs));
    const ranking = placed([...s.runs].filter(([id]) => this.players.has(id)).map(([id, r]) => ({ id, score: r.points, hits: r.hits, throws: r.throws, santa: r.santa })));
    if (!ranking.length) return this.lobby();
    for (const r of ranking) this.award(r.id, r.points);
    this.go({ type: 'flick', phase: 'results', ranking });
  },

  flickView(viewer, base) {
    const s = this.scene;
    if (s.phase === 'results') return { ...base, ranking: s.ranking };
    const here = [...s.spots].filter(([id]) => this.players.has(id));
    const view = { ...base, playing: s.spots.has(viewer), scores: this.flickScores(), startAt: s.startAt ?? null, stopAt: s.phase === 'play' ? s.startAt + ROUND_MS : null };
    if (viewer === 'host') Object.assign(view, { spots: Object.fromEntries(here), state: this.flickState() });
    return view;
  },
};
