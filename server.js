import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import qrcode from 'qrcode-generator';
import { Party, GAMES, VERSION } from './game.js';
import { toSvg } from './public/ink.js';

const PORT = Number(process.env.PORT) || 4477;
// Set when this runs on a real server. Railway fills in its own domain.
const rawPublicUrl = process.env.PUBLIC_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : null);
const PUBLIC_URL = rawPublicUrl ? rawPublicUrl.replace(/\/+$/, '') : null;
const HOST_KEY = process.env.HOST_KEY || randomBytes(9).toString('base64url');
const useTunnel = !PUBLIC_URL && !process.env.NO_TUNNEL;
const root = (path) => fileURLToPath(new URL(path, import.meta.url));
const MAX_ROOMS = 24;
const KEEP_MS = 12 * 60 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

const cleanCode = (raw) => String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
const cleanRoomName = (raw) => String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 28).trim();

// ---- files ----

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2' };
const files = new Map();
const addFile = (route, path) => files.set(route, { path: root(path), type: TYPES[path.split('.').pop()] });
for (const name of readdirSync(root('./public'))) addFile(`/${name}`, `./public/${name}`);
addFile('/', './public/play.html');
addFile('/host', './public/host.html');
addFile('/admin', './public/admin.html');
addFile('/vendor/preact.js', './node_modules/htm/preact/standalone.module.js');
addFile('/vendor/display.woff2', './node_modules/@fontsource/bowlby-one/files/bowlby-one-latin-400-normal.woff2');
addFile('/vendor/body.woff2', './node_modules/@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-normal.woff2');

const server = createServer((req, res) => {
  let path;
  try { path = new URL(req.url, 'http://x').pathname; } catch { return res.writeHead(400).end('Bad request'); }
  const art = path.match(/^\/art\/([0-9a-f-]{36})\.svg$/);
  if (art) {
    let strokes = null;
    for (const room of rooms.values()) {
      strokes = room.party.gallery.get(art[1]);
      if (strokes) break;
    }
    if (strokes) {
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'" });
      return res.end(toSvg(strokes));
    }
  }
  let file = files.get(path);
  if (!file && /^\/play\/[A-Za-z0-9]{2,12}$/.test(path)) file = files.get('/');
  if (!file && /^\/host\/[A-Za-z0-9]{2,12}$/.test(path)) file = files.get('/host');
  if (!file) return res.writeHead(404).end('Not found');
  res.writeHead(200, { 'content-type': file.type, 'cache-control': path.startsWith('/vendor') ? 'public, max-age=86400' : 'no-cache' });
  res.end(readFileSync(file.path));
});

// ---- links and QR codes ----

const links = { online: PUBLIC_URL, wifi: null, tunnel: PUBLIC_URL ? 'ready' : useTunnel ? 'starting' : 'off' };
const wifiAddress = () => Object.values(networkInterfaces()).flat().find((n) => n.family === 'IPv4' && !n.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(n.address))?.address;

function qr(url) {
  if (!url) return null;
  const code = qrcode(0, 'M');
  code.addData(url);
  code.make();
  const size = code.getModuleCount();
  let path = '';
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
  return { url, size, path };
}
const roomUrl = (base, code) => (base ? `${base}/play/${code}` : null);
const linkView = (code) => ({ online: qr(roomUrl(links.online, code)), wifi: qr(roomUrl(links.wifi, code)), tunnel: links.tunnel });

// ---- rooms and sockets ----

const rooms = new Map();
let defaultRoomCode = null;
const allSockets = new Set();
const adminSockets = new Set();
const waitingSockets = new Set();
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));

function makeCode() {
  for (let tries = 0; tries < 500; tries++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    if (!rooms.has(code)) return code;
  }
  return randomBytes(4).toString('hex').toUpperCase();
}

function roomSummary(room) {
  const { party } = room;
  const sceneType = party.scene.type;
  const sceneTitle = GAMES[sceneType]?.title ?? (sceneType === 'finale' ? 'Finale' : sceneType === 'intro' ? `${GAMES[party.scene.game]?.title ?? 'Intro'} (Intro)` : 'Lobby');
  const players = [...party.players.values()];
  return {
    code: room.code,
    name: room.name,
    createdAt: room.createdAt,
    isDefault: room.code === defaultRoomCode,
    scene: sceneType,
    sceneTitle,
    phase: party.scene.phase ?? null,
    playerCount: players.length,
    onlineCount: party.online().length,
    admin: party.admin,
    captainName: party.players.get(party.captainId)?.name ?? null,
    topPlayers: players
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map(({ name, score, connected, color, motif }) => ({ name, score, connected, color, motif })),
  };
}

let adminQueued = false;
function broadcastAdmin() {
  if (adminQueued || !adminSockets.size) return;
  adminQueued = true;
  setImmediate(() => {
    adminQueued = false;
    for (const ws of adminSockets) pushAdmin(ws);
  });
}

function pushAdmin(ws) {
  send(ws, {
    t: 'rooms',
    version: VERSION,
    now: Date.now(),
    defaultRoom: defaultRoomCode,
    rooms: [...rooms.values()].map(roomSummary),
    links: { online: links.online, wifi: links.wifi, tunnel: links.tunnel },
  });
}

function broadcastRoom(room) {
  if (room.queued) return;
  room.queued = true;
  setImmediate(() => {
    room.queued = false;
    for (const ws of room.sockets) pushView(ws, room);
  });
}

function broadcastAll() {
  for (const room of rooms.values()) broadcastRoom(room);
  broadcastAdmin();
  const needRoom = Boolean(PUBLIC_URL) || rooms.size > 1;
  for (const ws of waitingSockets) send(ws, { t: 'room_info', code: null, name: null, needRoom });
}

function pushView(ws, room = rooms.get(ws.roomCode)) {
  if (!room) return;
  const meta = { code: room.code, name: room.name };
  if (ws.isHost) send(ws, { t: 'view', view: { ...room.party.view('host'), room: meta, roomCount: rooms.size, links: linkView(room.code) } });
  else if (ws.playerId) send(ws, { t: 'view', view: { ...room.party.view(ws.playerId), room: meta } });
}

function createRoom({ code, name, createdAt, state, admin } = {}) {
  const picked = cleanCode(code);
  const finalCode = picked && picked.length >= 2 && !rooms.has(picked) ? picked : makeCode();
  const room = {
    code: finalCode,
    name: cleanRoomName(name),
    createdAt: Number(createdAt) || Date.now(),
    sockets: new Set(),
    queued: false,
    party: null,
  };
  room.party = new Party({
    onChange: () => { broadcastRoom(room); broadcastAdmin(); },
    onTick: (tick, everyone) => { for (const ws of room.sockets) if (ws.isHost || (everyone && ws.playerId)) send(ws, { t: 'tick', ...tick }); },
    onTell: (id, msg) => { for (const ws of room.sockets) if (ws.playerId === id) send(ws, msg); },
    onRace: (progress) => { for (const ws of room.sockets) if (ws.isHost || ws.playerId) send(ws, { t: 'race', progress }); },
  });
  if (state) room.party.restore(state);
  if (admin !== undefined) room.party.setAdmin(admin);
  rooms.set(room.code, room);
  if (!defaultRoomCode) defaultRoomCode = room.code;
  broadcastAll();
  return room;
}

function closeRoom(code) {
  const room = rooms.get(code);
  if (!room) return false;
  rooms.delete(code);
  room.party.dispose();
  for (const ws of room.sockets) {
    ws.roomCode = null;
    ws.playerId = null;
    send(ws, { t: 'closed', code: room.code });
    ws.close(4004, 'Room closed');
  }
  room.sockets.clear();
  if (defaultRoomCode === code) defaultRoomCode = rooms.keys().next().value ?? null;
  broadcastAll();
  return true;
}

function snapshotAll() {
  return {
    at: Date.now(),
    defaultRoom: defaultRoomCode,
    rooms: [...rooms.values()].map((room) => ({
      code: room.code,
      name: room.name,
      createdAt: room.createdAt,
      state: room.party.snapshot(),
    })),
  };
}

// publish.mjs leaves the last party (or all active rooms) here, so an update does not send everyone back to zero.
if (process.env.PARTY_STATE) {
  try {
    const saved = JSON.parse(process.env.PARTY_STATE);
    if (Array.isArray(saved?.rooms)) {
      for (const r of saved.rooms.slice(0, MAX_ROOMS)) {
        const at = r?.state?.at ?? saved.at;
        if (!(Date.now() - at < KEEP_MS)) continue;
        createRoom({ code: r.code, name: r.name, createdAt: r.createdAt, state: r.state });
      }
      if (saved.defaultRoom && rooms.has(saved.defaultRoom)) defaultRoomCode = saved.defaultRoom;
    } else if (Array.isArray(saved?.players)) {
      createRoom({ name: 'Main Room', state: saved });
    }
  } catch (err) {
    console.error('Could not bring the last party back:', err.message);
  }
}
if (!rooms.size) createRoom({ name: 'Main Room' });

function attach(ws, room, player) {
  for (const other of room.sockets) {
    if (other !== ws && other.playerId === player.id) {
      other.playerId = null;
      send(other, { t: 'replaced' });
      other.close();
    }
  }
  waitingSockets.delete(ws);
  ws.roomCode = room.code;
  room.sockets.add(ws);
  ws.playerId = player.id;
  send(ws, { t: 'welcome', token: player.token, room: room.code, roomName: room.name });
  room.party.setConnected(player.id, true);
  pushView(ws, room);
}

function dropPlayer(room, id) {
  for (const ws of room.sockets) {
    if (ws.playerId !== id) continue;
    ws.playerId = null;
    send(ws, { t: 'bye' });
  }
  room.party.kick(id);
}

function onPlayerMessage(ws, msg) {
  if (msg.t === 'check_sessions') {
    const rawTokens = Array.isArray(msg.tokens) ? msg.tokens.slice(0, MAX_ROOMS + 4) : [];
    const seen = new Set();
    const sessions = [];
    for (const tok of rawTokens) {
      if (typeof tok !== 'string' || !tok || seen.has(tok)) continue;
      seen.add(tok);
      for (const room of rooms.values()) {
        const player = room.party.findByToken(tok);
        if (!player) continue;
        const sceneType = room.party.scene.type;
        const sceneTitle = GAMES[sceneType]?.title ?? (sceneType === 'finale' ? 'Finale' : sceneType === 'intro' ? `${GAMES[room.party.scene.game]?.title ?? 'Intro'} (Intro)` : 'Lobby');
        sessions.push({
          code: room.code,
          roomName: room.name,
          playerName: player.name,
          score: player.score,
          color: player.color,
          motif: player.motif,
          sceneTitle,
          token: tok,
        });
        break;
      }
    }
    return send(ws, { t: 'sessions', sessions });
  }
  if (msg.t === 'leave') {
    if (ws.playerId && ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      const id = ws.playerId;
      ws.playerId = null;
      if (room) dropPlayer(room, id);
      return send(ws, { t: 'left', code: room?.code ?? ws.roomCode });
    }
    if (typeof msg.token === 'string' && msg.token) {
      for (const room of rooms.values()) {
        const player = room.party.findByToken(msg.token);
        if (!player) continue;
        dropPlayer(room, player.id);
        return send(ws, { t: 'left', code: room.code, token: msg.token });
      }
    }
    return send(ws, { t: 'left', token: typeof msg.token === 'string' ? msg.token : null });
  }
  if (msg.t === 'hello') {
    if (typeof msg.token !== 'string') return send(ws, { t: 'bye' });
    if (ws.boundRoom) {
      const room = rooms.get(ws.roomCode);
      const player = room?.party.findByToken(msg.token);
      return player ? attach(ws, room, player) : send(ws, { t: 'bye' });
    }
    for (const room of rooms.values()) {
      const player = room.party.findByToken(msg.token);
      if (player) return attach(ws, room, player);
    }
    return send(ws, { t: 'bye' });
  }
  if (msg.t === 'join') {
    if (ws.playerId) return;
    let room;
    if (ws.boundRoom) {
      room = rooms.get(ws.roomCode);
      if (!room) return send(ws, { t: 'error', message: 'This room has closed.' });
    } else if (msg.room !== undefined && msg.room !== null && String(msg.room).trim() !== '') {
      room = rooms.get(cleanCode(msg.room));
      if (!room) return send(ws, { t: 'error', message: 'Room not found. Check the code on the big screen.' });
    } else if (rooms.size === 1) {
      room = rooms.get(defaultRoomCode);
    } else {
      return send(ws, { t: 'error', message: 'Enter the room code shown on the big screen.' });
    }
    if (!room) return send(ws, { t: 'error', message: 'No active room right now.' });
    const { player, error } = room.party.join(msg.name);
    return error ? send(ws, { t: 'error', message: error }) : attach(ws, room, player);
  }
  if (!ws.playerId || !ws.roomCode) return;
  const room = rooms.get(ws.roomCode);
  if (!room) return;
  const reply = room.party.act(ws.playerId, msg);
  if (reply) send(ws, reply);
}

function onHostMessage(ws, msg) {
  const room = rooms.get(ws.roomCode);
  if (!room) return;
  if (msg.t === 'control') room.party.control(msg);
  if (msg.t === 'kick') dropPlayer(room, msg.id);
  if (msg.t === 'admin') room.party.setAdmin(msg.name);
  if (msg.t === 'snapshot') send(ws, { t: 'snapshot', state: room.party.snapshot() });
  if (msg.t === 'snapshot_all') send(ws, { t: 'snapshot_all', state: snapshotAll() });
}

function onAdminMessage(ws, msg) {
  if (msg.t === 'create_room') {
    if (rooms.size >= MAX_ROOMS) return send(ws, { t: 'error', message: `At most ${MAX_ROOMS} rooms can run at once.` });
    const room = createRoom({ name: msg.name, admin: msg.admin });
    return send(ws, { t: 'created', room: roomSummary(room) });
  }
  if (msg.t === 'close_room') {
    const code = cleanCode(msg.code);
    if (code) closeRoom(code);
    return;
  }
  if (msg.t === 'rename_room') {
    const room = rooms.get(cleanCode(msg.code));
    if (!room) return;
    room.name = cleanRoomName(msg.name);
    broadcastRoom(room);
    broadcastAdmin();
    return;
  }
  if (msg.t === 'set_admin') {
    const room = rooms.get(cleanCode(msg.code));
    if (!room) return;
    room.party.setAdmin(msg.name);
    return;
  }
  if (msg.t === 'snapshot_all') {
    return send(ws, { t: 'snapshot_all', state: snapshotAll() });
  }
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 200_000 });
wss.on('error', () => {}); // the server's own error handler below reports these
wss.on('connection', (ws, req) => {
  const params = new URL(req.url, 'http://x').searchParams;
  // At home the big screen and admin site are open to this computer. Anything arriving through a public link needs the key.
  const local = !PUBLIC_URL && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['cf-connecting-ip'];
  const role = params.get('role');

  if (role === 'admin') {
    if (!local && params.get('key') !== HOST_KEY) return ws.close(4003, 'Not allowed');
    ws.isAdmin = true;
    adminSockets.add(ws);
  } else if (role === 'host') {
    if (!local && params.get('key') !== HOST_KEY) return ws.close(4003, 'Not allowed');
    const reqCode = cleanCode(params.get('room'));
    const room = reqCode ? rooms.get(reqCode) : rooms.get(defaultRoomCode);
    if (!room) return ws.close(4004, 'Room not found');
    ws.isHost = true;
    ws.roomCode = room.code;
    room.sockets.add(ws);
  } else {
    const reqCode = cleanCode(params.get('room'));
    if (reqCode) {
      const room = rooms.get(reqCode);
      if (!room) return ws.close(4004, 'Room not found');
      ws.roomCode = room.code;
      ws.boundRoom = true;
      room.sockets.add(ws);
    } else {
      waitingSockets.add(ws);
    }
  }

  ws.alive = true;
  allSockets.add(ws);
  if (ws.isAdmin) pushAdmin(ws);
  else if (ws.isHost) pushView(ws);
  else if (ws.boundRoom) {
    const room = rooms.get(ws.roomCode);
    send(ws, { t: 'room_info', code: room.code, name: room.name, needRoom: false });
  } else {
    send(ws, { t: 'room_info', code: null, name: null, needRoom: Boolean(PUBLIC_URL) || rooms.size > 1 });
  }

  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    try {
      if (ws.isAdmin) onAdminMessage(ws, msg);
      else if (ws.isHost) onHostMessage(ws, msg);
      else onPlayerMessage(ws, msg);
    } catch (err) { console.error('Ignored a bad message:', err.message); } // one odd message must not end the party
  });
  ws.on('close', () => {
    allSockets.delete(ws);
    adminSockets.delete(ws);
    waitingSockets.delete(ws);
    if (ws.roomCode) {
      const room = rooms.get(ws.roomCode);
      room?.sockets.delete(ws);
      if (ws.playerId && room) room.party.setConnected(ws.playerId, false);
    }
  });
});

setInterval(() => {
  for (const ws of allSockets) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 10_000);

// ---- public link ----

const LINK_CHECK_MS = Number(process.env.LINK_CHECK_MS) || 20_000;
let tunnel;
let stopping = false;
let restarts = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Ask Cloudflare's DNS directly. Asking the home router too early can make it remember "not found". */
async function waitForLink(url) {
  const resolver = new Resolver();
  resolver.setServers(['1.1.1.1', '1.0.0.1']);
  const { hostname } = new URL(url);
  for (let i = 0; i < 40; i++) {
    try {
      if ((await resolver.resolve4(hostname)).length) {
        await wait(1500);
        const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
        if (res.ok) return true;
      }
    } catch { /* not ready yet */ }
    await wait(1500);
  }
  return false;
}

function startTunnel() {
  let url = null;
  tunnel = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`], { stdio: ['ignore', 'ignore', 'pipe'] });
  tunnel.on('error', () => {
    links.tunnel = 'failed';
    console.log('cloudflared is not installed, so phones need to be on the same Wi-Fi.');
    broadcastAll();
  });
  tunnel.stderr.on('data', async (chunk) => {
    const found = String(chunk).match(/https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/);
    if (!found || url) return;
    url = found[0];
    const ok = await waitForLink(url);
    if (stopping || tunnel.exitCode !== null) return;
    links.online = ok ? url : null;
    links.tunnel = ok ? 'ready' : 'failed';
    if (ok) restarts = 0;
    console.log(ok ? `Phones join at:  ${url}` : 'The public link never came up. Use the Wi-Fi code instead.');
    broadcastAll();
  });
  tunnel.on('exit', () => {
    if (stopping) return;
    links.online = null;
    restarts++;
    links.tunnel = restarts < 5 ? 'starting' : 'failed';
    broadcastAll();
    if (restarts < 5) setTimeout(startTunnel, 2000 * restarts);
  });
}

// After a long sleep Cloudflare can forget the link while cloudflared keeps running. It then answers 530.
// A failed request means this computer is offline, so keep the link and wait.
let deadChecks = 0;
async function checkLink() {
  const url = links.online;
  if (!url) return;
  try {
    const { status } = await fetch(url, { signal: AbortSignal.timeout(8000) });
    deadChecks = status === 530 ? deadChecks + 1 : 0;
  } catch { return; }
  if (deadChecks < 4 || url !== links.online) return;
  deadChecks = 0;
  console.log('The public link died. Making a new one.');
  tunnel.kill('SIGKILL');
}
if (useTunnel) setInterval(checkLink, LINK_CHECK_MS);

function stop() {
  stopping = true;
  tunnel?.kill();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('SIGHUP', stop);

function openScreen() {
  if (process.platform === 'darwin' && process.argv.includes('--open')) spawn('open', [`http://localhost:${PORT}/host`], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

server.on('error', (err) => {
  if (err.code !== 'EADDRINUSE') throw err;
  console.log(`The party is already running: http://localhost:${PORT}/host`);
  openScreen();
  process.exit(1);
});
server.listen(PORT, () => {
  if (PUBLIC_URL) {
    return console.log(`Admin host:     ${PUBLIC_URL}/admin?key=${HOST_KEY}\nBig screen:     ${PUBLIC_URL}/host/${defaultRoomCode}?key=${HOST_KEY}\nPhones join at: ${PUBLIC_URL} (or ${PUBLIC_URL}/play/${defaultRoomCode})`);
  }
  const ip = wifiAddress();
  links.wifi = ip ? `http://${ip}:${PORT}` : null;
  console.log(`Admin host:      http://localhost:${PORT}/admin`);
  console.log(`Big screen:      http://localhost:${PORT}/host`);
  if (links.wifi) console.log(`Same Wi-Fi link: ${links.wifi}/play/${defaultRoomCode}`);
  if (process.platform === 'darwin') spawn('caffeinate', ['-dis', '-w', String(process.pid)], { stdio: 'ignore' }).on('error', () => {});
  openScreen();
  if (useTunnel) startTunnel();
});
