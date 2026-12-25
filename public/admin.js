import { html, render, useState, useEffect } from '/vendor/preact.js';
import { dressPage } from '/knit.js';
import { connect, Person, keepFresh } from '/shared.js';

dressPage();
let net;

const keyStore = {
  get() { try { return localStorage.getItem('sweater-host-key') ?? ''; } catch { return ''; } },
  set(v) { try { v ? localStorage.setItem('sweater-host-key', v) : localStorage.removeItem('sweater-host-key'); } catch { /* private window */ } },
};
const urlKey = new URLSearchParams(location.search).get('key') ?? '';
const hostKey = () => urlKey || keyStore.get();
const keyQuery = () => {
  const k = hostKey();
  return k ? `?key=${encodeURIComponent(k)}` : '';
};

function Unlock() {
  const [key, setKey] = useState('');
  const go = (e) => {
    e.preventDefault();
    if (!key.trim()) return;
    location.href = `/admin?key=${encodeURIComponent(key.trim())}`;
  };
  return html`<main class="admin-shell admin-lock">
    <p class="kicker">Host Admin Site</p>
    <h1>Private host controls</h1>
    <form class="patch admin-form" onSubmit=${go}>
      <label for="host-key">Host key</label>
      <input id="host-key" type="password" value=${key} onInput=${(e) => setKey(e.target.value)} placeholder="Paste your HOST_KEY" autocomplete="off" />
      <button class="primary" disabled=${!key.trim()}>Open host admin</button>
      <p class="hint">Here to play? <a class="inline-link" href="/">Go to the player site</a>.</p>
    </form>
  </main>`;
}

function RoomCard({ room, baseUrl, isNew, onClose, onRename }) {
  const [copied, setCopied] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(room.name || '');

  const playUrl = `${baseUrl}/play/${room.code}`;
  const tvPath = `/host/${room.code}${keyQuery()}`;
  const playing = room.scene !== 'lobby' && room.scene !== 'finale';
  const adminLabel = room.admin === null ? 'Big screen only' : typeof room.admin === 'string' ? `Admin: ${room.admin}` : room.captainName ? `Admin: ${room.captainName} (first to join)` : 'Admin: first to join';

  const copy = async (text, which) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement('textarea');
      el.value = text;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      el.remove();
    }
    setCopied(which);
    setTimeout(() => setCopied((cur) => (cur === which ? '' : cur)), 1800);
  };

  const saveName = (e) => {
    e.preventDefault();
    onRename(room.code, draft);
    setEditing(false);
  };

  const confirmClose = () => {
    const label = room.name ? `"${room.name}" (${room.code})` : `room ${room.code}`;
    const warning = room.playerCount ? ` ${room.playerCount} player${room.playerCount === 1 ? '' : 's'} and their scores will be cleared.` : '';
    if (confirm(`Close ${label}?${warning}`)) onClose(room.code);
  };

  return html`<article class=${`patch room-card ${isNew ? 'fresh' : ''}`}>
    <div class="room-head">
      <div class="room-id">
        <span class="room-code">${room.code}</span>
        ${editing
          ? html`<form class="rename-form" onSubmit=${saveName}>
              <input value=${draft} maxlength="28" onInput=${(e) => setDraft(e.target.value)} placeholder="Room name" autoFocus />
              <button class="secondary sm" type="submit">Save</button>
              <button class="link" type="button" onClick=${() => { setDraft(room.name || ''); setEditing(false); }}>Cancel</button>
            </form>`
          : html`<div>
              <h2>${room.name || `Room ${room.code}`} <button class="link edit-btn" type="button" onClick=${() => { setDraft(room.name || ''); setEditing(true); }}>Rename</button></h2>
              <p class="hint">${room.playerCount} player${room.playerCount === 1 ? '' : 's'} (${room.onlineCount} online) · ${adminLabel}</p>
            </div>`}
      </div>
      <span class=${`status-pill ${playing ? 'live' : ''}`}>${room.sceneTitle}</span>
    </div>

    ${room.topPlayers.length > 0 && html`<ul class="room-roster">${room.topPlayers.map((p) => html`<li key=${p.name} class=${p.connected ? '' : 'away'}>
      <${Person} p=${p} />${p.score > 0 && html`<b>${p.score}</b>`}
    </li>`)}</ul>`}

    <div class="room-links">
      <div class="link-row">
        <span class="link-tag">Players</span>
        <code>${playUrl.replace(/^https?:\/\//, '')}</code>
        <button class="secondary sm" type="button" onClick=${() => copy(playUrl, 'play')}>${copied === 'play' ? 'Copied!' : 'Copy player link'}</button>
      </div>
    </div>

    <div class="room-actions">
      <a class="primary" href=${tvPath} target="_blank" rel="noopener">Open TV screen ↗</a>
      <a class="secondary" href=${`/play/${room.code}`}>Join as player</a>
      <button class="quiet danger" type="button" onClick=${confirmClose}>Close room</button>
    </div>
  </article>`;
}

function App() {
  const [data, setData] = useState(null);
  const [online, setOnline] = useState(true);
  const [denied, setDenied] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [freshCode, setFreshCode] = useState(null);

  useEffect(() => {
    const activeKey = hostKey();
    net = connect(`/ws?role=admin&key=${encodeURIComponent(activeKey)}`, {
      onStatus: setOnline,
      onDenied: () => { keyStore.set(''); setDenied(true); },
      onMessage: (msg) => {
        if (msg.t === 'rooms') {
          if (activeKey) keyStore.set(activeKey);
          keepFresh(msg.version);
          setData(msg);
          setError('');
        }
        if (msg.t === 'created') {
          setName('');
          setFreshCode(msg.room.code);
        }
        if (msg.t === 'error') setError(msg.message);
      },
    });
  }, []);

  if (denied) return html`<${Unlock} />`;
  if (!data) return html`<main class="loading"><h1>Host Admin</h1></main>`;

  const baseUrl = data.links?.online || data.links?.wifi || location.origin;
  const create = (e) => {
    e.preventDefault();
    setError('');
    net.send({ t: 'create_room', name });
  };
  const rooms = [...data.rooms].sort((a, b) => (a.code === freshCode ? -1 : b.code === freshCode ? 1 : b.createdAt - a.createdAt));

  return html`<div class="admin-stage">
    <main class="admin-shell">
      <header class="admin-top">
        <div>
          <p class="kicker">Host Admin Site</p>
          <h1>Ugly Sweater Party</h1>
          <p class="admin-sub">Start a new room anytime. Previous rooms stay active with their players and scores until you close them.</p>
        </div>
        <div class="admin-nav">
          <a class="quiet" href="/">Player site</a>
          ${hostKey() && html`<button class="quiet" type="button" onClick=${() => { keyStore.set(''); location.href = '/admin'; }}>Lock</button>`}
        </div>
      </header>

      <section class="patch create-room">
        <form onSubmit=${create}>
          <div class="create-fields">
            <label for="room-name">Start a new room</label>
            <input id="room-name" value=${name} maxlength="28" onInput=${(e) => setName(e.target.value)} placeholder="Optional label (e.g. Friends, Round 2)" autocomplete="off" />
          </div>
          <button class="primary" type="submit">Create new room</button>
        </form>
        ${error && html`<p class="error" role="alert">${error}</p>`}
        <p class="hint">Guests never see this page. Share each room's player link or let them scan the QR code on that room's TV screen.</p>
      </section>

      <section class="rooms-section">
        <div class="rooms-header">
          <h2>Active rooms (${rooms.length})</h2>
          <span class="admin-note">Player entry page: <code>${baseUrl.replace(/^https?:\/\//, '')}</code></span>
        </div>
        ${rooms.length
          ? html`<div class="room-grid">${rooms.map((room) => html`<${RoomCard}
              key=${room.code}
              room=${room}
              baseUrl=${baseUrl}
              isNew=${room.code === freshCode}
              onClose=${(code) => net.send({ t: 'close_room', code })}
              onRename=${(code, nextName) => net.send({ t: 'rename_room', code, name: nextName })}
            />`)}</div>`
          : html`<div class="patch empty-rooms"><h2>No active rooms</h2><p class="hint">Create a room above to start a party.</p></div>`}
      </section>
    </main>
    ${!online && html`<div class="offline">Lost the connection. Trying again</div>`}
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));
