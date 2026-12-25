// Tug of War. Tap on the beat with your team. Steady beats fast, and mashing works against you.
import { pace, shuffle } from './util.js';

const PULLS_TO_WIN = 2;
const FIRST_GAP = 720; // ms between beats, getting shorter as the pull goes on
const LAST_GAP = 420;
const PULL_MS = 45_000;
const JUDGE_AFTER = 420; // wait this long for taps still on their way
const STEP = 7;

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

export const tug = {
  startTug() {
    const ids = shuffle(this.online().map((p) => p.id));
    this.tugPull(1, [
      { name: 'Team Naughty', ids: ids.filter((_, i) => i % 2 === 0), wins: 0 },
      { name: 'Team Nice', ids: ids.filter((_, i) => i % 2), wins: 0 },
    ], new Map());
  },

  tugPull(round, teams, records) {
    for (const p of this.online()) { // latecomers join the smaller side
      if (!teams.some((t) => t.ids.includes(p.id))) [...teams].sort((x, y) => x.ids.length - y.ids.length)[0].ids.push(p.id);
    }
    if (teams.some((t) => !this.tugHere(t).length)) return this.lobby();
    const beats = [0];
    for (let gap = FIRST_GAP; beats.at(-1) < PULL_MS; gap = Math.max(LAST_GAP, gap * 0.985)) beats.push(Math.round(beats.at(-1) + gap));
    this.go({ type: 'tug', phase: 'countdown', round, teams, records, beats, rope: 0, next: 0, taps: new Map() }, pace(5000), () => {
      this.go({ ...this.scene, phase: 'pull', startAt: Date.now() + 1500 });
      this.ticker = setInterval(() => this.tugTick(), 60);
    });
  },

  tugHere(team) {
    return team.ids.filter((id) => this.players.get(id)?.connected);
  },

  /** off is how far from beat k the phone was, in ms. */
  tugTap(id, k, off) {
    const s = this.scene;
    if (s.type !== 'tug' || s.phase !== 'pull' || !s.teams.some((t) => t.ids.includes(id))) return;
    if (!Number.isInteger(k) || !Number.isFinite(off) || Math.abs(off) > 400 || k < s.next || k > s.next + 3 || k >= s.beats.length) return;
    const record = s.records.get(id) ?? { offs: [], sum: 0, count: 0 };
    s.records.set(id, record);
    const beat = s.taps.get(k) ?? new Map();
    s.taps.set(k, beat);
    if (beat.has(id)) {
      beat.set(id, -0.4);
      return { t: 'beat', word: 'One tap a beat', good: false };
    }
    // A TV with slow sound makes a whole room tap late. Score how steady people are, not the lag.
    const bias = record.offs.length >= 3 ? Math.max(-140, Math.min(140, median(record.offs))) : 0;
    record.offs = [...record.offs, off].slice(-7);
    const miss = Math.abs(off - bias);
    const quality = miss < 45 ? 1 : miss < 85 ? 0.75 : miss < 140 ? 0.4 : 0.1;
    beat.set(id, quality);
    return { t: 'beat', word: quality === 1 ? 'Perfect' : quality === 0.75 ? 'Good' : off > bias ? 'Late' : 'Early', good: quality >= 0.75 };
  },

  tugTick() {
    const s = this.scene;
    const now = Date.now();
    const heave = [false, false];
    let moved = false;
    while (s.next < s.beats.length && now > s.startAt + s.beats[s.next] + JUDGE_AFTER) {
      const beat = s.taps.get(s.next) ?? new Map();
      const power = s.teams.map((team, side) => {
        const here = this.tugHere(team);
        if (!here.length) return 0;
        const marks = here.map((id) => beat.get(id) ?? 0);
        here.forEach((id, i) => {
          const record = s.records.get(id) ?? { offs: [], sum: 0, count: 0 };
          record.sum += Math.max(0, marks[i]);
          record.count++;
          s.records.set(id, record);
        });
        heave[side] = marks.every((q) => q >= 0.75);
        return (marks.reduce((a, b) => a + b, 0) / here.length) * (heave[side] ? 1.4 : 1); // an average, so a bigger team has no edge
      });
      s.rope = Math.max(-100, Math.min(100, s.rope + (power[1] - power[0]) * STEP));
      s.taps.delete(s.next);
      s.next++;
      moved = true;
    }
    if (moved) this.onTick({ rope: Math.round(s.rope), heave }, true);
    const empty = s.teams.findIndex((t) => !this.tugHere(t).length);
    if (empty >= 0) return this.tugWon(1 - empty);
    if (Math.abs(s.rope) >= 100 || s.next >= s.beats.length) this.tugWon(s.rope === 0 ? Math.round(Math.random()) : s.rope > 0 ? 1 : 0);
  },

  tugWon(side) {
    const s = this.scene;
    const team = s.teams[side];
    team.wins++;
    const gains = {};
    for (const id of team.ids) if (this.players.has(id)) gains[id] = this.award(id, 100);
    this.go({ ...s, phase: 'pullend', side, gains }, pace(5000), () => (team.wins >= PULLS_TO_WIN ? this.tugResults(side) : this.tugPull(s.round + 1, s.teams, s.records)));
  },

  tugResults(side) {
    const s = this.scene;
    const gains = {};
    const gain = (id, points) => { gains[id] = (gains[id] ?? 0) + this.award(id, points); };
    for (const id of s.teams[side].ids) if (this.players.has(id)) gain(id, 200);
    const rhythm = [...s.records].filter(([id, r]) => this.players.has(id) && r.count >= 5).map(([id, r]) => ({ id, percent: Math.round((r.sum / r.count) * 100) })).sort((a, b) => b.percent - a.percent);
    if (rhythm[0]?.percent) gain(rhythm[0].id, 100);
    this.go({ type: 'tug', phase: 'results', side, teams: s.teams, rhythm, gains });
  },

  tugView(viewer, base) {
    const s = this.scene;
    const teams = s.teams.map((t) => ({ name: t.name, wins: t.wins, ids: t.ids.filter((id) => this.players.has(id)) }));
    const mine = s.teams.findIndex((t) => t.ids.includes(viewer));
    const view = { ...base, teams, mine: mine < 0 ? null : mine };
    if (s.phase === 'results') return { ...view, side: s.side, rhythm: s.rhythm, gains: s.gains };
    if (s.phase === 'pullend') return { ...view, rope: s.rope, side: s.side, gains: s.gains };
    return { ...view, rope: Math.round(s.rope), beats: s.beats, startAt: s.startAt ?? null };
  },
};
