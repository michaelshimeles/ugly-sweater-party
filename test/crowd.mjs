// Twenty guests at once: checks that every big-screen layout still fits.
// node test/crowd.mjs race | impostor | wordle | charades | sketch | trivia | snow | slice | flick | duel | tug. Each part starts its own server.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import WebSocket from 'ws';

const PART = process.argv[2];
const PORT = { race: 4504, impostor: 4506, wordle: 4509, charades: 4510, sketch: 4512, trivia: 4516, snow: 4520, duel: 4521, tug: 4522, slice: 4525, flick: 4526 }[PART];
if (!PORT) throw new Error('Say which game: race, impostor, wordle, charades, sketch, trivia, snow, slice, flick, duel or tug');
const OUT = new URL('../.artifacts/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
setTimeout(() => { console.log('Gave up after 75 seconds'); process.exit(2); }, 75_000).unref();
const server = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], { env: { ...process.env, PORT, NO_TUNNEL: '1', PARTY_PACE: PART === 'snow' ? '0.1' : ['slice', 'flick'].includes(PART) ? '0.17' : '0.5' }, stdio: ['ignore', 'pipe', 'inherit'] });
process.on('exit', () => server.kill());
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1)); // so the line above still runs
await new Promise((ready, fail) => { server.stdout.once('data', ready); server.once('exit', () => fail(new Error(`Port ${PORT} is busy`))); });

const guests = [];
for (let i = 1; i <= 20; i++) {
  const g = { ws: new WebSocket(`ws://localhost:${PORT}/ws`), view: null };
  g.send = (msg) => g.ws.send(JSON.stringify(msg));
  g.ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'view') g.view = m.view; });
  await new Promise((r) => g.ws.once('open', r));
  g.send({ t: 'join', name: i % 4 ? `Cousin ${i}` : `Christopher ${i}` });
  guests.push(g);
}
const browser = await chromium.launch({ channel: 'chrome' });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 810 } })).newPage();
page.setDefaultTimeout(8000);
await page.addInitScript(() => { speechSynthesis.speak = () => {}; }); // it would play on the real speakers
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
await page.goto(`http://localhost:${PORT}/host`);
await page.getByText('20 at the party').waitFor();

async function check(name) {
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${OUT}crowd-${name}.png` });
  const cut = await page.evaluate(() => {
    const out = [];
    const controls = document.querySelector('.controls')?.getBoundingClientRect();
    for (const el of document.querySelectorAll('main h1, main h2, main li, main button:not(.kick), main .patch, .mini, .frame, .named figcaption, .waiting, .tracks li, .tracks b, .corner, .middle, .match, .crew img, .rosters p, .drum, .snow canvas, .flick canvas, .flight, .slice header h1, .timer, .banner h1, .wordle-tv .answer, .controls button')) {
      const r = el.getBoundingClientRect();
      const label = `${el.tagName} "${el.textContent.trim().slice(0, 24)}"`;
      if (r.bottom > innerHeight + 1 || r.right > innerWidth + 1 || r.top < -1 || r.left < -1) out.push(`${label} is off screen`);
      const box = el.closest('.patch')?.getBoundingClientRect();
      if (box && el.tagName === 'LI' && r.bottom > box.bottom + 1) out.push(`${label} spills out of its panel`);
      if (controls && !el.closest('.controls') && r.bottom > controls.top + 1) out.push(`${label} is under the buttons`);
    }
    for (const row of document.querySelectorAll('.tiles')) {
      const boxes = [...row.children].map((t) => t.getBoundingClientRect());
      if (boxes.some((b, i) => i && b.left < boxes[i - 1].right) || Math.abs(boxes[0].width - boxes[0].height) > 1.5) { out.push('letter tiles overlap or are not square'); break; }
    }
    for (const t of document.querySelectorAll('.game strong')) if (t.getBoundingClientRect().right > t.closest('.game').getBoundingClientRect().right - 6 || t.scrollWidth > t.clientWidth + 1) out.push(`game title too wide: ${t.textContent}`);
    const admin = document.querySelector('.admin')?.getBoundingClientRect();
    for (const li of document.querySelectorAll('.guests li')) if (admin && li.getBoundingClientRect().bottom > admin.top + 1) { out.push('the guest list runs into the admin menu'); break; }
    for (const n of document.querySelectorAll('.guests .pname')) if (n.scrollWidth > n.clientWidth + 1) out.push(`name cut off: ${n.textContent}`);
    return out;
  });
  if (cut.length) problems.push(`${name}: ${cut.length} problems, first: ${cut[0]}`);
}
const lead = (what, extra) => guests[0].send({ t: 'control', do: what, sceneId: guests[0].view.sceneId, ...extra });
const settle = () => page.waitForTimeout(250);
const start = async (game) => { await settle(); lead('start', { game }); await check(`intro-${game}`); lead('begin'); await settle(); };

if (PART === 'impostor') {
await start('impostor');
lead('next');
await check('clues');
for (let i = 0; i < 20; i++) { await page.waitForTimeout(40); lead('next'); }
await settle();
lead('next');
await settle();
guests.forEach((g, i) => { const { order } = g.view.scene; const pick = order[i % 10]; g.send({ t: 'vote', target: pick === g.view.me.id ? order[11] : pick }); });
await settle();
// Swap in the longest answer, headline and names, because a normal round picks them at random.
await page.evaluate(() => {
  document.querySelector('.patch h2').textContent = 'The word was All I Want for Christmas Is You';
  document.querySelector('.shout h1').textContent = 'Christopher 12 was caught, then stole it';
  for (const el of document.querySelectorAll('.accuse small')) el.textContent = 'blamed by Christopher 12, Christopher 16 and Christopher 20';
});
await check('impostor-result');
lead('end');
}
if (PART === 'race') {
await start('race');
await page.waitForTimeout(3500);
const frames = page.evaluate(() => new Promise((done) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 > 3000 ? done(Math.round(n / 3)) : requestAnimationFrame(f); }; f(); }));
await Promise.all(guests.map(async (g, i) => {
  for (let n = 0; n < 45 && g.view.scene.phase === 'run'; n++) { g.send({ t: 'tap', n: 1 + (i % 2) }); await new Promise((r) => setTimeout(r, 90 + i * 4)); if (g.view.scene.frozen) g.send({ t: 'flinch' }); }
}));
const fps = await frames;
console.log(`race screen with 20 runners: ${fps} frames per second`);
if (fps < 30) problems.push(`race runs at ${fps} fps`);
await check('race');
const deadline = Date.now() + 40_000;
while (guests[0].view.scene.phase === 'run' && Date.now() < deadline) {
  guests.forEach((g) => !g.view.scene.frozen && g.send({ t: 'tap', n: 2 }));
  await page.waitForTimeout(90);
}
await check('race-results');
lead('end');
}
await settle();
if (PART === 'wordle') {
await start('wordle');
const answers = (await import('../content.js')).WORDLE_WORDS;
const words = ['fjord', 'vibes', 'whelp', 'dumpy', 'gawky'];
if (words.some((w) => answers.includes(w))) throw new Error('A scripted guess must never be the answer');
for (const [i, g] of guests.entries()) for (const w of words.slice(0, 1 + (i % 5))) g.send({ t: 'word', word: w });
await check('wordle');
const { mark } = await import('../game.js');
const { rows } = guests[4].view.scene.mine;
const options = answers.filter((a) => rows.every((r) => mark(r.word, a) === r.marks));
for (const [i, w] of options.entries()) guests[Math.floor(i / 5) * 5].send({ t: 'word', word: w });
await settle();
lead('next');
await settle();
await check('wordle-result');
lead('end');
}
if (PART === 'charades') {
await start('charades');
await check('charades-ready');
lead('next');
await settle();
await check('charades-act');
for (let n = 0; n < 16; n++) { await page.waitForTimeout(830); guests.forEach((g) => g.send({ t: 'call', got: n % 4 !== 3, n })); }
await settle();
lead('next');
await settle();
await check('charades-tally');
lead('end');
}
if (PART === 'sketch') {
await start('sketch');
const scribble = (i, j) => Array.from({ length: 40 }, (_, n) => Math.round(500 + (200 + j * 60) * (n % 2 ? Math.sin(n * (0.2 + i / 30)) : Math.cos(n * (0.2 + i / 30)))));
guests.forEach((g, i) => { for (let j = 0; j < 4; j++) g.send({ t: 'ink', k: j, c: (i + j) % 8, w: j % 3, p: scribble(i, j) }); if (i % 2) g.send({ t: 'done', done: true }); });
await check('sketch-draw');
lead('next');
await settle();
await check('sketch-vote');
guests.forEach((g, i) => { const { show, mine } = g.view.scene; g.send({ t: 'pick', art: show[i % 7] === mine ? show[8] : show[i % 7] }); });
await settle();
await check('sketch-result');
lead('end');
}
if (PART === 'trivia') {
await check('lobby');
await start('trivia');
for (let n = 0; n < 9; n++) { guests.forEach((g, i) => { if (n < i % 11) { g.send({ t: 'choose', option: (n + i) % 4 }); g.send({ t: 'onward', at: n }); } }); await page.waitForTimeout(60); }
await settle();
await check('trivia-play');
lead('next');
await settle();
const { TRIVIA } = await import('../content.js');
const longest = (list) => [...list].sort((a, b) => b.length - a.length)[0];
await page.evaluate(([q, answer, note]) => { // the longest text of every kind, all at once
  const [p1, p2] = document.querySelectorAll('.tough p'); p1.textContent = q; p2.textContent = answer; document.querySelector('.tough small').textContent = `1 Samuel 16:4-13. 19 of 20 got it. ${note}`;
  document.querySelector('.shout h1').textContent = 'Christopher 12 and Christopher 16 tie';
}, [longest(TRIVIA.map((t) => t.q)), longest(TRIVIA.flatMap((t) => t.a)), longest(TRIVIA.map((t) => t.note ?? ''))]);
await check('trivia-results');
lead('end');
}
const until = async (phase, ms = 20_000) => { const end = Date.now() + ms; while (guests[0].view.scene.phase !== phase && Date.now() < end) await page.waitForTimeout(20); assert.equal(guests[0].view.scene.phase, phase); };
if (PART === 'snow') {
await settle(); lead('start', { game: 'snow' }); await check('intro-snow'); lead('begin');
await until('countdown'); await page.waitForTimeout(80); await page.screenshot({ path: `${OUT}crowd-snow-countdown.png` });
await until('play');
const frames = page.evaluate(() => new Promise((done) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 > 2000 ? done(Math.round(n / 2)) : requestAnimationFrame(f); }; f(); }));
const brawl = setInterval(() => guests.forEach((g, i) => { const a = Date.now() / 700 + i; g.send({ t: 'move', x: Math.cos(a), y: Math.sin(a * 1.3) }); g.send({ t: 'throw' }); }), 60);
await page.waitForTimeout(700); await page.screenshot({ path: `${OUT}crowd-snow.png` });
const fps = await frames; console.log(`snow arena with 20 fighters: ${fps} frames per second`); if (fps < 30) problems.push(`snow runs at ${fps} fps`);
await until('results', 50_000); clearInterval(brawl);
await check('snow-results');
lead('end');
}
const fpsOver = (ms) => page.evaluate((span) => new Promise((done) => { let n = 0; const t0 = performance.now(); const f = () => { n++; performance.now() - t0 > span ? done(Math.round((n * 1000) / span)) : requestAnimationFrame(f); }; f(); }), ms);
if (PART === 'slice') {
await settle(); lead('start', { game: 'slice' }); await check('intro-slice'); lead('begin');
await until('countdown'); await page.waitForTimeout(200); await page.screenshot({ path: `${OUT}crowd-slice-countdown.png` });
for (let round = 1; round <= 3; round++) {
  await until('play');
  const { items, startAt } = guests[0].view.scene; const cut = new Set();
  const busy = setInterval(() => guests.forEach((g, n) => items.forEach((item, i) => { const t = Date.now() - startAt; if (t > item[0] + item[1] * (0.35 + n / 60) && t < item[0] + item[1] && !cut.has(`${n}/${i}`)) { cut.add(`${n}/${i}`); if ((i * 7 + n) % (n + 2) < 2 && (item[5] !== 'coal' || n % 5 === 4)) g.send({ t: 'cut', i, s: Math.floor(i / 3), at: t }); } })), 30);
  if (round === 2) { await page.waitForTimeout(1500); const fps = await fpsOver(2000); console.log(`slice screen with 20 players: ${fps} frames per second`); if (fps < 30) problems.push(`slice runs at ${fps} fps`); await check('slice'); }
  while (guests[0].view.scene.phase === 'play') await page.waitForTimeout(30);
  clearInterval(busy);
  if (round === 1) { await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}crowd-slice-round.png` }); }
}
await until('results'); await check('slice-results');
lead('end');
}
if (PART === 'flick') {
await settle(); lead('start', { game: 'flick' }); await check('intro-flick'); lead('begin');
await until('countdown'); await page.waitForTimeout(200); await page.screenshot({ path: `${OUT}crowd-flick-countdown.png` });
await until('play');
const busy = setInterval(() => guests.forEach((g) => g.send({ t: 'flick', x: (Math.random() - 0.5) * 1500, y: 500 + Math.random() * 2800 })), 380);
await page.waitForTimeout(1500); const fps = await fpsOver(2500); await page.screenshot({ path: `${OUT}crowd-flick.png` });
console.log(`flick gallery with 20 players: ${fps} frames per second`); if (fps < 30) problems.push(`flick runs at ${fps} fps`);
await until('roundend'); await page.waitForTimeout(500); await page.screenshot({ path: `${OUT}crowd-flick-round.png` });
await until('results', 45_000); clearInterval(busy); await check('flick-results');
lead('end');
}
if (PART === 'duel') {
await settle(); lead('start', { game: 'duel' }); await check('intro-duel'); lead('begin');
await until('ready'); await check('duel-ready');
await until('wait'); await page.waitForTimeout(100); await page.screenshot({ path: `${OUT}crowd-duel-wait.png` });
await until('go'); const { a, b } = guests[0].view.scene;
for (const g of guests) if ([a, b].includes(g.view.me.id)) g.send({ t: 'draw', ms: g.view.me.id === a ? 231 : 304 });
await until('point'); await check('duel-point');
lead('end');
}
if (PART === 'tug') {
await settle(); lead('start', { game: 'tug' }); await check('intro-tug'); lead('begin');
await until('countdown'); await check('tug-teams');
for (let round = 1; round <= 2; round++) {
  await until('pull');
  const { beats, startAt } = guests[0].view.scene; let k = 0;
  while (guests[0].view.scene.phase === 'pull') { if (Date.now() > startAt + beats[k]) { guests.forEach((g) => g.view.scene.mine === 0 && g.send({ t: 'pull', k, off: 4 })); k++; } if (round === 1 && k === 5) { k++; await check('tug-pull'); while (beats[k] < Date.now() - startAt) k++; } await page.waitForTimeout(15); }
  if (round === 1) await page.screenshot({ path: `${OUT}crowd-tug-end.png` });
}
await until('results'); await check('tug-results');
lead('end');
}
if (PART !== 'race') await page.getByRole('heading', { name: 'Scores' }).waitFor();
await page.evaluate(() => document.querySelectorAll('.guests li b').forEach((b) => { b.textContent = '4850'; })); // widest likely score
await check(`scores-${PART}`);
await page.getByRole('button', { name: /Crown the winner/ }).click();
await check(`finale-${PART}`);
await browser.close();
assert.deepEqual(problems, []);
console.log(`crowd ${PART}: every big-screen layout fits 20 guests.`);
process.exit(0); // open sockets would keep this running
