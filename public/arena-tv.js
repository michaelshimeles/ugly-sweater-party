// Big-screen views for the three real-time games.
import { html, useState, useEffect, useRef } from '/vendor/preact.js';
import { knit, knitCanvas, knitField } from '/knit.js';
import { serverNow, Timer, Knit, Person, byId, list, useSeconds } from '/shared.js';
import { sfx, soundOn, drum, startSong, stopSong } from '/sound.js';

export const live = { tick: () => {} }; // fast updates land here while a game is moving

export function Count({ endsAt }) {
  const left = Math.min(3, useSeconds(endsAt));
  useEffect(() => { sfx.tick(); }, [left]);
  return html`<div class="big-count" key=${left}>${left || 'Go'}</div>`;
}

// ---- Snowball Fight ----

function drawSnow(canvas, arena, world) {
  const ctx = canvas.getContext('2d');
  let scale = 1;
  let tree;
  let field;
  let sprites;
  const measure = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    scale = Math.min(canvas.width / arena.w, canvas.height / arena.h);
    tree = knitCanvas('tree', '#1E4B3B', (arena.treeSize * 2.5 * scale) / 11);
    field = ctx.createPattern(knitField('#C3D9E4', Math.max(8, Math.round(26 * scale))), 'repeat');
    sprites = new Map();
  };
  const watcher = new ResizeObserver(measure);
  watcher.observe(canvas);
  measure();
  const spots = new Map();
  const widths = new Map();
  const bits = [];
  const burst = (x, y, n, speed) => { for (let i = 0; i < n; i++) { const a = Math.random() * 7; const v = speed * (0.3 + Math.random()); bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1 }); } };
  world.event = ([kind, x, y]) => burst(x, y, kind === 'boom' ? 40 : kind === 'hit' ? 18 : 8, kind === 'boom' ? 520 : 300);
  let frame;
  let last = performance.now();
  const draw = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const { tick, at } = world;
    const since = Math.min(0.1, (now - at) / 1000);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate((canvas.width - arena.w * scale) / 2, (canvas.height - arena.h * scale) / 2);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, arena.w * scale, arena.h * scale, 18 * scale);
    ctx.clip();
    ctx.fillStyle = field;
    ctx.fillRect(0, 0, arena.w * scale, arena.h * scale);
    ctx.scale(scale, scale);
    const [zx, zy] = tick.z;
    if (zx < arena.w / 2 - 1) {
      ctx.fillStyle = 'rgba(38, 62, 92, .62)';
      ctx.beginPath();
      ctx.rect(0, 0, arena.w, arena.h);
      ctx.rect(arena.w / 2 - zx, arena.h / 2 - zy, zx * 2, zy * 2);
      ctx.fill('evenodd');
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 5;
      ctx.setLineDash([26, 18]);
      ctx.lineDashOffset = -now / 25;
      ctx.strokeRect(arena.w / 2 - zx, arena.h / 2 - zy, zx * 2, zy * 2);
      ctx.setLineDash([]);
    }
    for (const [x, y, left] of tick.d) {
      const near = 1 - Math.max(0, left - since * 1000) / 1100;
      ctx.fillStyle = `rgba(42, 21, 24, ${0.15 + near * 0.4})`;
      ctx.beginPath(); ctx.arc(x, y, arena.drop * (0.35 + near * 0.65), 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#2A1518'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(x, y - (1 - near) * 620, 40, 0, 7); ctx.fill(); ctx.stroke();
    }
    const labels = [];
    const things = arena.trees.map(([x, y]) => ({ y, draw: () => ctx.drawImage(tree, x - arena.treeSize * 1.25, y - arena.treeSize * 1.7, arena.treeSize * 2.5, (arena.treeSize * 2.5 * tree.height) / tree.width) }));
    for (const [id, [x, y, fx, fy, lives, hurt, cold]] of Object.entries(tick.f)) {
      const spot = spots.get(id) ?? { x, y };
      const ease = 1 - Math.exp(-dt * 18);
      spot.x += (x - spot.x) * ease; spot.y += (y - spot.y) * ease;
      spots.set(id, spot);
      const p = world.who(id);
      if (!sprites.has(id)) sprites.set(id, knitCanvas(p.motif, p.color, (arena.size * 2.2 * scale) / 11));
      const sprite = sprites.get(id);
      if (lives) labels.push([p.name, spot.x, spot.y > arena.h - 90 ? spot.y - arena.size * 1.9 : spot.y + arena.size * 1.25 + 28]);
      things.push({ y: lives ? spot.y : -1, draw: () => {
        const w = arena.size * 2.2;
        ctx.globalAlpha = lives ? (hurt && Math.floor(now / 90) % 2 ? 0.35 : 1) : 0.22;
        ctx.fillStyle = cold ? '#7FB2D6' : '#FFFBF2';
        ctx.beginPath(); ctx.arc(spot.x, spot.y, arena.size * 1.25, 0, 7); ctx.fill();
        ctx.lineWidth = 5; ctx.strokeStyle = p.color; ctx.stroke();
        if (lives) { ctx.fillStyle = p.color; ctx.beginPath(); const [tx, ty] = [spot.x + fx * arena.size * 1.75, spot.y + fy * arena.size * 1.75]; ctx.moveTo(tx, ty); ctx.lineTo(tx - fx * 18 - fy * 13, ty - fy * 18 + fx * 13); ctx.lineTo(tx - fx * 18 + fy * 13, ty - fy * 18 - fx * 13); ctx.fill(); }
        ctx.drawImage(sprite, spot.x - w * 0.4, spot.y - w * 0.4, w * 0.8, (w * 0.8 * sprite.height) / sprite.width);
        for (let i = 0; i < 3 && lives; i++) { ctx.beginPath(); ctx.arc(spot.x - 20 + i * 20, spot.y - arena.size * 1.25 - 13, 7.5, 0, 7); ctx.fillStyle = i < lives ? '#D8263C' : '#8aa3b1'; ctx.fill(); }
        ctx.globalAlpha = 1;
      } });
    }
    for (const thing of things.sort((a, b) => a.y - b.y)) thing.draw();
    ctx.font = '700 25px Body, sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round';
    for (const [name, x, y] of labels) {
      if (!widths.has(name)) widths.set(name, ctx.measureText(name).width / 2 + 10);
      const inside = Math.max(widths.get(name), Math.min(arena.w - widths.get(name), x));
      ctx.lineWidth = 7; ctx.strokeStyle = '#FFFBF2'; ctx.strokeText(name, inside, y);
      ctx.fillStyle = '#2A1518'; ctx.fillText(name, inside, y);
    }
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#2A1518'; ctx.lineWidth = 4;
    for (const [x, y, vx, vy] of tick.b) { ctx.beginPath(); ctx.arc(x + vx * since, y + vy * since, 14, 0, 7); ctx.fill(); ctx.stroke(); }
    for (let i = bits.length - 1; i >= 0; i--) {
      const bit = bits[i];
      bit.life -= dt * 2.2; bit.x += bit.vx * dt; bit.y += bit.vy * dt;
      if (bit.life <= 0) { bits.splice(i, 1); continue; }
      ctx.globalAlpha = bit.life; ctx.beginPath(); ctx.arc(bit.x, bit.y, 4 + bit.life * 7, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 2; ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  return () => { cancelAnimationFrame(frame); watcher.disconnect(); };
}

export function Snow({ view }) {
  const s = view.scene;
  const who = byId(view);
  const canvas = useRef();
  const world = useRef({ tick: s.state, at: performance.now() }).current;
  world.who = who;
  if (s.phase !== 'play') { world.tick = s.state; world.at = performance.now(); }
  useEffect(() => {
    live.tick = (tick) => {
      world.tick = tick;
      world.at = performance.now();
      for (const e of tick.e) { world.event(e); if (e[0] !== 'puff') sfx.splat(); }
    };
    const stop = drawSnow(canvas.current, s.arena, world);
    return () => { live.tick = () => {}; stop(); };
  }, [s.round, s.fighters.length]);
  useEffect(() => { if (s.phase === 'roundend') sfx.reveal(); if (s.phase === 'play') sfx.go(); }, [s.phase]);
  return html`<main class="snow"><header><b>Round ${s.round} of ${s.rounds}</b><b>${s.phase === 'countdown' ? 'Find yourself' : `${s.standing} standing`}</b></header>
    <canvas ref=${canvas}></canvas>
    ${s.phase === 'countdown' && html`<${Count} endsAt=${s.endsAt} />`}
    ${s.phase === 'roundend' && html`<div class="banner"><h1>${s.order.length ? `${who(s.order[0]).name} wins the round` : 'Nobody made it'}</h1>${s.order[0] && html`<p>+${s.gains[s.order[0]]} points</p>`}</div>`}</main>`;
}

export function SnowResults({ view }) {
  const who = byId(view);
  const [first] = view.scene.ranking;
  useEffect(() => sfx.reveal(), []);
  return html`<main class="split"><div class="shout"><${Knit} name=${who(first.id).motif} color="#F7ECD6" cls="hero" /><h1>${who(first.id).name} rules the snow</h1><p>${first.wins} ${first.wins === 1 ? 'round' : 'rounds'} won, ${first.hits} ${first.hits === 1 ? 'hit' : 'hits'} landed.</p></div>
    <section class="patch"><ol class=${`ranking ${view.scene.ranking.length > 12 ? 'many' : ''}`}>${view.scene.ranking.map((r) => html`<li key=${r.id}><${Person} p=${who(r.id)} /><small>${r.hits} ${r.hits === 1 ? 'hit' : 'hits'}</small><b>+${r.points}</b></li>`)}</ol></section></main>`;
}

// ---- Quick Draw ----

function Bracket({ rounds, who, now }) {
  const shown = rounds.map((matches, r) => ({ matches, r })).filter(({ matches }) => matches.length <= 4);
  if (now && rounds[now.r].length > 4) {
    const coming = rounds[now.r].slice(now.m + 1).filter((m) => m.a && m.b && !m.winner);
    return html`<div class="coming"><h2>Coming up</h2><p>${coming.length ? coming.slice(0, 4).map((m) => `${who(m.a).name} vs ${who(m.b).name}`).join(', ') : 'The next round'}${coming.length > 4 ? `, and ${coming.length - 4} more` : ''}</p></div>`;
  }
  const side = (match, id, score) => html`<span class=${`${!id ? 'tbd' : match.winner === id ? 'won' : match.winner ? 'lost' : ''}`}>${id ? who(id).name : ''}${id && match.a && match.b && (match.sa || match.sb) ? html`<b>${score}</b>` : ''}</span>`;
  return html`<div class="bracket" style=${`--cols:${shown.length}`}>${shown.map(({ matches, r }) => html`<div>${matches.map((m, i) => {
    const bye = r === 0 && !(m.a && m.b);
    return html`<div class=${`match ${bye ? 'bye' : ''} ${now && now.r === r && now.m === i ? 'now' : ''}`}>${side(m, m.a, m.sa)}${!bye && side(m, m.b, m.sb)}</div>`;
  })}</div>`)}</div>`;
}

const pips = (n, of) => html`<span class="wins">${Array.from({ length: of }, (_, i) => html`<i class=${i < n ? 'on' : ''}></i>`)}</span>`;

export function Duel({ view }) {
  const s = view.scene;
  const who = byId(view);
  const [a, b] = [who(s.a), who(s.b)];
  useEffect(() => {
    if (s.phase === 'go') sfx.go();
    if (s.phase === 'point') (s.point.early ? sfx.freeze : sfx.reveal)();
    if (s.phase === 'ready') sfx.tick();
  }, [s.phase, s.a, s.b]);
  const opening = s.phase === 'ready' && s.first;
  const corner = (p, id, score, key) => {
    const point = s.phase === 'point' ? s.point : null;
    const time = point?.times[id];
    return html`<div class=${`corner ${point ? (point.winner === id ? 'won' : 'lost') : ''}`}><${Knit} name=${p.motif} color="#F7ECD6" /><h2>${p.name}</h2>${pips(score, s.target)}
      <p>${point ? (point.early === id ? 'Too early' : time ? `${time} ms` : point.early || point.toss ? '' : 'Too slow') : opening && s.bets.a + s.bets.b ? `${s.bets[key]} ${s.bets[key] === 1 ? 'fan' : 'fans'}` : ''}</p></div>`;
  };
  const middle = s.phase === 'ready' ? html`<h1>${s.again ?? 'vs'}</h1>`
    : s.phase === 'wait' ? (s.show ? html`<img src=${knit(s.show, '#8E1F2F', 26)} alt="" /><p>Not Santa</p>` : html`<h1>Wait for Santa</h1>`)
      : s.phase === 'go' ? html`<img class="santa-pop" src=${knit('santa', '#D8263C', 26)} alt="Santa" />`
        : html`<h1>${s.point.early ? `${who(s.point.early).name} jumped the gun` : s.point.toss ? 'Coin toss' : s.point.over ? `${who(s.point.winner).name} ${s.round === 'Final' ? 'is the champion' : 'goes through'}` : `${who(s.point.winner).name} was faster`}</h1>`;
  return html`<main class=${`duel ${s.phase}`}><p class="kicker">${s.round}. First to ${s.target}</p>
    <div class="faceoff">${corner(a, s.a, s.sa, 'a')}<div class="middle">${middle}</div>${corner(b, s.b, s.sb, 'b')}</div>
    ${opening && html`<section class="patch"><${Bracket} rounds=${s.bracket} who=${who} now=${{ r: s.bracket.findIndex((x) => x.some((m) => m.a === s.a && m.b === s.b && !m.winner)), m: s.bracket.find((x) => x.some((m) => m.a === s.a && m.b === s.b && !m.winner))?.findIndex((m) => m.a === s.a && m.b === s.b) }} /></section>`}</main>`;
}

export function DuelResults({ view }) {
  const s = view.scene;
  const who = byId(view);
  useEffect(() => sfx.reveal(), []);
  return html`<main class="split"><div class="shout"><${Knit} name=${who(s.champion).motif} color="#E8B23A" cls="hero" /><h1>${who(s.champion).name} is the quickest draw</h1>${s.fastest && html`<p>Fastest of the night: ${who(s.fastest.id).name}, ${s.fastest.ms} ms.</p>`}</div>
    <section class="patch"><${Bracket} rounds=${s.bracket} who=${who} /></section></main>`;
}

// ---- Tug of War ----

export function Tug({ view }) {
  const s = view.scene;
  const who = byId(view);
  const stage = useRef();
  const [heave, setHeave] = useState([false, false]);
  const set = (name, value) => stage.current?.style.setProperty(name, value);
  useEffect(() => { set('--rope', s.rope / 100); }, [s.rope, s.phase]);
  useEffect(() => {
    live.tick = (tick) => { set('--rope', tick.rope / 100); setHeave(tick.heave); };
    return () => { live.tick = () => {}; };
  }, []);
  useEffect(() => { // the drum, and the pulse that goes with it
    if (s.phase !== 'pull') return;
    let next = 0;
    let frame;
    const loop = () => {
      const now = serverNow() - s.startAt;
      while (next < s.beats.length && s.beats[next] < now + 120) { if (s.beats[next] > now - 60) drum((s.beats[next] - now) / 1000, next % 2 === 0); next++; }
      const after = s.beats.findIndex((t) => t > now);
      if (after > 0) set('--pulse', Math.max(0, 1 - (now - s.beats[after - 1]) / 260));
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [s.phase, s.round]);
  useEffect(() => { if (s.phase === 'pullend') sfx.reveal(); }, [s.phase]);
  const crew = (side) => html`<div class=${`crew ${s.phase === 'pullend' ? (s.side === side ? 'won' : 'lost') : heave[side] ? 'heave' : ''}`}>${s.teams[side].ids.map((id) => html`<img key=${id} src=${knit(who(id).motif, who(id).color)} alt="" />`)}</div>`;
  const title = s.phase === 'pullend' ? `${s.teams[s.side].name} takes it` : heave[0] && heave[1] ? 'Everyone is on it' : heave[0] || heave[1] ? `Heave, ${s.teams[heave[0] ? 0 : 1].name}` : s.phase === 'countdown' ? 'Find your team' : 'Tap on the beat';
  return html`<main class="tug" ref=${stage}><header>${s.teams.map((t, i) => html`<div class=${i ? 'right' : ''}><h2>${t.name}</h2>${pips(t.wins, 2)}</div>`)}</header>
    <h1>${title}</h1>
    <div class="field"><div class="pond"></div><div class="rope">${crew(0)}<i class="flag"></i>${crew(1)}</div></div>
    ${s.phase === 'countdown' ? html`<div class="rosters">${s.teams.map((t) => html`<p>${list(t.ids.map((id) => who(id).name))}</p>`)}</div>` : html`<div class="drum"></div>`}
    ${s.phase === 'countdown' && html`<${Timer} endsAt=${s.endsAt} />`}</main>`;
}

export function TugResults({ view }) {
  const s = view.scene;
  const who = byId(view);
  useEffect(() => sfx.reveal(), []);
  return html`<main class="split"><div class="shout"><h1>${s.teams[s.side].name} wins ${s.teams[s.side].wins} to ${s.teams[1 - s.side].wins}</h1><p>${list(s.teams[s.side].ids.map((id) => who(id).name))}</p></div>
    <section class="patch"><h2>Best rhythm</h2><ol class=${`ranking ${s.rhythm.length > 12 ? 'many' : ''}`}>${s.rhythm.map((r) => html`<li key=${r.id}><${Person} p=${who(r.id)} /><b>${r.percent}%</b></li>`)}</ol></section></main>`;
}
