// The server as it runs online: everything from outside is untrusted, and the big screen needs its key.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import WebSocket from 'ws';

const PORT = 4541;
let server;
before(async () => {
  server = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], { env: { ...process.env, PORT, PUBLIC_URL: 'https://party.example', HOST_KEY: 'sesame', PARTY_STATE: JSON.stringify({ at: Date.now(), admin: 'Bee', players: [{ id: 'bee1', token: 'bee-token', name: 'Bee', color: '#C0392B', motif: 'deer', score: 75 }] }) }, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((r) => server.stdout.once('data', r));
});
after(() => server.kill());

const open = async (query = '') => { const ws = new WebSocket(`ws://localhost:${PORT}/ws${query}`); ws.on('error', () => {}); await new Promise((r) => ws.once('open', r)); return ws; };
const next = (ws) => new Promise((r) => ws.once('message', (d) => r(JSON.parse(d))));
const raw = (text) => new Promise((r) => { const s = connect(PORT, 'localhost', () => s.write(text)); let out = ''; s.on('data', (d) => { out += d; }); s.on('close', () => r(out)); s.on('error', () => r(out)); });

test('the big screen needs its key, even from the same machine', async () => {
  for (const query of ['?role=host', '?role=host&key=wrong', '?role=host&key=']) {
    const ws = await open(query);
    let messages = 0;
    ws.on('message', () => messages++);
    assert.equal(await new Promise((r) => ws.once('close', r)), 4003);
    assert.equal(messages, 0);
  }
});

test('the QR code uses the permanent address, with no home network link', async () => {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws?role=host&key=sesame`);
  const { view } = await next(ws);
  assert.equal(view.links.online.url, 'https://party.example');
  assert.equal(view.links.wifi, null);
  ws.close();
});

test('junk requests and messages do not take the party down', async () => {
  assert.match(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'), /^HTTP\/1\.1 400/);
  await raw('nonsense\r\n\r\n');
  for (const path of ['/../server.js', '/%2e%2e/server.js', '/.env', '/node_modules/ws/package.json', '/%']) assert.match(await raw(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 404/, path);
  const ws = await open();
  for (const junk of ['{', 'null', '[]', '7', '{"t":"join","name":{"toString":1,"valueOf":1}}', '{"t":"hello","token":{}}', '{"t":"control","do":"start","game":"race"}']) ws.send(junk);
  ws.send(JSON.stringify({ t: 'join', name: 'Still here' }));
  await new Promise((r) => ws.on('message', (d) => JSON.parse(d).t === 'welcome' && r()));
  assert.equal((await fetch(`http://localhost:${PORT}/`)).status, 200);
  ws.close();
});

test('after an update, a phone is signed back in by itself with its score', async () => {
  const ws = await open();
  ws.send(JSON.stringify({ t: 'hello', token: 'bee-token' }));
  const view = await new Promise((r) => ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'view') r(m.view); }));
  assert.deepEqual([view.me.name, view.me.score, view.me.captain], ['Bee', 75, true]);
  ws.close();
});

test('phones cannot appoint themselves admin or read the save', async () => {
  const ws = await open();
  const got = [];
  ws.on('message', (d) => got.push(JSON.parse(d)));
  ws.send(JSON.stringify({ t: 'join', name: 'Sneaky' }));
  ws.send(JSON.stringify({ t: 'admin', name: 'Sneaky' }));
  ws.send(JSON.stringify({ t: 'snapshot' }));
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(got.some((m) => m.t === 'view') && !got.some((m) => m.t === 'snapshot'));
  assert.equal(got.filter((m) => m.t === 'view').at(-1).view.me.captain, false);
  ws.close();
});
