import { createServer } from 'node:http';
import { readFileSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { Resolver } from 'node:dns/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import qrcode from 'qrcode-generator';
import { Party } from './game.js';
import { toSvg } from './public/ink.js';

const PORT = Number(process.env.PORT) || 4477;
// Set when this runs on a real server. Railway fills in its own domain.
const PUBLIC_URL = process.env.PUBLIC_URL || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : null);
const HOST_KEY = process.env.HOST_KEY || randomBytes(9).toString('base64url');
const useTunnel = !PUBLIC_URL && !process.env.NO_TUNNEL;
const root = (path) => fileURLToPath(new URL(path, import.meta.url));

// ---- files ----

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', woff2: 'font/woff2' };
const files = new Map();
const addFile = (route, path) => files.set(route, { path: root(path), type: TYPES[path.split('.').pop()] });
for (const name of readdirSync(root('./public'))) addFile(`/${name}`, `./public/${name}`);
addFile('/', './public/play.html');
addFile('/host', './public/host.html');
addFile('/vendor/preact.js', './node_modules/htm/preact/standalone.module.js');
addFile('/vendor/display.woff2', './node_modules/@fontsource/bowlby-one/files/bowlby-one-latin-400-normal.woff2');
addFile('/vendor/body.woff2', './node_modules/@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-normal.woff2');

const server = createServer((req, res) => {
  let path;
  try { path = new URL(req.url, 'http://x').pathname; } catch { return res.writeHead(400).end('Bad request'); }
  const art = path.match(/^\/art\/([0-9a-f-]{36})\.svg$/);
  const strokes = art && party.gallery.get(art[1]);
  if (strokes) {
    res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'" });
    return res.end(toSvg(strokes));
  }
  const file = files.get(path);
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
const linkView = () => ({ online: qr(links.online), wifi: qr(links.wifi), tunnel: links.tunnel });

// ---- sockets ----

const sockets = new Set();
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));

let queued = false;
function broadcast() {
  if (queued) return;
  queued = true;
  setImmediate(() => {
    queued = false;
    for (const ws of sockets) pushView(ws);
  });
}
function pushView(ws) {
  if (ws.isHost) send(ws, { t: 'view', view: { ...party.view('host'), links: linkView() } });
  else if (ws.playerId) send(ws, { t: 'view', view: party.view(ws.playerId) });
}

const party = new Party({
  onChange: broadcast,
  onTick: (tick, everyone) => { for (const ws of sockets) if (ws.isHost || (everyone && ws.playerId)) send(ws, { t: 'tick', ...tick }); },
  onTell: (id, msg) => { for (const ws of sockets) if (ws.playerId === id) send(ws, msg); },
  onRace: (progress) => { for (const ws of sockets) if (ws.isHost || ws.playerId) send(ws, { t: 'race', progress }); },
});

// publish.mjs leaves the last party here, so an update does not send everyone back to zero.
if (process.env.PARTY_STATE) {
  try { party.restore(JSON.parse(process.env.PARTY_STATE)); } catch (err) { console.error('Could not bring the last party back:', err.message); }
}

function attach(ws, player) {
  for (const other of sockets) {
    if (other !== ws && other.playerId === player.id) {
      other.playerId = null;
      send(other, { t: 'replaced' });
      other.close();
    }
  }
  ws.playerId = player.id;
  send(ws, { t: 'welcome', token: player.token });
  party.setConnected(player.id, true);
  pushView(ws);
}

function dropPlayer(id) {
  for (const ws of sockets) {
    if (ws.playerId !== id) continue;
    ws.playerId = null;
    send(ws, { t: 'bye' });
  }
  party.kick(id);
}

function onPlayerMessage(ws, msg) {
  if (msg.t === 'hello') {
    const player = party.findByToken(msg.token);
    return player ? attach(ws, player) : send(ws, { t: 'bye' });
  }
  if (msg.t === 'join') {
    if (ws.playerId) return;
    const { player, error } = party.join(msg.name);
    return error ? send(ws, { t: 'error', message: error }) : attach(ws, player);
  }
  if (!ws.playerId) return;
  const reply = party.act(ws.playerId, msg);
  if (reply) send(ws, reply);
}

function onHostMessage(ws, msg) {
  if (msg.t === 'control') party.control(msg);
  if (msg.t === 'kick') dropPlayer(msg.id);
  if (msg.t === 'admin') party.setAdmin(msg.name);
  if (msg.t === 'snapshot') send(ws, { t: 'snapshot', state: party.snapshot() });
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 200_000 });
wss.on('error', () => {}); // the server's own error handler below reports these
wss.on('connection', (ws, req) => {
  const params = new URL(req.url, 'http://x').searchParams;
  // At home the big screen is open to this computer. Anything arriving through a public link needs the key.
  const local = !PUBLIC_URL && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['cf-connecting-ip'];
  if (params.get('role') === 'host') {
    if (!local && params.get('key') !== HOST_KEY) return ws.close(4003, 'Not allowed');
    ws.isHost = true;
  }
  ws.alive = true;
  sockets.add(ws);
  if (ws.isHost) pushView(ws);
  ws.on('pong', () => { ws.alive = true; });
  ws.on('error', () => {});
  ws.on('message', (data) => {
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    try {
      if (ws.isHost) onHostMessage(ws, msg);
      else onPlayerMessage(ws, msg);
    } catch (err) { console.error('Ignored a bad message:', err.message); } // one odd message must not end the party
  });
  ws.on('close', () => {
    sockets.delete(ws);
    if (ws.playerId) party.setConnected(ws.playerId, false);
  });
});

setInterval(() => {
  for (const ws of sockets) {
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
    broadcast();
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
    broadcast();
  });
  tunnel.on('exit', () => {
    if (stopping) return;
    links.online = null;
    restarts++;
    links.tunnel = restarts < 5 ? 'starting' : 'failed';
    broadcast();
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
  if (PUBLIC_URL) return console.log(`Phones join at: ${PUBLIC_URL}\nBig screen:     ${PUBLIC_URL}/host?key=${HOST_KEY}`);
  const ip = wifiAddress();
  links.wifi = ip ? `http://${ip}:${PORT}` : null;
  const screen = `http://localhost:${PORT}/host`;
  console.log(`Big screen:      ${screen}`);
  if (links.wifi) console.log(`Same Wi-Fi link: ${links.wifi}`);
  if (process.platform === 'darwin') spawn('caffeinate', ['-dis', '-w', String(process.pid)], { stdio: 'ignore' }).on('error', () => {});
  openScreen();
  if (useTunnel) startTunnel();
});
