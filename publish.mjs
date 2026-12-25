// Puts this folder online and carries the party over: players, scores and the admin.
// npm run deploy            waits for the lobby, so nobody loses a game
// npm run deploy -- --now   does not wait
import { execFileSync } from 'node:child_process';
import WebSocket from 'ws';

const railway = (args, input) => execFileSync('railway', args, { input: input ?? '', encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const { HOST_KEY, RAILWAY_PUBLIC_DOMAIN } = JSON.parse(railway(['variable', 'list', '--service', 'party', '--json']));

async function big() {
  const ws = new WebSocket(`wss://${RAILWAY_PUBLIC_DOMAIN}/ws?role=host&key=${HOST_KEY}`);
  const seen = { ws };
  ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'view') seen.view = m.view; if (m.t === 'snapshot') seen.state = m.state; });
  await new Promise((ok, no) => { ws.once('open', ok); ws.once('error', no); });
  while (!seen.view) await wait(50);
  return seen;
}

const before = await big();
const calm = () => ['lobby', 'finale'].includes(before.view.scene.type) || !before.view.players.some((p) => p.connected);
for (let i = 0; i < 90 && !calm() && !process.argv.includes('--now'); i++) await wait(1000);
if (!calm() && !process.argv.includes('--now')) { console.log(`Still playing (${before.view.scene.type}). Nothing was published.`); process.exit(3); }

const save = async () => {
  before.state = null;
  before.ws.send(JSON.stringify({ t: 'snapshot' }));
  for (let i = 0; i < 20 && !before.state; i++) await wait(100);
  const { players, captainId } = before.view; // versions from before snapshots existed
  const state = before.state ?? { at: Date.now(), captainId, players: players.map(({ id, name, color, motif, score }) => ({ id, name, color, motif, score })) };
  if (process.env.ADMIN) state.admin = process.env.ADMIN;
  railway(['variable', 'set', 'PARTY_STATE', '--stdin', '--service', 'party', '--skip-deploys'], JSON.stringify(state));
  return state;
};
const state = await save();
console.log(`Saved ${state.players.length} players: ${state.players.map((p) => `${p.name} ${p.score}`).join(', ') || 'none'}`);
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
for (let i = 0; i < 15; i++) { after = await big().catch(() => null); if (after && after.view.version !== before.view.version) break; after?.ws.close(); await wait(1000); }
console.log(`Live with ${after.view.players.length} players, admin ${after.view.admin ?? (after.view.admin === null ? 'big screen only' : 'first to join')}: ${after.view.players.map((p) => `${p.name} ${p.score}${p.connected ? '' : ' (away)'}`).join(', ') || 'none'}`);
process.exit(0);
