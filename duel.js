// Quick Draw. A knockout tournament: tap when Santa appears, and not a moment before.
import { pace, pick, rand, shuffle } from './util.js';

const DECOYS = ['deer', 'snowman', 'tree', 'gift', 'gingerbread', 'bell'];
const TOO_FAST_MS = 100; // nobody reacts this quickly, so it was a guess
const TOP_SPEED_MS = 3000;

export const duel = {
  startDuel() {
    const ids = shuffle(this.online().map((p) => p.id));
    const size = 2 ** Math.ceil(Math.log2(ids.length));
    const slots = Array(size).fill(null);
    // One player in every match before any match gets two, so the byes spread out.
    ids.forEach((id, i) => { slots[i < size / 2 ? i * 2 : (i - size / 2) * 2 + 1] = id; });
    const bracket = [];
    for (let n = size / 2; n >= 1; n /= 2) bracket.push(Array.from({ length: n }, () => ({ a: null, b: null, sa: 0, sb: 0, winner: null })));
    bracket[0].forEach((match, i) => { match.a = slots[i * 2]; match.b = slots[i * 2 + 1]; });
    this.duelNext({ type: 'duel', bracket, need: ids.length <= 8 ? 2 : 1, wins: Object.fromEntries(ids.map((id) => [id, 0])), fastest: null });
  },

  /** Find the next match two people can actually play. Byes and walkovers settle themselves. */
  duelNext(s) {
    for (let r = 0; r < s.bracket.length; r++) {
      for (let m = 0; m < s.bracket[r].length; m++) {
        const match = s.bracket[r][m];
        if (match.winner) continue;
        const here = [match.a, match.b].filter((id) => this.players.get(id)?.connected);
        if (here.length === 2) {
          const last = r === s.bracket.length - 1;
          const round = last ? 'Final' : r === s.bracket.length - 2 ? 'Semi-final' : `Round ${r + 1}`;
          return this.go({ ...s, phase: 'ready', r, m, round, target: last ? 2 : s.need, first: true, bets: new Map(), duds: 0 }, pace(7000), () => this.duelWait());
        }
        match.winner = here[0] ?? match.a ?? match.b;
        this.duelAdvance(s, r, m);
      }
    }
    this.duelResults(s);
  },

  duelAdvance(s, r, m) {
    const next = s.bracket[r + 1]?.[Math.floor(m / 2)];
    if (next) next[m % 2 ? 'b' : 'a'] = s.bracket[r][m].winner;
  },

  duelWait() {
    // No end time goes out with this phase. It would tell a curious phone when Santa is coming.
    this.go({ ...this.scene, phase: 'wait', show: null, taps: {} });
    const steps = [];
    for (let i = Math.floor(rand(0, 3)); i > 0; i--) steps.push([rand(900, 2200), pick(DECOYS)], [650, null]);
    steps.push([rand(1300, 3200), 'santa']);
    const step = () => {
      const [ms, show] = steps.shift();
      this.timer = setTimeout(() => {
        if (show === 'santa') return this.go({ ...this.scene, phase: 'go', show }, TOP_SPEED_MS, () => this.duelJudge());
        this.scene.show = show;
        this.changed();
        step();
      }, pace(ms));
    };
    step();
  },

  /** The phone times itself from the moment it drew Santa, so a slow connection costs nothing. */
  duelTap(id, msg) {
    const s = this.scene;
    if (s.type !== 'duel' || !['wait', 'go'].includes(s.phase)) return;
    const match = s.bracket[s.r][s.m];
    if ((id !== match.a && id !== match.b) || id in s.taps) return;
    const other = id === match.a ? match.b : match.a;
    const ms = Math.round(Number(msg.ms));
    if (msg.early === true || s.phase === 'wait' || !(ms >= TOO_FAST_MS)) return this.duelPoint(other, { early: id });
    s.taps[id] = Math.min(ms, TOP_SPEED_MS);
    if (other in s.taps) return this.duelJudge();
    clearTimeout(this.timer); // the other phone may only be slow to report
    this.timer = setTimeout(() => this.duelJudge(), 900);
  },

  duelJudge() {
    const s = this.scene;
    const { a, b } = s.bracket[s.r][s.m];
    const [ta, tb] = [s.taps[a] ?? Infinity, s.taps[b] ?? Infinity];
    if (ta !== tb) return this.duelPoint(ta < tb ? a : b, {});
    s.duds++;
    if (s.duds >= 2) return this.duelPoint(pick([a, b]), { toss: true });
    this.go({ ...s, phase: 'ready', first: false, again: ta === Infinity ? 'Nobody moved' : 'Dead heat' }, pace(2500), () => this.duelWait());
  },

  duelPoint(winner, how) {
    const s = this.scene;
    const match = s.bracket[s.r][s.m];
    match[winner === match.a ? 'sa' : 'sb']++;
    const ms = s.taps[winner];
    if (ms && (!s.fastest || ms < s.fastest.ms)) s.fastest = { id: winner, ms };
    for (const [id, t] of Object.entries(s.taps)) {
      const stats = this.players.get(id)?.stats;
      if (stats && (!stats.fastest || t < stats.fastest)) stats.fastest = t;
    }
    const over = Math.max(match.sa, match.sb) >= s.target;
    const gains = {};
    if (over) {
      match.winner = winner;
      s.wins[winner]++;
      gains[winner] = this.award(winner, 100);
      for (const [id, bet] of s.bets) if (bet === winner) gains[id] = this.award(id, 25);
      this.duelAdvance(s, s.r, s.m);
    }
    const next = { ...s, phase: 'point', point: { winner, over, times: { ...s.taps }, ...how }, gains };
    this.go(next, pace(over ? 4200 : 3000), () => (over ? this.duelNext(this.scene) : this.go({ ...this.scene, phase: 'ready', first: false, again: null, duds: 0 }, pace(2200), () => this.duelWait())));
  },

  duelBet(id, target) {
    const s = this.scene;
    if (s.type !== 'duel' || s.phase !== 'ready' || !s.first) return;
    const { a, b } = s.bracket[s.r][s.m];
    if (id === a || id === b || (target !== a && target !== b)) return;
    s.bets.set(id, target);
    this.changed();
  },

  duelResults(s) {
    const champion = s.bracket.at(-1)[0].winner;
    if (!this.players.has(champion)) return this.lobby();
    this.award(champion, 300);
    const ranking = Object.entries(s.wins).filter(([id]) => this.players.has(id)).map(([id, wins]) => ({ id, wins })).sort((a, b) => (b.id === champion) - (a.id === champion) || b.wins - a.wins);
    this.go({ type: 'duel', phase: 'results', champion, ranking, bracket: s.bracket, fastest: s.fastest });
  },

  duelView(viewer, base) {
    const s = this.scene;
    const bracket = viewer === 'host' ? { bracket: s.bracket } : {};
    if (s.phase === 'results') return { ...base, ...bracket, champion: s.champion, ranking: s.ranking, fastest: s.fastest };
    const { a, b, sa, sb } = s.bracket[s.r][s.m];
    const view = { ...base, round: s.round, a, b, sa, sb, target: s.target, first: s.first, again: s.again ?? null, dueling: viewer === a || viewer === b, bet: s.bets.get(viewer) ?? null, bets: { a: [...s.bets.values()].filter((x) => x === a).length, b: [...s.bets.values()].filter((x) => x === b).length } };
    if (s.phase === 'ready') Object.assign(view, bracket);
    if (s.phase === 'wait' || s.phase === 'go') view.show = s.show;
    if (s.phase === 'point') Object.assign(view, { point: s.point, gains: s.gains });
    return view;
  },
};
