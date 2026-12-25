// Snowball Fight. The server runs the arena, the big screen draws it, and phones are controllers.
import { pace, pick, shuffle } from './util.js';

export const ARENA = { w: 1600, h: 900, trees: [[430, 270], [1170, 270], [430, 630], [1170, 630], [800, 450]], treeSize: 46, size: 34, drop: 80 };
const ROUNDS = 3;
const LIVES = 3;
const TICK_MS = 33;
const RUN = 340; // units a second
const BALL = 980;
const RANGE = 950;
const RELOAD_MS = 450;
const DROP_RELOAD_MS = 3500;
const SAFE_MS = 900; // after a hit
const COLD_MS = 1500; // outside the safe area, a life lasts this long
const STORM_MS = pace(60_000); // until the storm covers everything, so a round always ends
const PLACES = [300, 150, 75];

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));

export const snow = {
  startSnow() {
    this.snowRound(1, new Map());
  },

  snowRound(round, totals) {
    const ids = shuffle(this.online().map((p) => p.id));
    if (ids.length < 2) return this.lobby();
    const fighters = new Map(ids.map((id, i) => {
      const angle = (i / ids.length) * 2 * Math.PI + 0.3;
      return [id, { x: ARENA.w / 2 + Math.cos(angle) * 640, y: ARENA.h / 2 + Math.sin(angle) * 340, dx: 0, dy: 0, fx: -Math.cos(angle), fy: -Math.sin(angle), lives: LIVES, firing: false, queued: false, hurtAt: 0, threwAt: 0, coldAt: 0, goneAt: 0, hits: 0 }];
    }));
    this.go({ type: 'snow', phase: 'countdown', round, rounds: ROUNDS, fighters, balls: [], drops: [], events: [], out: [], totals }, pace(4000), () => {
      const now = Date.now();
      this.go({ ...this.scene, phase: 'play', startedAt: now, tickAt: now });
      this.ticker = setInterval(() => this.snowTick(), TICK_MS);
    });
  },

  snowMove(id, x, y) {
    const f = this.scene.type === 'snow' && this.scene.fighters.get(id);
    if (!f || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const length = Math.hypot(x, y);
    const scale = length > 1 ? 1 / length : 1;
    f.dx = x * scale;
    f.dy = y * scale;
    if (length > 0.2) { f.fx = x / length; f.fy = y / length; }
  },

  /** Held down, it keeps throwing. A quick tap always gets its one throw, even in the middle of a reload. */
  snowFire(id, on) {
    const f = this.scene.type === 'snow' && this.scene.fighters.get(id);
    if (!f) return;
    f.firing = on === true;
    if (f.firing) this.snowThrow(id);
  },

  snowThrow(id, tapped = true) {
    const s = this.scene;
    const f = s.type === 'snow' && s.phase === 'play' && s.fighters.get(id);
    const now = Date.now();
    if (!f) return;
    if (now - f.threwAt < (f.lives ? RELOAD_MS : DROP_RELOAD_MS)) {
      if (tapped) f.queued = true; // save it for the moment the reload is over
      return;
    }
    f.queued = false;
    const others = [...s.fighters].filter(([other, o]) => other !== id && o.lives > 0).map(([, o]) => o);
    if (!others.length) return;
    f.threwAt = now;
    if (!f.lives) { // knocked out, so drop a big one from above
      const target = pick(others);
      s.drops.push({ x: target.x, y: target.y, by: id, at: now + 1100 });
      return;
    }
    // Help the aim a little: a thumb on glass is not a mouse.
    let aim = [f.fx, f.fy];
    let best = Infinity;
    for (const o of others) {
      const away = Math.hypot(o.x - f.x, o.y - f.y) || 1;
      const lead = away / BALL;
      const [tx, ty] = [o.x + o.dx * RUN * lead - f.x, o.y + o.dy * RUN * lead - f.y];
      const length = Math.hypot(tx, ty) || 1;
      const off = Math.acos(clamp((tx * f.fx + ty * f.fy) / length, -1, 1));
      const score = off + away / 4000;
      if (off < 0.7 && away < RANGE && score < best) { best = score; aim = [tx / length, ty / length]; }
    }
    s.balls.push({ by: id, x: f.x + aim[0] * 30, y: f.y + aim[1] * 30, vx: aim[0] * BALL, vy: aim[1] * BALL, left: RANGE });
  },

  snowHurt(id, by) {
    const s = this.scene;
    const f = s.fighters.get(id);
    f.lives--;
    f.hurtAt = Date.now();
    s.events.push(['hit', Math.round(f.x), Math.round(f.y)]);
    const thrower = by && by !== id && s.fighters.get(by);
    if (thrower) {
      thrower.hits++;
      const stats = this.players.get(by)?.stats;
      if (stats) stats.snowballs++;
    }
    if (f.lives <= 0) this.snowOut(id);
    this.changed();
  },

  snowOut(id) {
    const f = this.scene.fighters.get(id);
    f.lives = 0;
    f.dx = f.dy = 0;
    f.queued = false;
    f.threwAt = Date.now();
    this.scene.out.push(id);
  },

  snowTick() {
    const s = this.scene;
    const now = Date.now();
    const dt = Math.min(0.1, (now - s.tickAt) / 1000);
    s.tickAt = now;
    const left = 1 - clamp((now - s.startedAt - STORM_MS * 0.15) / (STORM_MS * 0.85), 0, 1);
    const [safeX, safeY] = [(ARENA.w / 2) * left, (ARENA.h / 2) * left];
    const standing = () => [...s.fighters].filter(([, f]) => f.lives > 0);

    for (const [id, f] of standing()) {
      const player = this.players.get(id);
      if (!player?.connected) {
        f.goneAt ||= now;
        f.dx = f.dy = 0;
        if (!player || now - f.goneAt > 4000) { this.snowOut(id); this.changed(); continue; }
      } else f.goneAt = 0;
      f.x = clamp(f.x + f.dx * RUN * dt, ARENA.size, ARENA.w - ARENA.size);
      f.y = clamp(f.y + f.dy * RUN * dt, ARENA.size, ARENA.h - ARENA.size);
      for (const [tx, ty] of ARENA.trees) {
        const gap = Math.hypot(f.x - tx, f.y - ty);
        const need = ARENA.size * 0.7 + ARENA.treeSize;
        if (gap < need) {
          f.x = tx + ((f.x - tx) / (gap || 1)) * need;
          f.y = ty + ((f.y - ty || 0.01) / (gap || 1)) * need;
        }
      }
      if (Math.abs(f.x - ARENA.w / 2) <= safeX && Math.abs(f.y - ARENA.h / 2) <= safeY) f.coldAt = 0;
      else if (!f.coldAt) f.coldAt = now;
      else if (now - f.coldAt > COLD_MS) { f.coldAt = now; this.snowHurt(id, null); }
    }

    for (const [id, f] of s.fighters) {
      if (!this.players.get(id)?.connected) f.firing = f.queued = false;
      if (f.firing || f.queued) this.snowThrow(id, false);
    }

    s.balls = s.balls.filter((ball) => {
      const step = BALL * dt;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.left -= step;
      if (ball.left < 0 || ball.x < 0 || ball.y < 0 || ball.x > ARENA.w || ball.y > ARENA.h) return false;
      if (ARENA.trees.some(([tx, ty]) => Math.hypot(ball.x - tx, ball.y - ty) < ARENA.treeSize)) { s.events.push(['puff', Math.round(ball.x), Math.round(ball.y)]); return false; }
      const struck = standing().find(([id, f]) => id !== ball.by && now - f.hurtAt > SAFE_MS && Math.hypot(f.x - ball.x, f.y - ball.y) < ARENA.size + 13);
      if (struck) this.snowHurt(struck[0], ball.by);
      return !struck;
    });
    s.drops = s.drops.filter((drop) => {
      if (now < drop.at) return true;
      s.events.push(['boom', Math.round(drop.x), Math.round(drop.y)]);
      for (const [id, f] of standing()) if (now - f.hurtAt > SAFE_MS && Math.hypot(f.x - drop.x, f.y - drop.y) < ARENA.drop) this.snowHurt(id, drop.by);
      return false;
    });

    this.onTick(this.snowState([safeX, safeY]), false);
    s.events = [];
    if (standing().length < 2) this.snowRoundEnd();
  },

  snowState(safe = [ARENA.w / 2, ARENA.h / 2]) {
    const s = this.scene;
    const now = Date.now();
    return {
      f: Object.fromEntries([...s.fighters].map(([id, f]) => [id, [Math.round(f.x), Math.round(f.y), +f.fx.toFixed(2), +f.fy.toFixed(2), f.lives, now - f.hurtAt < SAFE_MS ? 1 : 0, f.coldAt ? 1 : 0]])),
      b: s.balls.map((b) => [Math.round(b.x), Math.round(b.y), Math.round(b.vx), Math.round(b.vy)]),
      d: s.drops.map((d) => [Math.round(d.x), Math.round(d.y), d.at - now]),
      z: safe.map(Math.round),
      e: s.events,
    };
  },

  snowRoundEnd() {
    const s = this.scene;
    const winner = [...s.fighters].find(([, f]) => f.lives > 0)?.[0];
    const order = [...(winner ? [winner] : []), ...[...s.out].reverse()].filter((id) => this.players.has(id));
    const gains = {};
    order.forEach((id, i) => {
      gains[id] = (PLACES[i] ?? 0) + s.fighters.get(id).hits * 25;
      this.award(id, gains[id]);
      const total = s.totals.get(id) ?? { points: 0, hits: 0, wins: 0 };
      s.totals.set(id, { points: total.points + gains[id], hits: total.hits + s.fighters.get(id).hits, wins: total.wins + (i === 0 ? 1 : 0) });
    });
    const next = { ...s, phase: 'roundend', order, gains };
    if (s.round < s.rounds) return this.go(next, pace(5000), () => this.snowRound(s.round + 1, s.totals));
    const ranking = [...s.totals].filter(([id]) => this.players.has(id)).map(([id, t]) => ({ id, ...t })).sort((a, b) => b.points - a.points);
    if (!ranking.length) return this.lobby();
    this.go(next, pace(4000), () => this.go({ type: 'snow', phase: 'results', ranking }));
  },

  snowView(viewer, base) {
    const s = this.scene;
    if (s.phase === 'results') return { ...base, ranking: s.ranking };
    const mine = s.fighters.get(viewer);
    const view = { ...base, playing: !!mine, lives: mine?.lives ?? 0, standing: [...s.fighters.values()].filter((f) => f.lives > 0).length };
    if (viewer === 'host') Object.assign(view, { arena: ARENA, state: this.snowState(), fighters: [...s.fighters.keys()] });
    if (s.phase === 'roundend') Object.assign(view, { order: s.order, gains: s.gains });
    return view;
  },
};
