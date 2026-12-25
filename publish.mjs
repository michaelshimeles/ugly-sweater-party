// Puts this folder online and carries every active room over: players, scores and admins.
// npm run deploy            waits for all rooms to reach the lobby, so nobody loses a game
// npm run deploy -- --now   does not wait
import { execFileSync } from 'node:child_process';
import WebSocket from 'ws';

const railway = (args, input) => execFileSync('railway', args, { input: input ?? '', encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const { HOST_KEY, RAILWAY_PUBLIC_DOMAIN } = JSON.parse(railway(['variable', 'list', '--service', 'party', '--json']));

async function connectAdmin() {
  const ws = new WebSocket(`wss://${RAILWAY_PUBLIC_DOMAIN}/ws?role=admin&key=${HOST_KEY}`);
  const seen = { ws, mode: 'admin' };
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'rooms') seen.rooms = m;
    if (m.t === 'snapshot_all') seen.state = m.state;
  });
  await new Promise((ok, no) => { ws.once('open', ok); ws.once('error', no); });
  for (let i = 0; i < 40 && !seen.rooms; i++) await wait(50);
  if (seen.rooms) return seen;
  ws.close();
  return null;
}

async function connectLegacyHost() {
  const ws = new WebSocket(`wss://${RAILWAY_PUBLIC_DOMAIN}/ws?role=host&key=${HOST_KEY}`);
  const seen = { ws, mode: 'legacy' };
  ws.on('message', (d) => {
    const m = JSON.parse(d);
    if (m.t === 'view') seen.view = m.view;
    if (m.t === 'snapshot') seen.state = m.state;
  });
  await new Promise((ok, no) => { ws.once('open', ok); ws.once('error', no); });
  while (!seen.view) await wait(50);
  return seen;
}

const before = (await connectAdmin()) ?? (await connectLegacyHost());
const calm = () => {
  if (before.mode === 'admin') return before.rooms.rooms.every((r) => ['lobby', 'finale'].includes(r.scene) || r.onlineCount === 0);
  return ['lobby', 'finale'].includes(before.view.scene.type) || !before.view.players.some((p) => p.connected);
};
for (let i = 0; i < 90 && !calm() && !process.argv.includes('--now'); i++) await wait(1000);
if (!calm() && !process.argv.includes('--now')) {
  const busy = before.mode === 'admin'
    ? before.rooms.rooms.filter((r) => !['lobby', 'finale'].includes(r.scene) && r.onlineCount > 0).map((r) => `${r.code} (${r.scene})`).join(', ')
    : before.view.scene.type;
  console.log(`Still playing (${busy}). Nothing was published.`);
  process.exit(3);
}

const save = async () => {
  before.state = null;
  if (before.mode === 'admin') {
    before.ws.send(JSON.stringify({ t: 'snapshot_all' }));
    for (let i = 0; i < 30 && !before.state; i++) await wait(100);
    if (!before.state) throw new Error('Server did not return a room snapshot.');
    if (process.env.ADMIN) {
      const target = before.state.rooms.find((r) => r.code === before.state.defaultRoom) ?? before.state.rooms[0];
      if (target) target.state.admin = process.env.ADMIN;
    }
    railway(['variable', 'set', 'PARTY_STATE', '--stdin', '--service', 'party', '--skip-deploys'], JSON.stringify(before.state));
    return before.state;
  }
  before.ws.send(JSON.stringify({ t: 'snapshot' }));
  for (let i = 0; i < 20 && !before.state; i++) await wait(100);
  const { players, captainId } = before.view;
  const state = before.state ?? { at: Date.now(), captainId, players: players.map(({ id, name, color, motif, score }) => ({ id, name, color, motif, score })) };
  if (process.env.ADMIN) state.admin = process.env.ADMIN;
  railway(['variable', 'set', 'PARTY_STATE', '--stdin', '--service', 'party', '--skip-deploys'], JSON.stringify(state));
  return state;
};

const state = await save();
if (state.rooms) {
  console.log(`Saved ${state.rooms.length} room(s): ${state.rooms.map((r) => `${r.code} (${r.state.players.length} players)`).join(', ')}`);
} else {
  console.log(`Saved ${state.players.length} players: ${state.players.map((p) => `${p.name} ${p.score}`).join(', ') || 'none'}`);
}

const prevVersion = before.mode === 'admin' ? before.rooms.version : before.view.version;
before.ws.close();

const id = railway(['up', '--service', 'party', '--detach']).match(/id=([0-9a-f-]+)/)?.[1];
if (!id) { console.log('Railway did not confirm the upload. Check the dashboard before trying again.'); process.exit(1); }
let status = '';
for (let i = 0; i < 50 && !['SUCCESS', 'FAILED', 'CRASHED'].includes(status); i++) {
  await wait(2000);
  const list = JSON.parse(railway(['deployment', 'list', '--service', 'party', '--json']));
  status = (Array.isArray(list) ? list : list.deployments).find((d) => d.id === id)?.status ?? '';
}
console.log(`Deployment ${id.slice(0, 8)}: ${status || 'still building'}`);
if (status !== 'SUCCESS') process.exit(1);

let after;
for (let i = 0; i < 20; i++) {
  after = await connectAdmin().catch(() => null);
  if (after && after.rooms.version !== prevVersion) break;
  after?.ws.close();
  await wait(1000);
}
if (!after) { console.log('Deployed, but could not reconnect to verify rooms.'); process.exit(0); }
for (const r of after.rooms.rooms) {
  const adminLabel = r.admin ?? (r.admin === null ? 'big screen only' : 'first to join');
  console.log(`Room ${r.code}${r.name ? ` (${r.name})` : ''}: ${r.playerCount} players, admin ${adminLabel}: ${r.topPlayers.map((p) => `${p.name} ${p.score}${p.connected ? '' : ' (away)'}`).join(', ') || 'none'}`);
}
process.exit(0);
