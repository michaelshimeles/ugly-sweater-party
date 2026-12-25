// Big-screen views for the two swiping games.
import { html, useState, useEffect, useRef } from '/vendor/preact.js';
import { knitCanvas, knitField } from '/knit.js';
import { serverNow, Timer, Knit, Person, byId, list } from '/shared.js';
import { live, Count } from '/arena-tv.js';
import { flyPresents } from '/presents.js';
import { FIELD, targetX } from '/flight.js';
import { sfx } from '/sound.js';

const leaders = (scores) => { const top = Math.max(0, ...Object.values(scores)); return top ? Object.keys(scores).filter((id) => scores[id] === top) : []; };
const inFront = (scores, who) => { const ids = leaders(scores); return !ids.length ? 'Nobody has a point yet' : ids.length > 3 ? `${ids.length} people share the lead` : `${list(ids.map((id) => who(id).name))} ${ids.length > 1 ? 'are' : 'is'} in front`; };

function Results({ view, icon, title, line, small }) {
  const who = byId(view);
  const { ranking } = view.scene;
  const best = ranking.filter((r) => r.place === 1 && r.score);
  useEffect(() => sfx.reveal(), []);
  return html`<main class="split"><div class="shout"><${Knit} name=${best.length === 1 ? who(best[0].id).motif : icon} color="#F7ECD6" cls="hero" /><h1>${!best.length ? 'Nobody scored' : best.length > 1 ? `${list(best.slice(0, 3).map((r) => who(r.id).name))} tie` : title(who(best[0].id).name)}</h1><p>${best.length ? line(best[0]) : 'Better luck next time.'}</p></div>
    <section class="patch"><ol class=${`ranking ${ranking.length > 12 ? 'many' : ''}`}>${ranking.map((r) => html`<li key=${r.id} style=${`counter-set:r ${r.place}`}><${Person} p=${who(r.id)} /><small>${small(r)}</small><b>+${r.points}</b></li>`)}</ol></section></main>`;
}

// ---- Present Slice ----

export function Slice({ view }) {
  const s = view.scene;
  const who = byId(view);
  const canvas = useRef();
  const [scores, setScores] = useState(s.scores);
  const [iced, setIced] = useState({});
  useEffect(() => { setScores(s.scores); }, [view.sceneId]);
  useEffect(() => {
    if (s.phase === 'roundend') sfx.reveal();
    if (s.phase !== 'play') return;
    sfx.go();
    const world = { items: s.items, cut: new Set(), time: () => serverNow() - s.startAt };
    const show = flyPresents(canvas.current, world, 2);
    let quietUntil = 0;
    live.tick = (tick) => {
      setScores(tick.p);
      const burnt = tick.e.filter(([, , gain, chain]) => gain <= 0 && !chain);
      if (burnt.length) { sfx.coal(); setIced((was) => ({ ...was, ...Object.fromEntries(burnt.map(([id]) => [id, performance.now()])) })); }
      else if (performance.now() > quietUntil) { sfx.cut(); quietUntil = performance.now() + 90; }
      for (const [id, i, , chain] of tick.e) { // the first cut splits it on the TV, in that person's color
        if (world.cut.has(i)) continue;
        world.cut.add(i);
        const p = show.spot(i);
        if (p.p < 1) show.burst(i, Math.random() * 3, chain >= 3 ? `${who(id).name} x${chain}` : who(id).name, who(id).color);
      }
    };
    return () => { live.tick = () => {}; show.stop(); };
  }, [s.phase, s.round]);
  // Bars move at once. Places change once a second, or a big crowd turns into a blur.
  const [order, setOrder] = useState([]);
  const latest = useRef();
  latest.current = Object.entries(scores).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  useEffect(() => {
    const sort = () => setOrder((was) => (was.join() === latest.current.join() ? was : latest.current));
    sort();
    const id = setInterval(sort, 1000);
    return () => clearInterval(id);
  }, [view.sceneId]);
  const ranks = new Map((order.length === latest.current.length ? order : latest.current).map((id, i) => [id, i]));
  const top = Math.max(12, ...Object.values(scores));
  const cols = ranks.size > 12 ? 2 : 1;
  const rows = Math.max(cols === 1 ? 6 : 1, Math.ceil(ranks.size / cols));
  const title = s.phase === 'countdown' ? (s.round === 1 ? 'Blades ready' : 'Faster this time') : s.phase === 'roundend' ? inFront(scores, who) : 'Dodge the coal';
  return html`<main class="slice"><div class="flight">${s.phase === 'play' ? html`<canvas ref=${canvas} key=${s.round}></canvas>` : html`<${Knit} name="sliced" color="#F7ECD6" />`}</div>
    <section><header><p class="kicker">Round ${s.round} of ${s.rounds}</p><h1>${title}</h1></header>
      <ul class=${`blades ${cols > 1 ? 'two' : ''}`} style=${`--rows:${rows}`}>${Object.keys(scores).map((id) => html`<li key=${id} class=${performance.now() - (iced[id] ?? -9999) < 900 ? 'iced' : ''} style=${`transform:translate(${Math.floor(ranks.get(id) / rows) * 100}%, ${(ranks.get(id) % rows) * 100}%)`}>
        <${Person} p=${who(id)} /><span class="bar"><i style=${`transform:translateX(${(scores[id] / top - 1) * 100}%);background:${who(id).color}`}></i></span><b>${scores[id]}</b></li>`)}</ul></section>
    ${s.phase !== 'roundend' && html`<${Timer} endsAt=${s.endsAt} />`}</main>`;
}

export const SliceResults = ({ view }) => html`<${Results} view=${view} icon="sliced" title=${(name) => `${name} has the sharpest blade`}
  line=${(r) => `${r.cuts} presents sliced${r.best >= 3 ? `, ${r.best} of them in one swipe` : ''}.`} small=${(r) => `${r.score} ${r.score === 1 ? 'point' : 'points'}${r.coal ? `, ${r.coal} coal` : ''}`} />`;

// ---- Snowball Flick ----

const LOOK = { snowman: ['snowman', '#2C6E8F'], gingerbread: ['gingerbread', '#9C5A2B'], bell: ['bell', '#E0475A'], santa: ['santa', '#D8263C'], runner: ['runA', '#E8B23A'], runner2: ['runB', '#E8B23A'] };
const HILLS = [['#8FB6C9', '#5F8AA0'], ['#B0CEDB', '#7FA8BA'], ['#D3E5ED', '#9DBFCD']]; // far, middle, near

function drawGallery(canvas, world) {
  const ctx = canvas.getContext('2d');
  const { w: W, h: H, rows } = FIELD;
  let scale; let hills; let sky; let sprites; let badges;
  const crest = (row, x) => rows[row].foot - 12 + Math.sin(x / (150 + row * 40) + row * 2) * 11 * rows[row].scale;
  const measure = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    scale = Math.min(canvas.width / W, canvas.height / H);
    const layer = (paint) => { const c = document.createElement('canvas'); c.width = Math.max(1, W * scale); c.height = Math.max(1, H * scale); const g = c.getContext('2d'); paint(g); return c; };
    sky = layer((g) => {
      g.fillStyle = g.createPattern(knitField('#1B4354', Math.max(6, Math.round(22 * scale))), 'repeat');
      g.fillRect(0, 0, g.canvas.width, g.canvas.height);
      g.fillStyle = '#ffffffb0';
      for (let i = 0; i < 60; i++) { g.beginPath(); g.arc(((i * 397) % W) * scale, ((i * 211) % 330) * scale, (1.5 + (i % 3)) * scale, 0, 7); g.fill(); }
    });
    hills = [2, 1, 0].map((row, n) => layer((g) => {
      g.beginPath();
      g.moveTo(0, H * scale);
      for (let x = 0; x <= W; x += 16) g.lineTo(x * scale, crest(row, x) * scale);
      g.lineTo(W * scale, H * scale);
      g.fillStyle = g.createPattern(knitField(HILLS[n][0], Math.max(6, Math.round((16 + n * 6) * scale))), 'repeat');
      g.fill();
      g.lineWidth = 5 * scale; g.strokeStyle = '#ffffffc0'; g.stroke();
      g.fillStyle = HILLS[n][1]; g.font = `400 ${(30 + n * 8) * scale}px Display, sans-serif`; g.textAlign = 'left';
      g.fillText(`+${3 - n}`, 22 * scale, (rows[row].foot + 44 + n * 12) * scale);
    }));
    sprites = new Map();
    for (const row of [0, 1, 2]) for (const [kind, [chart, color]] of Object.entries(LOOK)) sprites.set(`${kind}${row}`, knitCanvas(chart, color, Math.max(1, (rows[row].size * scale) / (kind === 'santa' ? 16 : kind.startsWith('runner') ? 12 : 11))));
    badges = new Map();
  };
  const watcher = new ResizeObserver(measure);
  watcher.observe(canvas);
  measure();
  const targets = new Map(); // what this screen believes is standing
  const gone = new Set();
  const waiting = []; // landings that have been called but have not happened yet on this clock
  const falling = [];
  const bits = [];
  const words = [];
  const hops = new Map();
  let balls = [];
  world.take = (tick) => {
    for (const g of tick.g) if (!gone.has(g[0])) targets.set(g[0], g);
    waiting.push(...tick.e);
    const alive = new Set([...tick.g.map((g) => g[0]), ...waiting.map((e) => e[1])]);
    for (const id of targets.keys()) if (!alive.has(id)) targets.delete(id);
    const seen = new Set(balls.map((b) => b[0]));
    balls = [...balls, ...tick.b.filter((b) => !seen.has(b[0]))];
  };
  const stand = (g, t) => { // popping up from behind the hill, and ducking again
    const [, kind, row, from, to, at, ms] = g;
    const { foot, size } = rows[row];
    const up = from === to ? Math.min(1, (t - at) / 220, (at + ms - t) / 220) : 1;
    const sprite = sprites.get(`${kind === 'runner' && Math.floor(t / 110) % 2 ? 'runner2' : kind}${row}`);
    const width = (size * sprite.width) / sprite.height;
    return { x: targetX(g, t), y: foot - size / 2 + size * (1 - Math.max(0, up)), size, width, sprite, flip: to < from, sway: from === to ? 0 : Math.sin(t / 160 + g[0]) * 0.07 };
  };
  const stamp = ({ x, y, size, width, sprite, flip, sway }, turn = 0) => {
    ctx.save(); ctx.translate(x, y); ctx.rotate(sway + turn); if (flip) ctx.scale(-1, 1);
    ctx.drawImage(sprite, -width / 2, -size / 2, width, size); ctx.restore();
  };
  const land = ([, id, x, y, by, gain], t) => {
    const g = targets.get(id);
    const p = world.who(by);
    const good = g && g[1] !== 'santa';
    if (g) { gone.add(id); targets.delete(id); falling.push({ ...stand(g, t), vx: (Math.random() - 0.5) * 200, vy: -260, turn: 0, life: 1, row: g[2] }); }
    for (let i = 0; i < (g ? 20 : 9); i++) { const a = Math.random() * 7; const v = (g ? 330 : 190) * (0.3 + Math.random()); bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90, life: 1, color: i % 4 ? '#fff' : p.color }); }
    if (g) { words.push({ text: good ? `+${gain}` : 'Not Santa', x, y: y - 40, color: good ? p.color : '#D8263C', life: 1 }); hops.set(by, performance.now()); }
    (good ? () => sfx.ding(gain) : g ? sfx.freeze : sfx.splat)();
  };
  let frame;
  let last = performance.now();
  const draw = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = world.time();
    for (let i = waiting.length - 1; i >= 0; i--) if (waiting[i][0] <= t) land(waiting.splice(i, 1)[0], t);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate((canvas.width - W * scale) / 2, (canvas.height - H * scale) / 2);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(0, 0, W * scale, H * scale, 18 * scale); ctx.clip();
    ctx.drawImage(sky, 0, 0);
    for (const row of [2, 1, 0]) {
      ctx.save(); ctx.scale(scale, scale);
      for (const g of targets.values()) if (g[2] === row && t >= g[5] && t <= g[5] + g[6]) stamp(stand(g, t));
      for (const it of falling) if (it.row === row) { ctx.globalAlpha = Math.min(1, it.life * 2); stamp(it, it.turn); ctx.globalAlpha = 1; }
      ctx.restore();
      ctx.drawImage(hills[2 - row], 0, 0);
    }
    ctx.scale(scale, scale);
    const fade = (all, rate, each) => { for (let i = all.length - 1; i >= 0; i--) { const it = all[i]; it.life -= dt * rate; if (it.life <= 0) all.splice(i, 1); else each(it); } };
    fade(falling, 1.7, (it) => { it.vy += 900 * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.turn += dt * 5 * Math.sign(it.vx); });
    const spots = Object.entries(world.spots);
    const gap = spots.length > 1 ? Math.min(200, 1400 / (spots.length - 1)) : 200;
    const r = Math.min(34, gap * 0.42);
    const lead = new Set(leaders(world.scores));
    ctx.textAlign = 'center'; ctx.lineJoin = 'round';
    for (const [id, x] of spots) {
      const p = world.who(id);
      if (!badges.has(id)) badges.set(id, knitCanvas(p.motif, p.color, Math.max(1, (r * 1.4 * scale) / 11)));
      const sprite = badges.get(id);
      const hop = Math.max(0, 1 - (now - (hops.get(id) ?? -9999)) / 300);
      const y = 806 - Math.sin(hop * Math.PI) * 26;
      ctx.fillStyle = '#FFFBF2'; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.lineWidth = lead.has(id) ? 8 : 5; ctx.strokeStyle = lead.has(id) ? '#E8B23A' : p.color; ctx.stroke();
      const s = r * 1.32; ctx.drawImage(sprite, x - s / 2, y - (s * sprite.height) / sprite.width / 2, s, (s * sprite.height) / sprite.width);
      const names = spots.length <= 10;
      if (names) { ctx.font = '700 21px Body, sans-serif'; ctx.fillStyle = '#2A1518'; ctx.fillText(p.name, x, 859, gap - 10); }
      ctx.font = `400 ${names ? 25 : 27}px Display, sans-serif`; ctx.fillStyle = '#8E1F2F'; ctx.fillText(world.scores[id] ?? 0, x, names ? 887 : 870, gap - 4);
    }
    balls = balls.filter((b) => t < b[5] + b[6]);
    for (const [, by, from, x, y, at, ms] of balls) {
      const p = Math.max(0, (t - at) / ms);
      const depth = (FIELD.hand - y) / FIELD.hand;
      const [bx, bend] = [from + (x - from) * p, Math.sin(p * Math.PI) * (90 + depth * 130)];
      const by_ = FIELD.hand + (y - FIELD.hand) * p - bend;
      ctx.fillStyle = '#fff'; ctx.strokeStyle = world.who(by).color; ctx.lineWidth = 6 * (1 - p * depth * 0.6);
      ctx.beginPath(); ctx.arc(bx, by_, 25 * (1 - p * depth * 0.75), 0, 7); ctx.fill(); ctx.stroke();
    }
    fade(bits, 2, (it) => { it.vy += 500 * dt; it.x += it.vx * dt; it.y += it.vy * dt; ctx.globalAlpha = it.life; ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(it.x, it.y, 4 + it.life * 7, 0, 7); ctx.fill(); });
    fade(words, 1, (it) => { it.y -= 45 * dt; ctx.globalAlpha = Math.min(1, it.life * 2.5); ctx.font = '400 46px Display, sans-serif'; ctx.lineWidth = 10; ctx.strokeStyle = '#FFFBF2'; const x = Math.max(120, Math.min(W - 120, it.x)); ctx.strokeText(it.text, x, it.y); ctx.fillStyle = it.color; ctx.fillText(it.text, x, it.y); });
    ctx.globalAlpha = 1;
    ctx.restore();
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  return () => { cancelAnimationFrame(frame); watcher.disconnect(); };
}

export function Flick({ view }) {
  const s = view.scene;
  const who = byId(view);
  const canvas = useRef();
  const world = useRef({ spots: s.spots, scores: s.scores }).current;
  world.who = who;
  world.spots = s.spots;
  world.time = () => (s.startAt ? serverNow() - s.startAt : 0);
  useEffect(() => { world.scores = s.scores; }, [view.sceneId]);
  useEffect(() => {
    const stop = drawGallery(canvas.current, world);
    world.take(s.state);
    live.tick = (tick) => { world.scores = tick.p; world.take(tick); };
    return () => { live.tick = () => {}; stop(); };
  }, [s.round]);
  useEffect(() => { if (s.phase === 'roundend') sfx.reveal(); if (s.phase === 'play') sfx.go(); }, [s.phase]);
  return html`<main class="flick"><header><b>Round ${s.round} of ${s.rounds}</b><b>${s.phase === 'countdown' ? 'Find yourself' : s.phase === 'play' ? 'Flick from your phone' : ''}</b></header>
    <canvas ref=${canvas}></canvas>
    ${s.phase === 'play' && html`<${Timer} endsAt=${s.stopAt} />`}
    ${s.phase === 'countdown' && html`<${Count} endsAt=${s.endsAt} />`}
    ${s.phase === 'roundend' && html`<div class="banner"><h1>${inFront(s.scores, who)}</h1>${leaders(s.scores)[0] && html`<p>${s.scores[leaders(s.scores)[0]]} points</p>`}</div>`}</main>`;
}

export const FlickResults = ({ view }) => html`<${Results} view=${view} icon="flicked" title=${(name) => `${name} has the best arm`}
  line=${(r) => `${r.hits} ${r.hits === 1 ? 'hit' : 'hits'} from ${r.throws} throws.`} small=${(r) => `${r.score} ${r.score === 1 ? 'point' : 'points'}${r.santa ? `, hit Santa ${r.santa === 1 ? 'once' : `${r.santa} times`}` : ''}`} />`;
