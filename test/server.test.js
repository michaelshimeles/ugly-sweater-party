// The server as it runs online: everything from outside is untrusted, and host/admin screens need the key.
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
const next = (ws, pred = () => true) => new Promise((r) => {
  const onMsg = (d) => { const m = JSON.parse(d); if (pred(m)) { ws.off('message', onMsg); r(m); } };
  ws.on('message', onMsg);
});
const raw = (text) => new Promise((r) => { const s = connect(PORT, 'localhost', () => s.write(text)); let out = ''; s.on('data', (d) => { out += d; }); s.on('close', () => r(out)); s.on('error', () => r(out)); });

test('the big screen and admin site need their key, even from the same machine', async () => {
  for (const query of ['?role=host', '?role=host&key=wrong', '?role=host&key=', '?role=admin', '?role=admin&key=wrong', '?role=admin&key=']) {
    const ws = await open(query);
    let messages = 0;
    ws.on('message', () => messages++);
    assert.equal(await new Promise((r) => ws.once('close', r)), 4003);
    assert.equal(messages, 0);
  }
});

test('the QR code uses the permanent room play address, with no home network link', async () => {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws?role=host&key=sesame`);
  const { view } = await next(ws, (m) => m.t === 'view');
  assert.match(view.room.code, /^[A-Z0-9]{4}$/);
  assert.equal(view.links.online.url, `https://party.example/play/${view.room.code}`);
  assert.equal(view.links.wifi, null);
  ws.close();
});

test('junk requests and messages do not take the party down', async () => {
  assert.match(await raw('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'), /^HTTP\/1\.1 400/);
  await raw('nonsense\r\n\r\n');
  for (const path of ['/../server.js', '/%2e%2e/server.js', '/.env', '/node_modules/ws/package.json', '/%', '/play/../server.js', '/host/../server.js']) assert.match(await raw(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 404/, path);
  assert.equal((await fetch(`http://localhost:${PORT}/admin`)).status, 200);
  assert.equal((await fetch(`http://localhost:${PORT}/play/ABCD`)).status, 200);
  assert.equal((await fetch(`http://localhost:${PORT}/host/ABCD`)).status, 200);
  const ws = await open();
  for (const junk of ['{', 'null', '[]', '7', '{"t":"join","name":{"toString":1,"valueOf":1}}', '{"t":"hello","token":{}}', '{"t":"control","do":"start","game":"race"}', '{"t":"create_room","name":"Hack"}', '{"t":"close_room","code":"ABCD"}']) ws.send(junk);
  ws.send(JSON.stringify({ t: 'join', name: 'Still here' }));
  await next(ws, (m) => m.t === 'welcome');
  assert.equal((await fetch(`http://localhost:${PORT}/`)).status, 200);
  ws.close();
});

test('after an update, a phone is signed back in by itself with its score', async () => {
  const ws = await open();
  ws.send(JSON.stringify({ t: 'hello', token: 'bee-token' }));
  const { view } = await next(ws, (m) => m.t === 'view');
  assert.deepEqual([view.me.name, view.me.score, view.me.captain], ['Bee', 75, true]);
  ws.close();
});

test('phones cannot appoint themselves admin, read saves, or manage rooms', async () => {
  const ws = await open();
  const got = [];
  ws.on('message', (d) => got.push(JSON.parse(d)));
  ws.send(JSON.stringify({ t: 'join', name: 'Sneaky' }));
  ws.send(JSON.stringify({ t: 'admin', name: 'Sneaky' }));
  ws.send(JSON.stringify({ t: 'snapshot' }));
  ws.send(JSON.stringify({ t: 'snapshot_all' }));
  ws.send(JSON.stringify({ t: 'create_room', name: 'Rogue' }));
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(got.some((m) => m.t === 'view'));
  assert.ok(!got.some((m) => ['snapshot', 'snapshot_all', 'created', 'rooms'].includes(m.t)));
  assert.equal(got.filter((m) => m.t === 'view').at(-1).view.me.captain, false);
  ws.close();
});

test('admin can create a new room while keeping the previous room active and isolated', async () => {
  const admin = new WebSocket(`ws://localhost:${PORT}/ws?role=admin&key=sesame`);
  const initial = await next(admin, (m) => m.t === 'rooms');
  assert.equal(initial.rooms.length, 1);
  const firstCode = initial.rooms[0].code;

  // Create a second room from the admin host site
  admin.send(JSON.stringify({ t: 'create_room', name: 'Round Two' }));
  const created = await next(admin, (m) => m.t === 'created');
  const secondCode = created.room.code;
  assert.notEqual(secondCode, firstCode);
  assert.equal(created.room.name, 'Round Two');

  // Verify the previous room is still active and has its players
  const host1 = new WebSocket(`ws://localhost:${PORT}/ws?role=host&room=${firstCode}&key=sesame`);
  const v1 = (await next(host1, (m) => m.t === 'view')).view;
  assert.equal(v1.room.code, firstCode);
  assert.equal(v1.roomCount, 2);
  assert.ok(v1.players.some((p) => p.name === 'Bee' && p.score === 75));

  // Verify the new room is fresh and separate
  const host2 = new WebSocket(`ws://localhost:${PORT}/ws?role=host&room=${secondCode}&key=sesame`);
  const v2 = (await next(host2, (m) => m.t === 'view')).view;
  assert.equal(v2.room.code, secondCode);
  assert.equal(v2.players.length, 0);
  assert.equal(v2.links.online.url, `https://party.example/play/${secondCode}`);

  // When multiple rooms exist, joining without a room code asks for one
  const bare = await open();
  bare.send(JSON.stringify({ t: 'join', name: 'Lost Guest' }));
  const err = await next(bare, (m) => m.t === 'error');
  assert.match(err.message, /room code/i);

  // Joining with the new room's code puts players in room 2 only
  const p2a = await open(`?room=${secondCode}`);
  const p2b = await open();
  p2a.send(JSON.stringify({ t: 'join', name: 'Nora' }));
  await next(p2a, (m) => m.t === 'welcome');
  p2b.send(JSON.stringify({ t: 'join', name: 'Owen', room: secondCode.toLowerCase() }));
  const w2b = await next(p2b, (m) => m.t === 'welcome');
  assert.equal(w2b.room, secondCode);

  // Starting a game in room 2 leaves room 1 untouched in the lobby
  host2.send(JSON.stringify({ t: 'control', do: 'start', game: 'race', sceneId: v2.sceneId }));
  const v2After = (await next(host2, (m) => m.t === 'view' && m.view.scene.type === 'intro')).view;
  assert.equal(v2After.scene.game, 'race');
  assert.equal(v1.scene.type, 'lobby');

  // snapshot_all captures both rooms and restores them cleanly on a new server
  admin.send(JSON.stringify({ t: 'snapshot_all' }));
  const { state } = await next(admin, (m) => m.t === 'snapshot_all');
  assert.equal(state.rooms.length, 2);

  const PORT2 = 4542;
  const server2 = spawn(process.execPath, [new URL('../server.js', import.meta.url).pathname], {
    env: { ...process.env, PORT: PORT2, PUBLIC_URL: 'https://party.example', HOST_KEY: 'sesame', PARTY_STATE: JSON.stringify(state) },
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  try {
    await new Promise((r) => server2.stdout.once('data', r));
    const admin2 = new WebSocket(`ws://localhost:${PORT2}/ws?role=admin&key=sesame`);
    const restored = await next(admin2, (m) => m.t === 'rooms');
    assert.equal(restored.rooms.length, 2);
    assert.ok(restored.rooms.some((r) => r.code === firstCode && r.topPlayers.some((p) => p.name === 'Bee' && p.score === 75)));
    assert.ok(restored.rooms.some((r) => r.code === secondCode && r.name === 'Round Two' && r.playerCount === 2));
    admin2.close();
  } finally {
    server2.kill();
  }

  // Closing room 2 notifies its players and leaves room 1 active
  const closedPromise = next(p2a, (m) => m.t === 'closed');
  admin.send(JSON.stringify({ t: 'close_room', code: secondCode }));
  const closedMsg = await closedPromise;
  assert.equal(closedMsg.code, secondCode);
  const afterClose = await next(admin, (m) => m.t === 'rooms' && m.rooms.length === 1);
  assert.equal(afterClose.rooms[0].code, firstCode);

  for (const s of [admin, host1, host2, bare, p2a, p2b]) s.close();
});

test('players can inspect their own saved rooms and remove themselves from old rooms', async () => {
  const admin = new WebSocket(`ws://localhost:${PORT}/ws?role=admin&key=sesame`);
  const { rooms: initialRooms } = await next(admin, (m) => m.t === 'rooms');
  const firstCode = initialRooms[0].code;

  // Join a player in room 1
  const p = await open(`?room=${firstCode}`);
  p.send(JSON.stringify({ t: 'join', name: 'Leaver' }));
  const welcome = await next(p, (m) => m.t === 'welcome');

  // From /, check_sessions only returns rooms matching valid tokens (never bogus ones)
  const home = await open();
  home.send(JSON.stringify({ t: 'check_sessions', tokens: [welcome.token, 'not-a-real-token'] }));
  const { sessions } = await next(home, (m) => m.t === 'sessions');
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].code, firstCode);
  assert.equal(sessions[0].playerName, 'Leaver');

  // Leaving via token from / removes the player from the old room while keeping others intact
  home.send(JSON.stringify({ t: 'leave', token: welcome.token }));
  const left = await next(home, (m) => m.t === 'left');
  assert.equal(left.code, firstCode);

  // Token is no longer valid in check_sessions, and Bee is still in room 1
  home.send(JSON.stringify({ t: 'check_sessions', tokens: [welcome.token, 'bee-token'] }));
  const after = await next(home, (m) => m.t === 'sessions');
  assert.deepEqual(after.sessions.map((s) => s.playerName), ['Bee']);

  // Leaving from inside a room removes that player too
  const p2 = await open(`?room=${firstCode}`);
  p2.send(JSON.stringify({ t: 'join', name: 'Quitter' }));
  const w2 = await next(p2, (m) => m.t === 'welcome');
  p2.send(JSON.stringify({ t: 'leave' }));
  await next(p2, (m) => m.t === 'left');
  home.send(JSON.stringify({ t: 'check_sessions', tokens: [w2.token] }));
  const after2 = await next(home, (m) => m.t === 'sessions');
  assert.equal(after2.sessions.length, 0);

  for (const s of [admin, p, home, p2]) s.close();
});
