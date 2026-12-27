// Plays one game with real browser pages: one big screen and six phones.
// node test/e2e.mjs race | impostor | wordle | charades | sketch | trivia | snow | slice | flick | duel | tug. Each part starts its own server, so they can run together.
import { chromium, devices } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { GAMES, mark } from '../game.js';
import { WORDLE_WORDS, TRIVIA } from '../content.js';
import { FIELD, middleOf, powerFor, presentAt, speedFor, targetX, throwFrom } from '../public/flight.js';

const PART = process.argv[2];
const PORT = ({ race: 4501, impostor: 4503, wordle: 4507, charades: 4508, sketch: 4511, trivia: 4515, snow: 4517, duel: 4518, tug: 4519, slice: 4523, flick: 4524 }[PART] ?? NaN) + 100 * (Number(process.env.SHIFT) || 0); // SHIFT lets copies run side by side
if (!PORT) throw new Error('Say which game: race, impostor, wordle, charades, sketch, trivia, snow, slice, flick, duel or tug');
const HOST = `http://localhost:${PORT}/host`;
const URL_ = `http://localhost:${PORT}/`;
const NAMES = ['Alex', 'Bartholomew J', 'Cam', 'Dee', 'Eli', 'Frankie'];
const OUT = new URL('../.artifacts/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
setTimeout(() => { console.log('Gave up after 75 seconds'); process.exit(2); }, 75_000).unref();
const server = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], { env: { ...process.env, PORT, NO_TUNNEL: '1', PARTY_PACE: PART === 'duel' ? '0.2' : '0.3' }, stdio: ['ignore', 'pipe', 'inherit'] });
process.on('exit', () => server.kill());
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1)); // so the line above still runs
await new Promise((ready, fail) => { server.stdout.once('data', ready); server.once('exit', () => fail(new Error(`Port ${PORT} is busy`))); });

const browser = await chromium.launch({ channel: 'chrome' });
const errors = [];
const watch = (page, who) => {
  page.on('pageerror', (e) => errors.push(`${who}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('favicon') && errors.push(`${who}: ${m.text()}`));
};
const tv = await (await browser.newContext({ viewport: { width: 1440, height: 810 } })).newPage();
watch(tv, 'tv');
// Speech goes straight to the Mac's speakers, even from a hidden browser. Record it instead.
await tv.addInitScript(() => { window.spoken = []; speechSynthesis.speak = (line) => window.spoken.push([line.voice?.name, line.text]); });
const shot = (page, name) => page.screenshot({ path: `${OUT}${name}.png` });
await tv.goto(HOST);
await tv.getByText('Scan to play').waitFor({ timeout: 60_000 });
await shot(tv, '01-tv-empty');

const phones = await Promise.all(NAMES.map(async (name, i) => {
  const context = await browser.newContext(devices[i === 2 ? 'iPhone SE' : i % 2 ? 'Pixel 7' : 'iPhone 13']);
  const page = await context.newPage();
  watch(page, name);
  if (PART === 'trivia' && i === 0) { // a slow connection: Alex taps Join long before the socket opens
    page.setDefaultTimeout(8000);
    await page.routeWebSocket(/\/ws/, async (ws) => { await new Promise((r) => setTimeout(r, 1500)); ws.connectToServer(); });
  }
  await page.goto(URL_);
  if (i === 0) await shot(page, '02-phone-join');
  return { name, page };
}));
for (const { name, page } of phones) { // in order, so Alex is captain
  await page.getByLabel('Your name').fill(name);
  await page.getByRole('button', { name: 'Join the party' }).click();
  await page.getByRole('heading', { name }).waitFor();
}
const [captain, second] = phones;
for (const { page } of phones) assert.ok(!/secret prompt|most likely/i.test(await page.locator('body').innerText()));
assert.ok(!/most likely/i.test(await tv.locator('body').innerText()));
await shot(tv, '03-tv-lobby');
await shot(captain.page, '04-phone-captain');
await shot(second.page, '05-phone-lobby');

const lead = (name) => captain.page.getByRole('button', { name }).click();
const all = (fn) => Promise.all(phones.map(fn));

if (PART === 'race') {
await lead(/Reindeer Race/);
await tv.getByRole('heading', { name: 'Reindeer Race' }).waitFor();
await shot(tv, '06-tv-intro');
await lead('Start');
await tv.waitForTimeout(600);
await shot(tv, '07-tv-countdown');
await tv.getByRole('heading', { name: 'Run!' }).waitFor();
let shotRun = false;
let shotFreeze = false;
const racing = all(async ({ page }, i) => {
  let side = 0;
  for (let n = 0; n < 900; n++) {
    const state = await page.evaluate(() => document.querySelector('.hooves')?.className ?? 'gone');
    if (state === 'gone' || state.includes('finished')) return;
    const frozen = state.includes('frozen');
    if (frozen && i !== 2) { await page.waitForTimeout(80); continue; } // Cam cannot sit still
    await page.evaluate((s) => document.querySelectorAll('.pads button')[s]?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })), side);
    side = 1 - side;
    await page.waitForTimeout(60 + i * 12);
  }
});
const photos = (async () => {
  for (let i = 0; i < 300 && !(shotRun && shotFreeze); i++) {
    const frozen = await tv.locator('main.race.frozen').count();
    if (!frozen && !shotRun && i > 12) { shotRun = true; await shot(tv, '08-tv-race'); await shot(second.page, '09-phone-race'); }
    if (frozen && !shotFreeze) { shotFreeze = true; await tv.waitForTimeout(700); await shot(tv, '10-tv-freeze'); await shot(second.page, '11-phone-freeze'); }
    await tv.waitForTimeout(100);
  }
})();
await racing;
await photos;
await tv.getByText('wins').waitFor({ timeout: 20_000 });
assert.ok(await tv.getByText(/caught \d+×/).count(), 'Cam should have been caught');
await shot(tv, '12-tv-race-results');
await shot(captain.page, '13-phone-race-results');
await lead('Pick another game');
}

if (PART === 'impostor') {
await lead(/Elf Impostor/);
await lead('Start');
for (let round = 1; round <= 3; round++) {
  await tv.getByText(`Round ${round} of 3`).waitFor();
  await captain.page.locator('.peek').waitFor();
  const secrets = await all(async ({ page }) => {
    await page.locator('.peek').dispatchEvent('pointerdown');
    const text = await page.locator('.peek strong').innerText();
    if (page === second.page && round === 1) await shot(page, '18-phone-peek');
    await page.locator('.peek').dispatchEvent('pointerup');
    assert.equal(await page.locator('.peek strong').innerText(), 'Hold to peek');
    if (page === captain.page && round === 1) {
      for (const key of ['Space', 'Enter']) {
        await page.locator('.peek').focus();
        await page.keyboard.down(key);
        assert.equal(await page.locator('.peek strong').innerText(), text);
        await page.keyboard.press('Tab');
        await page.keyboard.up(key);
        assert.equal(await page.locator('button:focus').innerText(), 'Got it');
        assert.equal(await page.locator('.peek strong').innerText(), 'Hold to peek');
      }
    }
    return text;
  });
  const impostors = secrets.filter((s) => /impostor/i.test(s));
  assert.equal(impostors.length, 1, `one impostor, got ${secrets}`);
  assert.equal(new Set(secrets).size, 2);
  const at = secrets.findIndex((s) => /impostor/i.test(s));
  if (round === 1) await shot(tv, '19-tv-deal');
  await all(({ page }) => page.getByRole('button', { name: 'Got it' }).click());
  await tv.getByText('say your clue').waitFor();
  if (round === 1) await shot(tv, '20-tv-clues');
  for (let turn = 0; turn < 20; turn++) {
    if (await tv.getByText('Who is faking it?').count()) break;
    for (const { page } of phones) {
      const said = page.getByRole('button', { name: 'I said it' });
      if (await said.count()) { if (round === 1 && turn === 0) await shot(page, '21-phone-turn'); await said.click(); await tv.waitForTimeout(120); break; }
    }
  }
  await lead('Vote now');
  await tv.getByText('Vote for the impostor').waitFor();
  await all(async ({ page }, i) => {
    const target = round === 2 || i === at ? phones[(at + 1) % phones.length] : phones[at];
    const own = target === phones[i];
    await page.locator('.ballot button', { hasText: (own ? phones[(i + 1) % phones.length] : target).name }).first().click();
  });
  if (round !== 2) {
    await tv.getByText('One guess at the word').waitFor();
    if (round === 1) { await shot(tv, '22-tv-guess'); await shot(phones[at].page, '23-phone-guess'); }
    const word = secrets.find((s) => !/impostor/i.test(s));
    const options = phones[at].page.locator('.ballot.words button');
    if (round === 1) await options.filter({ hasNotText: word }).first().click();
    else await options.getByText(word, { exact: true }).click().catch(() => phones[at].page.getByRole('button', { name: word, exact: true }).click());
  }
  await tv.getByText('The word was').waitFor();
  await tv.waitForTimeout(200);
  await shot(tv, `24-tv-result-${round}`);
  if (round === 1) await shot(captain.page, '25-phone-result');
  await lead(round < 3 ? 'Next round' : 'See the scores');
}
}

if (PART === 'wordle') {
await lead(/Wordle Race/);
await shot(tv, '30-tv-wordle-intro');
await lead('Start');
const type = async (page, word) => {
  for (const c of word) await page.getByRole('button', { name: c, exact: true }).click();
  await page.getByRole('button', { name: 'Enter', exact: true }).click();
};
const marksOn = (page) => page.evaluate(() => [...document.querySelectorAll('.board .tiles')].map((row) => ({
  word: [...row.children].map((t) => t.textContent).join(''),
  marks: [...row.children].map((t) => ['g', 'y', 'x'].find((m) => t.classList.contains(m)) ?? '').join(''),
})).filter((row) => row.marks.length === 5));
// Guess the word that leaves the fewest answers in the worst case, even one that cannot be right, so Alex never runs out of guesses.
const bestGuess = (options) => {
  let best, fewest = Infinity;
  for (const guess of new Set([...options, ...WORDLE_WORDS])) {
    const left = {};
    for (const w of options) { const m = mark(guess, w); left[m] = (left[m] ?? 0) + 1; }
    const worst = Math.max(...Object.values(left));
    if (worst < fewest) [best, fewest] = [guess, worst];
  }
  return best;
};
const opener = bestGuess(WORDLE_WORDS);
for (let round = 1; round <= 3; round++) {
  await tv.getByText(`Word ${round} of 3`).waitFor();
  await captain.page.locator('.keys').waitFor();
  if (round === 1) {
    await type(captain.page, 'zzzzz');
    await captain.page.getByText('Not in the word list').waitFor();
    await shot(captain.page, '31-phone-wordle-refused');
    for (let i = 0; i < 5; i++) await captain.page.getByRole('button', { name: 'Delete' }).click();
  }
  const fillers = ['fjord', 'vibes', 'whelp', 'dumpy'];
  assert.ok(!fillers.some((w) => WORDLE_WORDS.includes(w)), 'a filler must never be the answer');
  await Promise.all(phones.slice(2).map(({ page }, i) => (async () => { for (const w of fillers.slice(0, 2 + (i % 3))) { await type(page, w); await page.waitForTimeout(150); } })()));
  if (round === 1) { await tv.waitForTimeout(900); await shot(tv, '32-tv-wordle'); await shot(phones[2].page, '37-small-phone-wordle'); }
  // Alex solves it by reading the colors off the screen, like a person would.
  let options = WORDLE_WORDS;
  for (let guess = 0; guess < 6; guess++) {
    const rows = await marksOn(captain.page);
    options = WORDLE_WORDS.filter((w) => rows.every((r) => mark(r.word, w) === r.marks && r.word !== w));
    await type(captain.page, rows.length ? bestGuess(options) : opener);
    await captain.page.waitForFunction((n) => document.querySelectorAll('.board .tiles .g, .board .tiles .y, .board .tiles .x').length >= n * 5 || document.querySelector('.wordle-done'), rows.length + 1);
    if (round === 1 && guess === 1) { await captain.page.waitForTimeout(1000); await shot(captain.page, '33-phone-wordle'); }
    if (await captain.page.locator('.wordle-done').count()) break;
    // The keyboard shows the best thing known about each letter, and darkens the ones that are not in the word.
    const best = {};
    for (const r of await marksOn(captain.page)) [...r.word].forEach((c, i) => { if (!best[c] || 'xyg'.indexOf(r.marks[i]) > 'xyg'.indexOf(best[c])) best[c] = r.marks[i]; });
    const keys = await captain.page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.keys button:not(.wide)')].map((b) => [b.textContent, ['g', 'y', 'x'].find((m) => b.classList.contains(m)) ?? ''])));
    for (const [c, mark] of Object.entries(keys)) assert.equal(mark, best[c] ?? '', `key ${c}`);
  }
  await captain.page.getByText('You got it first').waitFor();
  await tv.getByText('1 solved it so far').waitFor();
  await tv.getByText('1 of 6 finished').waitFor();
  for (const page of [tv, ...phones.map((p) => p.page)]) assert.equal(await page.locator('.timer').count(), 0, 'no clock anywhere');
  if (round === 1) await shot(captain.page, '34-phone-wordle-solved');
  assert.equal(await second.page.getByRole('button', { name: 'End this round' }).count(), 0);
  // Alex is done, so the captain's buttons are back on their phone. Odd rounds end from there, even ones from the TV.
  await (round % 2 ? captain.page : tv).getByRole('button', { name: 'End this round' }).click();
  await tv.getByText('Alex got it first').waitFor();
  if (round === 1) { await tv.waitForTimeout(1100); await shot(tv, '35-tv-wordle-result'); await shot(second.page, '36-phone-wordle-result'); }
  await lead(round < 3 ? 'Next word' : 'See the scores');
}
}

if (PART === 'charades') {
await lead(/Reverse Charades/);
await lead('Start');
for (let turn = 1; turn <= 6; turn++) {
  await tv.getByText(`Turn ${turn} of 6`).waitFor();
  if (turn === 1) { await shot(tv, '40-tv-charades-ready'); await shot(captain.page, '41-phone-charades-ready'); }
  let ready = [];
  for (let i = 0; i < 20 && ready.filter(Boolean).length !== 1; i++) { // phones hear about the new turn a moment after the TV
    await tv.waitForTimeout(100);
    ready = await Promise.all(phones.map(({ page }) => page.getByRole('button', { name: 'I am ready' }).count()));
  }
  assert.equal(ready.filter(Boolean).length, 1, 'exactly one guesser');
  const guesser = phones[ready.indexOf(1)];
  await guesser.page.getByRole('button', { name: 'I am ready' }).click();
  await guesser.page.getByText('Eyes up').waitFor();
  const actors = [];
  await tv.getByText('is guessing').waitFor();
  await tv.waitForTimeout(300);
  for (const phone of phones) if (await phone.page.getByRole('button', { name: 'Got it' }).count()) actors.push(phone);
  assert.equal(actors.length, 2, 'three to a team, one of them guessing');
  for (let n = 0; n < 3; n++) {
    const word = await actors[0].page.locator('.charade strong').innerText();
    await actors[1].page.waitForFunction((w) => document.querySelector('.charade strong')?.textContent === w, word, { timeout: 2000 }); // both phones agree
    assert.ok(!(await guesser.page.locator('body').innerText()).includes(word), 'guesser must not see the word');
    assert.ok(!(await tv.locator('body').innerText()).includes(word), 'the big screen must not show the word');
    if (turn === 1 && n === 1) { await shot(tv, '42-tv-charades-act'); await actors[0].page.waitForTimeout(950); await shot(actors[0].page, '43-phone-charades-act'); await shot(guesser.page, '44-phone-charades-guesser'); }
    await actors[n % 2].page.getByRole('button', { name: n === 2 ? 'Skip' : 'Got it' }).click();
    await actors[0].page.waitForFunction((old) => document.querySelector('.charade strong')?.textContent !== old, word);
  }
  await tv.getByRole('button', { name: 'End this turn' }).click();
  await tv.getByText('The words').waitFor();
  if (turn === 1) await shot(tv, '45-tv-charades-tally');
  await lead(turn < 6 ? 'Next turn' : 'See the scores');
}
}

if (PART === 'sketch') {
const ring = (x, y, r) => Array.from({ length: 19 }, (_, i) => [x + r * Math.cos((i / 18) * 2 * Math.PI), y + r * Math.sin((i / 18) * 2 * Math.PI)]);
const art = [
  [['Green', 'Thick', [[0.5, 0.15], [0.25, 0.75], [0.75, 0.75], [0.5, 0.15]]], ['Brown', 'Thick', [[0.5, 0.78], [0.5, 0.92]]], ['Yellow', 'Thick', [[0.5, 0.12]]]],
  [['Blue', 'Medium', ring(0.5, 0.65, 0.22)], ['Blue', 'Medium', ring(0.5, 0.3, 0.14)], ['Orange', 'Medium', [[0.5, 0.3], [0.62, 0.33]]]],
  [['Red', 'Thick', ring(0.5, 0.5, 0.3)], ['Black', 'Medium', [[0.4, 0.42]]], ['Black', 'Medium', [[0.6, 0.42]]], ['Black', 'Thin', [[0.35, 0.6], [0.5, 0.7], [0.65, 0.6]]]],
];
const draw = async (page, picture) => {
  const box = await page.locator('canvas').boundingBox();
  for (const [color, size, points] of picture) {
    await page.getByRole('button', { name: color, exact: true }).click();
    await page.getByRole('button', { name: size, exact: true }).click();
    const at = ([x, y]) => [box.x + x * box.width, box.y + y * box.height];
    await page.mouse.move(...at(points[0]));
    await page.mouse.down();
    for (const p of points.slice(1)) await page.mouse.move(...at(p), { steps: 3 });
    await page.mouse.up();
  }
};
const inked = (page) => page.evaluate(() => { const c = document.querySelector('canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 40) if (d[i] < 250 || d[i + 1] < 240) n++; return n; });
await lead(/Sketch-Off/);
await shot(tv, '50-tv-sketch-intro');
await lead('Start');
for (let round = 1; round <= 3; round++) {
  await tv.getByText(`Drawing ${round} of 3`).waitFor();
  await all(({ page }) => page.locator('canvas').waitFor());
  await all(({ page }, i) => draw(page, art[(i + round) % 3]));
  if (round === 1) {
    const before = await inked(second.page);
    assert.ok(before > 500, 'ink shows on the pad');
    await second.page.getByRole('button', { name: 'Clear' }).click();
    assert.equal(await inked(second.page), 0);
    await second.page.getByRole('button', { name: 'Undo' }).click();
    assert.ok(Math.abs(await inked(second.page) - before) < before / 100, 'undo brings back a cleared page');
    await second.page.waitForTimeout(300);
    await second.page.reload();
    await second.page.locator('canvas').waitFor();
    await second.page.waitForFunction(() => !document.querySelector('.tools .primary')?.disabled);
    assert.ok(Math.abs(await inked(second.page) - before) < before / 100, 'a reload keeps the drawing');
    await shot(captain.page, '51-phone-sketch'); await shot(phones[2].page, '52-small-phone-sketch');
    await phones[3].page.getByRole('button', { name: 'Done' }).click();
    await tv.getByText('1 of 6 finished').waitFor();
    await shot(tv, '53-tv-sketch-draw');
    await phones[3].page.getByRole('button', { name: 'Keep drawing' }).click();
  }
  await all(({ page }) => page.getByRole('button', { name: 'Done' }).click());
  await tv.locator('.hang .frame').nth(5).waitFor();
  await tv.waitForFunction(() => [...document.querySelectorAll('.art')].every((i) => i.complete && i.naturalWidth > 0));
  const hung = await tv.locator('.hang').innerText();
  assert.ok(!NAMES.some((n) => hung.includes(n)), 'no names while voting');
  await all(async ({ page }) => { await page.locator('.hangings button').nth(5).waitFor(); assert.equal(await page.locator('.hangings button:disabled').count(), 1, 'only your own is off limits'); });
  if (round === 1) { await shot(tv, '54-tv-sketch-vote'); await shot(second.page, '55-phone-sketch-vote'); }
  await all(({ page }) => page.locator('.hangings button:not(:disabled)').first().click());
  await tv.locator('.podium').waitFor();
  await tv.waitForTimeout(300);
  if (round === 1) { await shot(tv, '56-tv-sketch-result'); await shot(captain.page, '57-phone-sketch-result'); }
  await lead(round < 3 ? 'Next drawing' : 'See the scores');
}
}

if (PART === 'trivia') {
// The big screen decides who is admin, and it sticks.
const EVERY = Object.keys(GAMES).length;
const buttons = (page, n) => page.waitForFunction((want) => document.querySelectorAll('.stack .game').length === want, n);
await tv.getByLabel('Admin').selectOption({ label: 'Bartholomew J' });
await buttons(second.page, EVERY); await buttons(captain.page, 0);
await tv.reload(); await tv.getByLabel('Admin').waitFor();
assert.equal(await tv.getByLabel('Admin').inputValue(), '=Bartholomew J');
await shot(tv, '03-tv-lobby-admin');
await tv.getByLabel('Admin').selectOption({ label: 'Big screen only' });
await buttons(second.page, 0);
await tv.getByLabel('Admin').selectOption({ label: 'Alex' });
await buttons(captain.page, EVERY);
await captain.page.reload(); await buttons(captain.page, EVERY);
await lead(/Bible Trivia/);
await shot(tv, '70-tv-trivia-intro');
await lead('Start');
const step = async (page, well) => {
  const q = await page.locator('.trivia-card .question').innerText();
  const { a, ref } = TRIVIA.find((t) => t.q === q);
  const options = (await page.locator('.choices button').allInnerTexts()).map((t) => t.replace(/^[ABCD]\s*/, '').trim());
  await page.locator('.choices button').nth(options.findIndex((o) => (o === a[0]) === well)).click();
  await page.getByRole('heading', { name: well ? 'Correct' : 'Not quite' }).waitFor();
  assert.equal((await page.locator('.choices .right').innerText()).replace(/^[ABCD]\s*/, '').trim(), a[0]);
  assert.ok((await page.locator('.verdict p').innerText()).startsWith(ref));
  return q;
};
const onward = async (page) => { const before = await page.locator('.kicker').first().innerText(); await page.locator('.verdict .primary').click(); await page.waitForFunction((t) => document.querySelector('.kicker')?.textContent !== t || document.querySelector('.missed, .gain'), before); };
await all(({ page }) => page.locator('.trivia-card').waitFor());
await shot(phones[2].page, '72-small-phone-trivia-ask');
// Alex races ahead while everyone else sits on question one.
for (let i = 0; i < 10; i++) {
  await step(captain.page, i !== 4);
  if (i === 4) await shot(captain.page, '71-phone-trivia-wrong');
  if (i === 9) assert.equal(await captain.page.locator('.controls').count(), 0, 'the admin just plays');
  await onward(captain.page);
}
await captain.page.getByText('You are finished. 5 still going.').waitFor();
await captain.page.getByRole('button', { name: 'Finish now' }).waitFor();
await second.page.getByText('Question 1 of 10').waitFor();
await tv.getByText('1 of 6 finished').waitFor();
assert.equal(await tv.locator('.timer').count(), 0);
await second.page.reload(); // a reload keeps your place
await second.page.getByText('Question 1 of 10').waitFor();
await Promise.all(phones.slice(1).map(async ({ page }, p) => {
  for (let i = 0; i < 10; i++) {
    await step(page, (i + p) % 3 !== 0);
    if (p === 1 && i === 3) { await shot(page, '74-small-phone-trivia-right'); await shot(tv, '73-tv-trivia-play'); }
    if (p < 4 || i < 9) await onward(page);
  }
}));
await tv.getByText('5 of 6 finished').waitFor();
await onward(phones[5].page);
await tv.getByRole('heading', { name: 'Alex wins' }).waitFor();
await tv.getByText('Toughest question').waitFor();
await captain.page.getByText('+900 points').waitFor();
await shot(tv, '75-tv-trivia-results'); await shot(second.page, '76-phone-trivia-results');
await lead('Ten more questions');
await captain.page.getByText('Question 1 of 10').waitFor();
await tv.getByRole('button', { name: 'End game' }).click();
}

const spy = async () => { // follows the fast updates the TV gets
  const ws = new WebSocket(`ws://localhost:${PORT}/ws?role=host`);
  const seen = { tick: null, view: null };
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'tick') { seen.tick = m; seen.onTick?.(m); } if (m.t === 'view') seen.view = m.view; });
  await new Promise((r) => ws.once('open', r));
  return seen;
};
const press = (page, selector) => page.evaluate((sel) => document.querySelector(sel)?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 9 })), selector);

if (PART === 'snow') {
const seen = await spy();
await lead(/Snowball Fight/);
await shot(tv, '80-tv-snow-intro');
await lead('Start');
await tv.getByText('Find yourself').waitFor();
await tv.waitForTimeout(400);
await shot(tv, '81-tv-snow-countdown'); await shot(second.page, '82-phone-snow-countdown');
await tv.getByText('6 standing').waitFor();
const id = seen.view.players.find((p) => p.name === 'Alex').id;
const where = () => seen.tick.f[id];
const box = await captain.page.locator('.stick').boundingBox();
const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
await captain.page.waitForTimeout(150);
const before = [...where()];
const [toX, toY] = [Math.sign(800 - before[0]) || 1, Math.sign(450 - before[1]) || 1]; // toward the middle
await captain.page.mouse.move(cx, cy); await captain.page.mouse.down(); await captain.page.mouse.move(cx + toX * 90, cy + toY * 40, { steps: 4 });
await captain.page.waitForTimeout(500);
const moving = [...where()];
assert.ok((moving[0] - before[0]) * toX > 60, `dragging moves you: ${before[0]} to ${moving[0]}`);
await press(captain.page, '.throw');
let thrown = 0;
for (let i = 0; i < 12 && !thrown; i++) { thrown = seen.tick.b.length; await captain.page.waitForTimeout(25); }
assert.ok(thrown > 0, 'a throw puts a snowball in the air');
await captain.page.mouse.up();
await captain.page.waitForTimeout(250);
const stopped = [...where()]; await captain.page.waitForTimeout(250);
assert.ok(Math.abs(where()[0] - stopped[0]) < 6, 'letting go stops you');
{ // Two real fingers: one drags the whole time, the other holds, lets go, then taps.
  const sent = [];
  await second.page.evaluate(() => { window.sent = []; const { send } = WebSocket.prototype; WebSocket.prototype.send = function (d) { window.sent.push(JSON.parse(d)); return send.call(this, d); }; });
  const cdp = await second.page.context().newCDPSession(second.page);
  const s = await second.page.locator('.stick').boundingBox(); const t = await second.page.locator('.throw').boundingBox();
  const L = (a) => ({ x: s.x + s.width / 2 + 55 * Math.cos(a), y: s.y + s.height / 2 + 55 * Math.sin(a), id: 1 }); const R = { x: t.x + t.width / 2, y: t.y + t.height / 2, id: 2 };
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const mine = seen.view.players.find((p) => p.name === second.name).id;
  const flush = async (label) => { sent.push([label, await second.page.evaluate(() => window.sent.splice(0))]); };
  await touch('touchStart', [{ ...L(0), x: s.x + s.width / 2 }]); await touch('touchMove', [L(0)]); await touch('touchStart', [L(0), R]);
  const from = [...seen.tick.f[mine]]; let path = 0; let at = from;
  for (let i = 1; i <= 24; i++) { await touch('touchMove', [L(i / 7), R]); await second.page.waitForTimeout(40); path += Math.hypot(seen.tick.f[mine][0] - at[0], seen.tick.f[mine][1] - at[1]); at = [...seen.tick.f[mine]]; if (i === 12) await shot(second.page, '84-phone-snow-both'); }
  await flush('hold');
  await touch('touchEnd', [R]); await touch('touchMove', [L(4)]); await second.page.waitForTimeout(80); await flush('release');
  await touch('touchStart', [L(4), R]); await touch('touchEnd', [R]); await touch('touchMove', [L(5)]); await second.page.waitForTimeout(80); await flush('tap');
  await touch('touchEnd', []); await second.page.waitForTimeout(80); await flush('up');
  const [hold, release, tap, up] = sent.map(([, m]) => m); const fires = (list) => list.filter((m) => m.t === 'fire').map((m) => m.on);
  if (seen.view.scene.phase === 'play' && seen.tick.f[mine][4]) {
    assert.deepEqual([fires(hold), fires(release), fires(tap), fires(up)], [[true], [false], [true, false], []]);
    assert.ok(hold.filter((m) => m.t === 'move').length > 8 && path > 120, `running the whole time: ${Math.round(path)}`);
    assert.ok(release.some((m) => m.t === 'move'), 'lifting the throwing finger does not stop the drag');
    assert.deepEqual(up.filter((m) => m.t === 'move').map((m) => [m.x, m.y]), [[0, 0]]);
  } else console.log('hit too often to judge the two-finger part');
}
for (let i = 0; i < 400 && seen.view.scene.phase === 'play'; i++) {
  await all(({ page }) => press(page, '.throw'));
  if (i === 3) { await shot(tv, '83-tv-snow'); await shot(second.page, '84-phone-snow'); await shot(phones[2].page, '85-small-phone-snow'); }
  const outPhone = !shot.out && (await Promise.all(phones.map(({ page }) => page.locator('.snowpad.out').count()))).findIndex(Boolean);
  if (outPhone !== false && outPhone >= 0) { shot.out = true; await shot(phones[outPhone].page, '86-phone-snow-out'); await shot(tv, '87-tv-snow-storm'); }
  await tv.waitForTimeout(60);
}
await tv.getByText('wins the round').waitFor();
await shot(tv, '88-tv-snow-round');
await tv.getByText('Round 2 of 3').waitFor();
await tv.getByRole('button', { name: 'End game' }).click();
}

const watchSends = (page) => page.evaluate(() => { window.sent = []; const { send } = WebSocket.prototype; WebSocket.prototype.send = function (d) { window.sent.push(JSON.parse(d)); return send.call(this, d); }; });
const until = async (test, what, ms = 25_000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (test()) return; await tv.waitForTimeout(15); } throw new Error(`Timed out waiting for ${what}`); };

if (PART === 'slice') {
const seen = await spy();
await lead(/Present Slice/);
await shot(tv, '110-tv-slice-intro'); await shot(second.page, '111-phone-slice-intro');
await lead('Start');
await captain.page.getByText('Slice the presents').waitFor();
await tv.waitForTimeout(300); await shot(tv, '112-tv-slice-countdown'); await shot(phones[2].page, '113-small-phone-slice-countdown');
const idOf = (name) => seen.view.players.find((p) => p.name === name).id;
await watchSends(second.page);
const cdp = await second.page.context().newCDPSession(second.page);
const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
const size = second.page.viewportSize();
for (let round = 1; round <= 3; round++) {
  await until(() => seen.view.scene.phase === 'play' && seen.view.scene.round === round, `round ${round}`);
  const { items, startAt } = seen.view.scene;
  // Five phones swipe by themselves. Each one is a little less careful than the last, and Cam does not mind coal.
  const bots = all(({ page }, n) => page === second.page ? null : page.evaluate(async ([list, begin, bot]) => {
    const el = document.querySelector('.slicepad');
    const fire = (type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 5, clientX: x, clientY: y, buttons: 1 }));
    const frame = () => new Promise(requestAnimationFrame);
    for (const [i, [at, ms, from, to, height, kind]] of list.entries()) {
      if ((kind === 'coal' && bot !== 2) || (i + bot) % (bot + 1) > 1) continue;
      while (Date.now() - begin < at + ms * 0.42) { if (!document.querySelector('.slicepad canvas')) return; await frame(); }
      const p = (Date.now() - begin - at) / ms;
      if (p > 0.85) continue;
      const [x, y] = [(from + (to - from) * p) * innerWidth, (1.12 - 4 * height * p * (1 - p)) * innerHeight];
      // Alex looks before swiping, and leaves a present alone when coal is right beside it.
      const risky = list.some(([a, m, f, g, h, k]) => { const q = (Date.now() - begin - a) / m; return k === 'coal' && q > 0 && q < 1 && Math.abs((f + (g - f) * q) * innerWidth - x) < 130 && Math.abs((1.12 - 4 * h * q * (1 - q)) * innerHeight - y) < 90; });
      if (bot === 0 && risky) continue;
      fire('pointerdown', x - 45, y - 12); await frame(); fire('pointermove', x, y); await frame(); fire('pointermove', x + 45, y + 12); fire('pointerup', x + 45, y + 12);
    }
  }, [items, startAt, n]));
  if (round === 1) { // real touches from the browser: a slow drag cuts nothing, a swipe does, and a lifted finger is done
    const spot = (i, ahead = 0) => { const a = presentAt(items[i], Date.now() - startAt + ahead); return { x: a.x * size.width, y: a.y * size.height }; };
    const mid = (i) => until(() => Date.now() - startAt > items[i][0] + items[i][1] * 0.45, 'a present in the air');
    const good = items.map((_, i) => i).filter((i) => items[i][5] !== 'coal');
    await mid(good[0]);
    const slow = spot(good[0]); await touch('touchStart', [{ x: slow.x - 6, y: slow.y, id: 1 }]);
    for (let k = 0; k < 6; k++) { await touch('touchMove', [{ x: slow.x - 6 + k, y: slow.y, id: 1 }]); await second.page.waitForTimeout(16); }
    await touch('touchEnd', []);
    assert.equal(await second.page.evaluate(() => window.sent.filter((m) => m.t === 'cut').length), 0, 'resting a finger is not a slice');
    let tried = 0;
    for (const i of good.slice(1)) {
      if (Date.now() - startAt > items[i][0] + items[i][1] * 0.6) continue;
      await mid(i); const a = spot(i, 12); tried++;
      await touch('touchStart', [{ x: Math.max(4, a.x - 80), y: a.y + 10, id: 1 }]); await touch('touchMove', [{ x: a.x, y: a.y, id: 1 }]); await touch('touchMove', [{ x: Math.min(size.width - 4, a.x + 80), y: a.y - 10, id: 1 }]);
      if (tried === 3) { await shot(second.page, '114-phone-slice'); await shot(tv, '115-tv-slice'); await shot(phones[2].page, '116-small-phone-slice'); }
      await touch('touchEnd', []);
    }
    const mine = await second.page.evaluate(() => window.sent.filter((m) => m.t === 'cut').length);
    assert.ok(tried >= 5 && mine >= tried * 0.7, `real swipes cut ${mine} presents in ${tried} tries`);
    await second.page.waitForTimeout(300);
    const shown = Number(await second.page.locator('.standing strong').innerText().catch(() => '-1'));
    if (shown >= 0) assert.equal(shown, seen.tick.p[idOf(second.name)], 'the phone shows the score the server kept');
  }
  if (round === 2) { await phones[2].page.locator('.thaw').waitFor({ timeout: 12_000 }); await shot(phones[2].page, '117-small-phone-slice-coal'); await shot(tv, '118-tv-slice-round2'); }
  await bots;
  if (round < 3) { await until(() => seen.view.scene.phase === 'roundend', 'the end of the round'); await tv.waitForTimeout(500); await shot(tv, `119-tv-slice-round${round}-end`); await shot(second.page, '120-phone-slice-round-end'); }
}
await tv.getByText('has the sharpest blade').waitFor({ timeout: 15_000 });
const { ranking } = seen.view.scene;
const rowOf = (name) => ranking.find((r) => r.id === idOf(name));
console.log(ranking.map((r) => `${seen.view.players.find((p) => p.id === r.id).name} ${r.score} (${r.cuts} cut, ${r.coal} coal, best ${r.best})`).join(', '));
assert.ok(rowOf('Alex').score > rowOf('Cam').score, 'the careful one beats the one who hits coal');
assert.ok(ranking.find((r) => r.id === idOf('Cam')).coal > 0);
await shot(tv, '121-tv-slice-results'); await shot(captain.page, '122-phone-slice-results');
await lead('Pick another game');
}

if (PART === 'flick') {
const seen = await spy();
await lead(/Snowball Flick/);
await shot(tv, '130-tv-flick-intro');
await lead('Start');
await captain.page.getByText('Find this on the TV').waitFor();
await tv.waitForTimeout(300); await shot(tv, '131-tv-flick-countdown'); await shot(second.page, '132-phone-flick-countdown');
await until(() => seen.view.scene.phase === 'play' && seen.tick?.g?.length > 3, 'targets');
const idOf = (name) => seen.view.players.find((p) => p.name === name).id;
const clock = () => Date.now() - seen.view.scene.startAt;
/** The thumb speed that would hit a target, allowing for the time the flick itself takes. */
const aim = (id, g, early) => {
  const from = seen.view.scene.spots[id]; const y = middleOf(g[2]); const v = speedFor(powerFor(y));
  const { ms } = throwFrom(from, 0, v); const x = targetX(g, clock() + early + ms);
  const slope = (x - from) / (FIELD.hand - y); const up = v / Math.hypot(1, slope);
  return { across: slope * up, up, x };
};
const taken = new Set(); // one ball per target, so a miss is a real miss and not a race somebody lost
const choose = (id) => seen.tick.g.filter((g) => g[1] !== 'santa' && !taken.has(g[0]) && clock() + 1100 < g[5] + g[6]).map((g) => ({ g, ...aim(id, g, 110) })).filter((a) => a.x > 60 && a.x < 1540 && Math.abs(a.across) < a.up * 1.6)[0];
const flickOn = (page, { across, up }) => page.evaluate(([vx, vy]) => new Promise((done) => {
  const el = document.querySelector('.flickpad'); const [x, y] = [innerWidth / 2, innerHeight * 0.78];
  const fire = (type, dx, dy) => el?.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 5, clientX: x + dx, clientY: y - dy, buttons: 1 }));
  const begin = performance.now(); fire('pointerdown', 0, 0);
  const step = () => { const s = (performance.now() - begin) / 1000; fire('pointermove', vx * s, vy * s); if (s < 0.075) requestAnimationFrame(step); else { fire('pointerup', vx * s, vy * s); done(); } };
  requestAnimationFrame(step);
}), [across, up]);
{ // Real touches: a careful drag that stops throws nothing, a flick throws at the speed of the thumb.
  await watchSends(second.page);
  const cdp = await second.page.context().newCDPSession(second.page);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const at = (y) => [{ x: 200, y, id: 1 }];
  const flicks = () => second.page.evaluate(() => window.sent.filter((m) => m.t === 'flick'));
  await touch('touchStart', at(620)); for (let y = 600; y >= 460; y -= 20) await touch('touchMove', at(y));
  await shot(second.page, '133-phone-flick-hold'); await second.page.waitForTimeout(150); await touch('touchEnd', []);
  assert.equal((await flicks()).length, 0, 'stopping before letting go is not a flick');
  await touch('touchStart', at(620));
  const begin = Date.now(); let y = 620; let ended = begin;
  while (Date.now() - begin < 110) { y = 620 - (Date.now() - begin) * 1.5; await touch('touchMove', at(y)); ended = Date.now(); await second.page.waitForTimeout(8); }
  await touch('touchEnd', []);
  const [real] = await flicks(); const speed = ((620 - y) / (ended - begin)) * 1000;
  assert.ok(real && Math.abs(real.y / speed - 1) < 0.35, `measured ${real?.y} px a second for a real ${Math.round(speed)}`);
}
let thrown = 0;
const landed = [];
const plan = [];
seen.onTick = (tick) => landed.push(...tick.e);
const shots = {};
for (const end = Date.now() + 6000; Date.now() < end && seen.view.scene.phase === 'play';) {
  await all(async ({ name, page }) => { const a = choose(idOf(name)); if (a) { thrown++; taken.add(a.g[0]); plan.push({ by: idOf(name), id: a.g[0], kind: a.g[1], x: Math.round(a.x), y: middleOf(a.g[2]) }); await flickOn(page, a); }
  });
  if (thrown > 12 && !shots.play) { shots.play = 1; await tv.waitForTimeout(260); await shot(tv, '134-tv-flick'); await tv.waitForTimeout(420); await shot(second.page, '135-phone-flick'); await shot(phones[2].page, '136-small-phone-flick'); }
  await tv.waitForTimeout(280);
}
const total = Object.values(seen.tick.p).reduce((a, b) => a + b, 0);
await tv.waitForTimeout(900); // the last balls come down
const off = plan.map((a) => { const e = landed.filter((b) => b[4] === a.by).sort((b, c) => Math.hypot(b[2] - a.x, b[3] - a.y) - Math.hypot(c[2] - a.x, c[3] - a.y))[0]; return e ? Math.round(Math.hypot(e[2] - a.x, e[3] - a.y)) : null; });
const hits = plan.filter((a) => landed.some((e) => e[1] === a.id && e[4] === a.by)).length;
console.log(`landed this far from the aim: ${off.join(' ')}; ${landed.length} landings`);
console.log(`${hits} hits from ${thrown} aimed flicks, ${total} points`);
assert.ok(thrown >= 15 && hits >= thrown * 0.75, `aimed flicks hit things: ${hits} of ${thrown}`);
await until(() => seen.view.scene.phase === 'roundend', 'the end of the round'); await tv.waitForTimeout(400);
await shot(tv, '137-tv-flick-round'); await shot(captain.page, '138-phone-flick-round');
await until(() => seen.view.scene.phase === 'play' && seen.view.scene.round === 3, 'round 3', 30_000);
// Every word this label can show stays in one piece, on the smallest phone too.
for (const { name, page } of phones.slice(0, 3)) {
  const broken = await page.evaluate((labels) => {
    const copy = document.querySelector('.landed').cloneNode(true);
    document.querySelector('.flickpad').append(copy);
    const h1 = copy.querySelector('h1'); const range = document.createRange(); const out = [];
    for (const label of labels) {
      h1.textContent = label;
      for (const { 0: word, index } of label.matchAll(/\S+/g)) { range.setStart(h1.firstChild, index); range.setEnd(h1.firstChild, index + word.length); if (range.getClientRects().length > 1) out.push(word); }
    }
    copy.remove();
    return out;
  }, ['Snowman', 'Gingerbread', 'Bell', 'Golden reindeer', 'That was Santa', 'Over the hills', 'Flick harder', 'Missed', 'Flick up', 'Flick it, then let go']);
  assert.deepEqual(broken, [], `split over two lines on ${name}'s phone`);
}
await tv.waitForTimeout(3000); await shot(tv, '139-tv-flick-round3');
await tv.getByText('has the best arm').or(tv.getByRole('heading', { name: / tie$/ })).waitFor({ timeout: 25_000 });
await shot(tv, '140-tv-flick-results'); await shot(captain.page, '141-phone-flick-results');
await lead('Pick another game');
}

if (PART === 'duel') {
const seen = await spy();
await lead(/Quick Draw/);
await lead('Start');
const shots = {};
const reacted = new Set();
for (const end = Date.now() + 45_000; Date.now() < end;) {
  const { scene } = seen.view;
  if (scene.phase === 'results') break;
  if (scene.phase === 'ready' && scene.first && !shots.ready) { shots.ready = 1; await tv.getByText('vs', { exact: true }).waitFor(); await shot(tv, '90-tv-duel-ready'); const fan = phones.find(({ name }) => ![scene.a, scene.b].includes(seen.view.players.find((p) => p.name === name).id)); await fan.page.locator('.ballot button').first().click(); await fan.page.locator('.ballot .picked').waitFor(); await shot(fan.page, '91-phone-duel-bet'); }
  if (scene.phase === 'go' && !reacted.has(seen.view.sceneId)) {
    reacted.add(seen.view.sceneId);
    const [a, b] = [scene.a, scene.b].map((x) => phones.find(({ name }) => seen.view.players.find((p) => p.id === x).name === name).page);
    await Promise.all([a, b].map((page, n) => page.evaluate((wait) => new Promise((done) => { const look = () => { if (document.querySelector('.draw.go img')) setTimeout(() => { document.querySelector('.draw').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); done(); }, wait); else if (!document.querySelector('.draw.wait, .draw.go')) done(); else requestAnimationFrame(look); }; look(); }), 180 + n * 110)));
  }
  if (scene.phase === 'wait' && scene.show && !shots.wait) { shots.wait = 1; const duelist = phones.find(({ name }) => seen.view.players.find((p) => p.id === scene.a).name === name); await shot(duelist.page, '95-phone-duel-decoy'); }
  if (scene.phase === 'point' && !shots.point) { shots.point = 1; await tv.waitForTimeout(120); await shot(tv, '92-tv-duel-point'); }
  await tv.waitForTimeout(15);
}
await tv.getByText('is the quickest draw').waitFor();
assert.equal(seen.view.scene.ranking.reduce((n, r) => n + r.wins, 0), 5, 'six players, five matches');
assert.ok(seen.view.scene.fastest.ms >= 150 && seen.view.scene.fastest.ms < 330, `phones time themselves: ${seen.view.scene.fastest.ms}`);
await shot(tv, '93-tv-duel-results'); await shot(captain.page, '94-phone-duel-results');
await lead('New tournament');
await tv.getByText('vs', { exact: true }).waitFor(); // jumping the gun loses the point
for (let i = 0; i < 100 && seen.view.scene.phase !== 'ready'; i++) await tv.waitForTimeout(10);
const hasty = phones.find(({ name }) => seen.view.players.find((p) => p.id === seen.view.scene.a).name === name);
await hasty.page.evaluate(() => new Promise((done) => { const look = () => { const el = document.querySelector('.draw.wait'); if (el) { el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); done(); } else requestAnimationFrame(look); }; look(); }));
await hasty.page.getByRole('heading', { name: 'Too early' }).waitFor();
await tv.getByText('jumped the gun').waitFor();
await tv.getByRole('button', { name: 'End game' }).click();
}

if (PART === 'tug') {
const seen = await spy();
await lead(/Tug of War/);
await lead('Start');
await tv.getByText('Find your team').waitFor();
await shot(tv, '96-tv-tug-teams');
for (let round = 1; round <= 2; round++) {
  await all(({ page }) => page.locator('.tugpad .beat').waitFor());
  for (let i = 0; i < 400 && seen.view.scene.phase !== 'pull'; i++) await tv.waitForTimeout(20);
  // Team Naughty taps when it sees the beat land. Team Nice mashes.
  await all(({ name, page }) => {
    const side = seen.view.scene.teams.findIndex((t) => t.ids.includes(seen.view.players.find((p) => p.name === name).id));
    return page.evaluate((mash) => {
      const hit = () => document.querySelector('.beat')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      if (mash) { const id = setInterval(hit, 90); setTimeout(() => clearInterval(id), 40000); window.stopMash = () => clearInterval(id); return; }
      let high = false;
      const look = () => { const pulse = Number(document.querySelector('.tugpad')?.style.getPropertyValue('--pulse') || 0); if (pulse > 0.5 && !high) hit(); high = pulse > 0.3; if (document.querySelector('.tugpad')) requestAnimationFrame(look); };
      if (!window.looking) { window.looking = true; look(); }
    }, side === 1);
  });
  if (round === 1) { await tv.waitForTimeout(5200); await shot(tv, '97-tv-tug'); await shot(captain.page, '98-phone-tug'); await shot(phones[2].page, '99-small-phone-tug'); assert.ok(seen.tick.rope < -5, `the steady team is winning: ${seen.tick.rope}`); }
  await tv.getByText('Team Naughty takes it').waitFor({ timeout: 30_000 });
  await all(({ page }) => page.evaluate(() => window.stopMash?.()));
}
await tv.getByText('Team Naughty wins 2 to 0').waitFor();
await shot(tv, '100-tv-tug-results'); await shot(captain.page, '101-phone-tug-results');
await lead('Pick another game');
}

await tv.getByRole('heading', { name: 'Scores' }).waitFor();
await shot(tv, `26-tv-scores-${PART}`);
await tv.getByRole('button', { name: /Crown the winner/ }).click();
await tv.getByText('wins Christmas').waitFor();
await shot(tv, `27-tv-finale-${PART}`);
await browser.close();
assert.deepEqual(errors, []);
console.log(`${PART}: played start to finish with ${phones.length} phones and no page errors.`);
process.exit(0); // open sockets would keep this running
