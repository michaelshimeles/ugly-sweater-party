import { html, render, useState, useEffect, useRef } from '/vendor/preact.js';
import { dressPage } from '/knit.js';
import * as arena from '/arena-phone.js';
import * as swipe from '/swipe-phone.js';
import { INKS, INK_NAMES, SIZES, SHEET, PAPER, inkStroke } from '/ink.js';
import { connect, syncClock, useSeconds, Timer, Knit, Person, Steps, RULES, byId, list, resultLines, Tiles, clock, ordinal, Art, keepFresh } from '/shared.js';

dressPage();
const playMatch = location.pathname.match(/^\/play\/([A-Za-z0-9]{2,12})$/);
const urlRoom = playMatch ? playMatch[1].toUpperCase() : null;

const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, v) { try { v ? localStorage.setItem(key, v) : localStorage.removeItem(key); } catch { /* private window */ } },
  tokenFor(code) {
    if (!code) return null;
    return this.get(`sweater-token:${code}`) || this.get('sweater-token');
  },
  allTokens() {
    const out = new Set();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k === 'sweater-token' || k?.startsWith('sweater-token:')) {
          const v = localStorage.getItem(k);
          if (v) out.add(v);
        }
      }
    } catch { /* private window */ }
    return [...out];
  },
  save(code, token) {
    if (code) {
      this.set(`sweater-token:${code}`, token);
      this.set('sweater-last-room', code);
    } else {
      this.set('sweater-token', token);
    }
  },
  clear(code) {
    if (code) {
      const tok = this.get(`sweater-token:${code}`);
      this.set(`sweater-token:${code}`, null);
      if (tok && this.get('sweater-token') === tok) this.set('sweater-token', null);
      if (this.get('sweater-last-room') === code) this.set('sweater-last-room', null);
    }
  },
  removeToken(token) {
    if (!token) return;
    try {
      const drop = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if ((k === 'sweater-token' || k?.startsWith('sweater-token:')) && localStorage.getItem(k) === token) drop.push(k);
      }
      for (const k of drop) localStorage.removeItem(k);
    } catch { /* private window */ }
  },
  syncSessions(validSessions) {
    const valid = new Set(validSessions.map((s) => s.token));
    try {
      const drop = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k === 'sweater-token' || k?.startsWith('sweater-token:')) {
          if (!valid.has(localStorage.getItem(k))) drop.push(k);
        }
      }
      for (const k of drop) localStorage.removeItem(k);
      for (const s of validSessions) localStorage.setItem(`sweater-token:${s.code}`, s.token);
      if (localStorage.getItem('sweater-token')) localStorage.removeItem('sweater-token');
    } catch { /* private window */ }
  },
};
const buzz = (pattern) => navigator.vibrate?.(pattern);
let net;
let onProgress = () => {};
let onNotice = () => {};
let onDrawing = () => {};
let onRejoin = () => {};

async function stayAwake() {
  try { await navigator.wakeLock?.request('screen'); } catch { /* not allowed, no harm done */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) stayAwake(); });

function Join({ error, roomInfo, sessions, onLeaveSession }) {
  const [name, setName] = useState('');
  const [room, setRoom] = useState('');
  const bound = Boolean(urlRoom);
  const needRoom = !bound && roomInfo.needRoom;
  const submit = (e) => {
    e.preventDefault();
    stayAwake();
    net.send(needRoom ? { t: 'join', name, room: room.trim().toUpperCase() } : { t: 'join', name });
  };
  const roomLabel = bound ? `Room ${urlRoom}${roomInfo.name ? ` · ${roomInfo.name}` : ''}` : null;
  return html`<main class="screen join-form">
    ${roomLabel && html`<p class="kicker">${roomLabel}</p>`}
    <h1>Ugly Sweater Party</h1>
    ${!bound && sessions.length > 0 && html`<section class="patch saved-rooms">
      <div class="saved-head"><h2>Your rooms</h2><p class="hint">Rejoin an active room or remove yourself from it.</p></div>
      <ul class="saved-list">${sessions.map((s) => html`<li key=${s.code}>
        <div class="saved-info">
          <div class="saved-top"><span class="mini-code">${s.code}</span><strong>${s.roomName || `Room ${s.code}`}</strong><small>${s.sceneTitle}</small></div>
          <div class="saved-me"><${Person} p=${{ name: s.playerName, color: s.color, motif: s.motif }} />${s.score > 0 && html`<b>${s.score} pts</b>`}</div>
        </div>
        <div class="saved-actions">
          <a class="primary sm" href=${`/play/${s.code}`}>Rejoin</a>
          <button class="quiet sm" type="button" onClick=${() => onLeaveSession(s)}>Remove me</button>
        </div>
      </li>`)}</ul>
    </section>`}
    <form class="patch" onSubmit=${submit}>
      ${!bound && sessions.length > 0 && html`<h2>Join a room</h2>`}
      ${needRoom && html`<label for="room">Room code</label>
      <input id="room" class="room-code-input" value=${room} onInput=${(e) => setRoom(e.target.value.toUpperCase())} maxlength="12" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="next" placeholder="Code on the TV (e.g. ABCD)" />`}
      <label for="name">Your name</label>
      <input id="name" value=${name} onInput=${(e) => setName(e.target.value)} maxlength="14" autocomplete="off" autocapitalize="words" enterkeyhint="go" placeholder="What the family calls you" />
      ${error && html`<p class="error" role="alert">${error}</p>`}
      <button class="primary" disabled=${!name.trim() || (needRoom && !room.trim())}>Join the party</button>
    </form>
    ${bound
      ? html`<a class="switch-link" href="/">All rooms / join another</a>`
      : html`<div class="host-cta"><a class="quiet sm" href="/admin">Start a new room (Host Admin)</a></div>`}
  </main>`;
}

function Lobby({ view, onLeaveRoom }) {
  const place = [...view.players].sort((a, b) => b.score - a.score).findIndex((p) => p.id === view.me.id) + 1;
  const captain = view.players.find((p) => p.id === view.captainId);
  const scored = view.players.some((p) => p.score > 0);
  const room = view.room;
  return html`<main class=${`screen ${view.me.captain ? '' : 'centre'}`}>
    <div class="badge">
      ${room?.code && html`<p class="room-crumb">Room ${room.code}${room.name ? ` · ${room.name}` : ''}</p>`}
      <${Knit} name=${view.me.motif} color="#F7ECD6" cls="hero" /><h1>${view.me.name}</h1>
      <p>${scored ? `${view.me.score} points, ${ordinal(place)} of ${view.players.length}` : 'You are in. Find your colour on the big screen.'}</p></div>
    ${view.me.captain
      ? html`<section class="stack"><p class="kicker">You run the show. Pick a game</p>${view.games.map((g) => html`<button class="game" disabled=${!g.ready} onClick=${() => net.send({ t: 'control', do: 'start', game: g.id, sceneId: view.sceneId })}>
          <${Knit} name=${RULES[g.id].icon} color="#8E1F2F" /><span><strong>${g.title}</strong><small>${g.ready ? RULES[g.id].blurb : `Needs ${g.min} players`}</small></span></button>`)}</section>`
      : html`<p class="kicker">${captain ? `${captain.name} is picking a game` : 'Waiting for a game'}</p>`}
    <div class="lobby-foot">
      <a class="switch-link" href="/">Switch room</a>
      <button class="switch-link danger-link" type="button" onClick=${onLeaveRoom}>Leave room</button>
    </div>
  </main>`;
}

const Intro = ({ view }) => html`<main class="screen"><div class="badge"><${Knit} name=${RULES[view.scene.game].icon} color="#F7ECD6" cls="hero" /><h1>${RULES[view.scene.game].title}</h1></div>
  <section class="patch"><${Steps} game=${view.scene.game} /></section></main>`;

function Hooves({ view }) {
  const s = view.scene;
  const root = useRef();
  const [next, setNext] = useState(null);
  const [caught, setCaught] = useState(false);
  const live = useRef({ last: null, pending: 0, frozen: false, frozenAt: 0, running: false, steps: 0 });
  const l = live.current;
  if (s.frozen && !l.frozen) { l.frozenAt = performance.now(); buzz([80, 40, 80]); }
  l.frozen = s.frozen;
  l.running = s.phase === 'run' && !s.finished;
  const paint = () => root.current?.style.setProperty('--at', Math.min(1, l.steps / s.goal));

  useEffect(() => {
    onProgress = (progress) => {
      const mine = progress[view.me.id];
      if (!mine) return;
      l.steps = mine[0] + l.pending;
      paint();
    };
    const flush = setInterval(() => {
      if (l.pending) net.send({ t: 'tap', n: l.pending });
      l.pending = 0;
    }, 100);
    const stopZoom = (e) => e.preventDefault();
    root.current.addEventListener('touchstart', stopZoom, { passive: false });
    return () => { onProgress = () => {}; clearInterval(flush); };
  }, []);

  const tap = (side) => {
    if (!l.running) return;
    if (l.frozen) {
      if (performance.now() - l.frozenAt < 450) return; // time to react
      net.send({ t: 'flinch' });
      buzz(200);
      setCaught(true);
      setTimeout(() => setCaught(false), 700);
      return;
    }
    if (side === l.last) return;
    l.last = side;
    l.pending++;
    l.steps++;
    setNext(side === 'left' ? 'right' : 'left');
    buzz(8);
    paint();
  };
  const seconds = useSeconds(s.phase === 'countdown' ? s.endsAt : null);
  const title = s.finished ? `${ordinal(s.place)}!` : s.phase === 'countdown' ? `${Math.min(3, seconds)}` : caught ? 'Santa saw that' : s.frozen ? 'Freeze!' : 'Run!';
  return html`<main ref=${root} class=${`hooves ${s.finished ? 'finished' : s.frozen ? 'frozen' : ''} ${caught ? 'caught' : ''}`}>
    <div class="hoof-top"><h1>${title}</h1><div class="meter"><i></i></div>
      <p>${s.finished ? 'You made it. Heckle the others.' : s.frozen ? 'Thumbs off' : 'Left, right, left, right'}</p></div>
    <div class="pads">
      ${['left', 'right'].map((side) => html`<button key=${side} class=${next === side || (next === null && side === 'left') ? 'next' : ''} disabled=${s.finished} onPointerDown=${(e) => { e.preventDefault(); tap(side); }}>${side === 'left' ? 'Left' : 'Right'}</button>`)}
    </div>
  </main>`;
}

const Ballot = ({ ids, mine, who, me }) => html`<div class="ballot">${ids.filter((id) => id !== me).map((id) => html`
  <button key=${id} class=${mine === id ? 'picked' : ''} aria-pressed=${mine === id} onClick=${() => { buzz(10); net.send({ t: 'vote', target: id }); }}><${Person} p=${who(id)} /></button>`)}</div>`;
const Gain = ({ points }) => html`<p class="gain">${points ? `+${points} points` : 'No points this time'}</p>`;
const SitOut = () => html`<main class="screen centre"><h1>You are in next round</h1><p>Watch the big screen for now.</p></main>`;

function Peek({ secret, category }) {
  const [open, setOpen] = useState(false);
  const show = (e) => { e.preventDefault(); setOpen(true); };
  const hide = () => setOpen(false);
  return html`<button class=${`peek ${open ? 'open' : ''}`} onPointerDown=${show} onPointerUp=${hide} onPointerLeave=${hide} onPointerCancel=${hide} onContextMenu=${(e) => e.preventDefault()}
    onKeyDown=${(e) => { if (e.key === ' ' || e.key === 'Enter') show(e); }} onKeyUp=${hide} onBlur=${hide}>
    <small>${category}</small>
    ${open ? html`<strong>${secret.impostor ? 'You are the impostor' : secret.word}</strong><small>${secret.impostor ? 'Bluff. You only know the category.' : 'Everyone but the impostor has this word.'}</small>`
      : html`<strong>Hold to peek</strong><small>Keep your screen to yourself</small>`}
  </button>`;
}

function Impostor({ view }) {
  const s = view.scene;
  const who = byId(view);
  const me = view.me.id;
  if (s.phase === 'result') {
    const [title, line] = resultLines(s, who);
    return html`<main class="screen centre"><p class="kicker">The word was ${s.word}</p><h1>${title}</h1><p>${line}</p>${s.playing && html`<${Gain} points=${s.gains[me]} />`}</main>`;
  }
  if (!s.playing) return html`<${SitOut} />`;
  if (s.phase === 'guess') return s.impostorId === me
    ? html`<main class="screen"><div class="ask"><${Timer} endsAt=${s.endsAt} /><h1 class="question">They caught you. What was the word?</h1></div>
        <div class="ballot words">${s.words.map((w) => html`<button key=${w} onClick=${() => net.send({ t: 'guess', word: w })}>${w}</button>`)}</div></main>`
    : html`<main class="screen centre"><h1>${who(s.impostorId).name} is the impostor</h1><p>They get one guess at the word. Look innocent.</p></main>`;
  if (s.phase === 'vote') return html`<main class="screen"><div class="ask"><${Timer} endsAt=${s.endsAt} /><h1 class="question">Who is the impostor?</h1></div>
    <${Ballot} ids=${s.order} mine=${s.myVote} who=${who} me=${me} /></main>`;
  const speaker = s.turns[s.turn];
  const ready = s.ready.includes(me);
  return html`<main class="screen">
    <${Peek} secret=${s.secret} category=${s.category} key=${s.round} />
    ${s.phase === 'deal' && html`<button class="primary" disabled=${ready} onClick=${() => net.send({ t: 'ready' })}>${ready ? `Waiting for ${s.order.filter((id) => who(id).connected).length - s.ready.length} more` : 'Got it'}</button>`}
    ${s.phase === 'clues' && (speaker === me
      ? html`<div class="your-turn"><h1>Your turn</h1><p>Say one clue out loud.</p><button class="primary" onClick=${() => { net.send({ t: 'said' }); }}>I said it</button></div>`
      : html`<div class="badge"><h1>${who(speaker).name} is up</h1><p>Listen for anything vague.</p></div>`)}
    ${s.phase === 'discuss' && html`<div class="badge"><h1>Who is faking it?</h1><p>Talk it out. Voting opens soon.</p><${Timer} endsAt=${s.endsAt} /></div>`}
  </main>`;
}

const KEYS = ['qwertyuiop', 'asdfghjkl', '>zxcvbnm<'];
function WordleBoard({ view }) {
  const { rows, done, place } = view.scene.mine;
  const [typed, setTyped] = useState('');
  const [notice, setNotice] = useState(null);
  const live = useRef({});
  live.current = { typed, done };
  useEffect(() => { setTyped(''); setNotice(null); }, [rows.length]);
  const press = (key) => {
    const now = live.current;
    if (now.done) return;
    if (key === '>') {
      if (now.typed.length < 5) return setNotice({ text: 'Needs five letters', at: Date.now() });
      return net.send({ t: 'word', word: now.typed });
    }
    setNotice(null);
    buzz(6);
    setTyped((word) => (key === '<' ? word.slice(0, -1) : (word + key).slice(0, 5)));
  };
  useEffect(() => {
    onNotice = (text) => { setNotice({ text, at: Date.now() }); buzz([40, 40, 40]); };
    const type = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key === 'Enter' ? '>' : e.key === 'Backspace' ? '<' : /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : null;
      if (key) { e.preventDefault(); press(key); }
    };
    addEventListener('keydown', type);
    return () => { onNotice = () => {}; removeEventListener('keydown', type); };
  }, []);
  const known = {};
  for (const { word, marks } of rows) [...word].forEach((c, i) => { if (!known[c] || 'xyg'.indexOf(marks[i]) > 'xyg'.indexOf(known[c])) known[c] = marks[i]; });
  const solved = view.scene.solved;
  return html`<main class="wordle">
    <div class="wordle-top"><p role="status">${notice?.text ?? (place ? `${ordinal(place)}! Solved in ${rows.length}` : done ? 'Out of guesses' : solved ? `${solved} solved it. Keep going` : `Word ${view.scene.round} of ${view.scene.rounds}`)}</p><p>${view.scene.finished} of ${view.scene.racing} finished</p></div>
    <div class="board"><div>${[0, 1, 2, 3, 4, 5].map((i) => {
      const row = rows[i];
      const current = i === rows.length && !done;
      return html`<${Tiles} key=${current && notice ? `${i}-${notice.at}` : i} word=${row?.word ?? (current ? typed : '')} marks=${row?.marks} cls=${current && notice ? 'shake' : ''} />`;
    })}</div></div>
    ${done
      ? html`<div class="wordle-done"><h1>${place === 1 ? 'You got it first' : place ? 'You got it' : 'So close'}</h1><p>${place ? 'Watch the others sweat.' : 'The word comes up when the round ends.'}</p></div>`
      : html`<div class="keys">${KEYS.map((line) => html`<div>${[...line].map((k) => html`<button key=${k} class=${`${known[k] ?? ''} ${k === '>' || k === '<' ? 'wide' : ''}`} aria-label=${k === '>' ? 'Enter' : k === '<' ? 'Delete' : k} onPointerDown=${(e) => { e.preventDefault(); press(k); }}>${k === '>' ? 'Enter' : k === '<' ? 'Del' : k}</button>`)}</div>`)}</div>`}
  </main>`;
}

function WordleResult({ view }) {
  const s = view.scene;
  const who = byId(view);
  const mine = s.ranking.find((r) => r.id === view.me.id);
  const first = s.ranking[0]?.place ? s.ranking[0] : null;
  return html`<main class="screen centre"><p class="kicker">The word was</p><${Tiles} word=${s.answer} marks="ggggg" cls="answer" />
    <h1>${!first ? 'Nobody got it' : first.id === view.me.id ? 'You got it first' : `${who(first.id).name} got it first`}</h1>
    ${first && html`<p>In ${clock(first.seconds)}, with ${first.tries} ${first.tries === 1 ? 'guess' : 'guesses'}.</p>`}${mine && html`<${Gain} points=${mine.points} />`}</main>`;
}

const Missed = ({ missed }) => (missed.length ? html`<section class="patch missed"><h2>Worth a look</h2><ul>${missed.map((m) => html`<li key=${m.q}><span>${m.q}</span><b>${m.answer}</b><small>${m.ref}. You said ${m.said}.</small></li>`)}</ul></section>` : html`<p class="gain">Not one wrong answer</p>`);

function Trivia({ view }) {
  const s = view.scene;
  const who = byId(view);
  if (s.phase === 'results') {
    const mine = s.ranking.find((r) => r.id === view.me.id);
    const best = s.ranking[0]?.right ?? 0;
    const top = s.ranking.filter((r) => r.right === best);
    return html`<main class="screen"><div class="badge"><h1>${mine ? `${mine.right} of ${s.total}` : 'All done'}</h1>
      <p>${!best ? 'Tough one.' : mine?.right === best ? (top.length > 1 ? 'You tied for first.' : 'You win.') : `${list(top.map((r) => who(r.id).name))} got ${best}.`}</p><${Gain} points=${mine?.points} /></div>
      ${mine && html`<${Missed} missed=${s.missed} />`}</main>`;
  }
  if (!s.playing) return html`<${SitOut} />`;
  const m = s.mine;
  if (m.done) return html`<main class="screen"><div class="badge"><h1>${m.right} of ${s.total}</h1><p>${s.racing - s.finished > 0 ? `You are finished. ${s.racing - s.finished} still going.` : 'Everyone is finished.'}</p></div><${Missed} missed=${m.missed} /></main>`;
  const answered = m.pick !== null;
  return html`<main class="screen trivia-card" key=${m.at}><p class="kicker">Question ${m.at + 1} of ${s.total}. ${m.right} right</p><h1 class="question">${m.question}</h1>
    <div class="choices">${m.options.map((option, i) => html`<button key=${i} disabled=${answered} class=${!answered ? '' : i === m.answer ? 'right' : i === m.pick ? 'wrong' : 'other'} onClick=${() => { buzz(10); net.send({ t: 'choose', option: i }); }}><b>${'ABCD'[i]}</b>${option}</button>`)}</div>
    ${answered && html`<div class="verdict" role="status"><h2>${m.pick === m.answer ? 'Correct' : `Not quite. It was ${m.options[m.answer]}`}</h2><p><b>${m.ref}</b>${m.note ? ` ${m.note}` : ''}</p>
      <button class="primary" onClick=${() => net.send({ t: 'onward', at: m.at })}>${m.at + 1 < s.total ? 'Next question' : 'See how I did'}</button></div>`}</main>`;
}

function Sketchpad({ view }) {
  const s = view.scene;
  const canvas = useRef();
  const pad = useRef({ strokes: [], cleared: null, pen: null, id: Date.now() }).current;
  const [tool, setTool] = useState({ c: 0, w: 1 });
  const [, redrawButtons] = useState(0);
  pad.tool = tool;
  pad.done = s.done;

  const paint = () => {
    const ctx = canvas.current.getContext('2d');
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, SHEET, SHEET);
    for (const stroke of pad.strokes) inkStroke(ctx, stroke);
    redrawButtons((n) => n + 1);
  };
  // Ink goes out while the finger is still down, so time running out never loses a line.
  const flush = () => {
    const pen = pad.pen;
    if (!pen || pen.sent === pen.stroke.p.length) return;
    net.send({ t: 'ink', ...pen.stroke, p: pen.stroke.p.slice(pen.sent) });
    pen.sent = pen.stroke.p.length;
  };
  const resend = () => { net.send({ t: 'redraw', strokes: pad.strokes }); if (pad.pen) pad.pen.sent = pad.pen.stroke.p.length; };

  useEffect(() => {
    paint();
    onDrawing = (strokes) => { if (!pad.strokes.length) { pad.strokes = strokes; paint(); } };
    onRejoin = resend; // the connection dropped, so the server may have missed something
    net.send({ t: 'mydrawing' });
    const timer = setInterval(flush, 150);
    const hold = (e) => e.preventDefault();
    canvas.current.addEventListener('touchstart', hold, { passive: false });
    return () => { flush(); clearInterval(timer); onDrawing = () => {}; onRejoin = () => {}; };
  }, []);

  const spot = (e) => {
    const box = canvas.current.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * SHEET, ((e.clientY - box.top) / box.height) * SHEET].map((n) => Math.max(0, Math.min(SHEET, Math.round(n))));
  };
  const down = (e) => {
    e.preventDefault();
    if (pad.pen || pad.done) return; // one finger at a time
    try { canvas.current.setPointerCapture(e.pointerId); } catch { /* the finger is already gone */ }
    const stroke = { k: ++pad.id, ...pad.tool, p: spot(e) };
    pad.pen = { pointer: e.pointerId, stroke, sent: 0 };
    pad.strokes.push(stroke);
    pad.cleared = null;
    inkStroke(canvas.current.getContext('2d'), stroke);
  };
  const move = (e) => {
    if (pad.pen?.pointer !== e.pointerId) return;
    const { stroke } = pad.pen;
    const ctx = canvas.current.getContext('2d');
    for (const point of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) {
      const [x, y] = spot(point);
      const [lastX, lastY] = stroke.p.slice(-2);
      if (Math.hypot(x - lastX, y - lastY) < 5) continue;
      stroke.p.push(x, y);
      inkStroke(ctx, { ...stroke, p: [lastX, lastY, x, y] });
    }
  };
  const up = (e) => {
    if (pad.pen?.pointer !== e.pointerId) return;
    flush();
    pad.pen = null;
    redrawButtons((n) => n + 1);
  };
  const undo = () => {
    if (pad.cleared) { pad.strokes = pad.cleared; pad.cleared = null; resend(); } else { pad.strokes.pop(); net.send({ t: 'undo' }); }
    paint();
  };
  const clear = () => { pad.cleared = pad.strokes; pad.strokes = []; resend(); paint(); };
  const empty = !pad.strokes.length;

  return html`<main class="sketchpad">
    <div class="ask"><${Timer} endsAt=${s.endsAt} /><h1 class="question">${s.prompt}</h1></div>
    <div class="easel"><canvas ref=${canvas} width=${SHEET} height=${SHEET} class=${s.done ? 'done' : ''} aria-label="Drawing pad" onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up} onContextMenu=${(e) => e.preventDefault()}></canvas></div>
    ${s.done
      ? html`<div class="stack"><p class="kicker">${s.finished.length} of ${s.artists.length} finished</p><button class="secondary" onClick=${() => net.send({ t: 'done', done: false })}>Keep drawing</button></div>`
      : html`<div class="inks">${INKS.map((ink, c) => html`<button key=${c} class=${`${tool.c === c ? 'on' : ''} ${ink === PAPER ? 'eraser' : ''}`} style=${`--ink:${ink}`} aria-label=${INK_NAMES[c]} aria-pressed=${tool.c === c} onClick=${() => setTool({ ...tool, c })}></button>`)}</div>
        <div class="tools">${SIZES.map((size, w) => html`<button key=${w} class=${`size ${tool.w === w ? 'on' : ''}`} aria-label=${['Thin', 'Medium', 'Thick'][w]} aria-pressed=${tool.w === w} onClick=${() => setTool({ ...tool, w })}><i style=${`--size:${6 + w * 8}px`}></i></button>`)}
          <button class="quiet" disabled=${empty && !pad.cleared} onClick=${undo}>Undo</button><button class="quiet" disabled=${empty} onClick=${clear}>Clear</button>
          <button class="primary" disabled=${empty} onClick=${() => { flush(); net.send({ t: 'done', done: true }); }}>Done</button></div>`}
  </main>`;
}

function SketchVote({ view }) {
  const s = view.scene;
  return html`<main class="screen"><div class="ask"><${Timer} endsAt=${s.endsAt} /><h1 class="question"><small>Pick the best</small> ${s.prompt}</h1></div>
    <div class="hangings">${s.show.map((art, i) => html`<button key=${art} class=${s.pick === art ? 'picked' : ''} disabled=${art === s.mine} aria-label=${`Drawing ${i + 1}`} aria-pressed=${s.pick === art} onClick=${() => { buzz(10); net.send({ t: 'pick', art }); }}>
      <${Art} art=${art} /><span>${art === s.mine ? 'Yours' : s.pick === art ? 'Your pick' : i + 1}</span></button>`)}</div></main>`;
}

function SketchResult({ view }) {
  const s = view.scene;
  const who = byId(view);
  const mine = s.ranking.find((r) => r.artist === view.me.id);
  const top = s.ranking.filter((r) => s.winners.includes(r.art));
  const won = mine && s.winners.includes(mine.art);
  return html`<main class="screen centre"><p class="kicker">${s.prompt}</p>
    <h1>${won ? 'You win this one' : top.length ? `${list(top.map((r) => who(r.artist).name))} ${top.length > 1 ? 'tie' : 'wins'}` : s.ranking.length ? 'Nobody voted' : 'Nobody drew a thing'}</h1>
    ${top[0] && html`<${Art} art=${won ? mine.art : top[0].art} cls="big" />`}
    ${mine && html`<p>${mine.votes ? `Yours got ${mine.votes} ${mine.votes === 1 ? 'vote' : 'votes'}.` : 'Yours got no votes. History will be kinder.'}</p>`}<${Gain} points=${s.gains[view.me.id]} /></main>`;
}

function Charades({ view }) {
  const s = view.scene;
  const who = byId(view);
  const guesser = who(s.guesserId).name;
  const team = s.teams[s.team].name;
  const myTeam = s.teams.find((t) => t.ids.includes(view.me.id))?.name;
  const [locked, setLocked] = useState(false);
  useEffect(() => { // a short pause so the next word is not called by accident
    if (s.phase !== 'act') return;
    setLocked(true);
    const id = setTimeout(() => setLocked(false), 900);
    return () => clearTimeout(id);
  }, [s.n, s.phase]);
  if (s.phase === 'tally') return html`<main class="screen centre"><p class="kicker">${team ? `${team}, turn ${s.round} of ${s.rounds}` : `Turn ${s.round} of ${s.rounds}`}</p>
    <h1>${s.winner !== null ? `${s.teams[s.winner].name} wins` : `${guesser} got ${s.right}`}</h1><${Gain} points=${s.gains[view.me.id]} /></main>`;
  if (s.phase === 'ready') {
    if (s.role === 'guesser') return html`<main class="screen centre"><p class="kicker">${team ?? 'Your turn'}</p><h1>You are guessing</h1><p>Watch the others, not your phone. Shout out every guess.</p>
      <button class="primary" onClick=${() => net.send({ t: 'ready' })}>I am ready</button></main>`;
    return html`<main class="screen centre"><p class="kicker">${myTeam ? `You are on ${myTeam}` : `Turn ${s.round} of ${s.rounds}`}</p>
      <h1>${s.role === 'actor' ? 'Get on your feet' : `${team} is up`}</h1><p>${s.role === 'actor' ? `${guesser} is guessing. The word shows here when the clock starts.` : 'Sit back and heckle. No helping.'}</p></main>`;
  }
  if (s.role === 'guesser') return html`<main class="screen centre"><${Timer} endsAt=${s.endsAt} /><h1>Eyes up</h1><p>Shout your guesses. You have ${s.right} so far.</p></main>`;
  return html`<main class="screen act"><div class="ask"><${Timer} endsAt=${s.endsAt} /><p class="kicker">${s.role === 'actor' ? 'Act this out together. No talking' : `${team} is acting`}</p></div>
    <div class="patch charade" key=${s.n}><strong>${s.word}</strong></div>
    ${s.role === 'actor' ? html`<div class="calls"><button class="secondary" disabled=${locked} onClick=${() => net.send({ t: 'call', got: false, n: s.n })}>Skip</button>
      <button class="primary" disabled=${locked} onClick=${() => { buzz(15); net.send({ t: 'call', got: true, n: s.n }); }}>Got it</button></div>` : ''}
    <p class="kicker">${s.right} right so far</p></main>`;
}

function RaceResults({ view }) {
  const i = view.scene.ranking.findIndex((r) => r.id === view.me.id);
  const mine = view.scene.ranking[i];
  if (!mine) return html`<${SitOut} />`;
  return html`<main class="screen centre"><${Knit} name="runA" color="#F7ECD6" cls="hero" /><h1>${ordinal(i + 1)} place</h1>
    <p>${mine.seconds ? `${mine.seconds.toFixed(1)} seconds` : 'You did not quite get there'}${mine.flinches ? `, caught ${mine.flinches} time${mine.flinches === 1 ? '' : 's'}` : ''}</p><${Gain} points=${mine.points} /></main>`;
}

function Finale({ view }) {
  const ranked = [...view.players].sort((a, b) => b.score - a.score);
  const place = ranked.findIndex((p) => p.id === view.me.id) + 1;
  const award = view.scene.awards.find((a) => a.id === view.me.id);
  return html`<main class="screen centre"><${Knit} name=${view.me.motif} color=${place === 1 ? '#E8B23A' : '#F7ECD6'} cls="hero" /><h1>${place === 1 ? 'You win Christmas' : `${ordinal(place)} place`}</h1>
    <p>${view.me.score} points</p>${award && html`<p class="gain">${award.title}</p>`}</main>`;
}

function Screen({ view, onLeaveRoom }) {
  const { type, phase, playing } = view.scene;
  if (type === 'intro') return html`<${Intro} view=${view} />`;
  if (type === 'race') return phase === 'results' ? html`<${RaceResults} view=${view} />` : playing ? html`<${Hooves} view=${view} />` : html`<${SitOut} />`;
  if (type === 'impostor') return html`<${Impostor} view=${view} />`;
  const done = phase === 'results';
  const send = (msg) => net.send(msg);
  if (type === 'snow') return done ? html`<${arena.SnowResults} view=${view} />` : playing ? html`<${arena.SnowPad} view=${view} send=${send} key=${view.scene.round} />` : html`<${SitOut} />`;
  if (type === 'slice') return done ? html`<${swipe.SliceResults} view=${view} />` : playing ? html`<${swipe.Slice} view=${view} send=${send} />` : html`<${SitOut} />`;
  if (type === 'flick') return done ? html`<${swipe.FlickResults} view=${view} />` : playing ? html`<${swipe.Flick} view=${view} send=${send} />` : html`<${SitOut} />`;
  if (type === 'duel') return done ? html`<${arena.DuelResults} view=${view} />` : html`<${arena.Duel} view=${view} send=${send} key=${`${view.scene.a}${view.scene.b}`} />`;
  if (type === 'tug') return done ? html`<${arena.TugResults} view=${view} />` : html`<${arena.Tug} view=${view} send=${send} />`;
  if (type === 'wordle') return phase === 'result' ? html`<${WordleResult} view=${view} />` : playing ? html`<${WordleBoard} view=${view} key=${view.scene.round} />` : html`<${SitOut} />`;
  if (type === 'trivia') return html`<${Trivia} view=${view} />`;
  if (type === 'sketch') return phase === 'draw' ? (playing ? html`<${Sketchpad} view=${view} key=${view.scene.round} />` : html`<${SitOut} />`) : phase === 'vote' ? html`<${SketchVote} view=${view} />` : html`<${SketchResult} view=${view} />`;
  if (type === 'charades') return html`<${Charades} view=${view} />`;
  if (type === 'finale') return html`<${Finale} view=${view} />`;
  return html`<${Lobby} view=${view} onLeaveRoom=${onLeaveRoom} />`;
}

function App() {
  const [view, setView] = useState(null);
  const initialToken = urlRoom ? store.tokenFor(urlRoom) : null;
  const [mode, setMode] = useState(initialToken ? 'loading' : 'join');
  const [roomInfo, setRoomInfo] = useState({ code: urlRoom, name: '', needRoom: false });
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState('');
  const [online, setOnline] = useState(true);
  const activeRoom = useRef(urlRoom);
  useEffect(() => {
    const query = urlRoom ? `?room=${encodeURIComponent(urlRoom)}` : '';
    net = connect(`/ws${query}`, {
      onStatus: setOnline,
      onMissing: () => setMode((m) => (m === 'closed' ? 'closed' : 'missing')),
      onOpen: () => {
        if (activeRoom.current) {
          const tok = store.tokenFor(activeRoom.current);
          if (tok) net.send({ t: 'hello', token: tok });
        } else {
          const tokens = store.allTokens();
          if (tokens.length) net.send({ t: 'check_sessions', tokens });
        }
      },
      onMessage: (msg) => {
        if (msg.t === 'room_info') setRoomInfo({ code: msg.code, name: msg.name || '', needRoom: Boolean(msg.needRoom) });
        if (msg.t === 'sessions') {
          store.syncSessions(msg.sessions);
          setSessions(msg.sessions);
        }
        if (msg.t === 'left') {
          if (msg.token) {
            store.removeToken(msg.token);
            setSessions((list) => list.filter((s) => s.token !== msg.token));
          } else {
            store.clear(msg.code || activeRoom.current);
            location.href = '/';
          }
        }
        if (msg.t === 'welcome') {
          activeRoom.current = msg.room ?? activeRoom.current;
          store.save(activeRoom.current, msg.token);
          if (msg.room && !urlRoom && location.pathname === '/') {
            try { history.replaceState(null, '', `/play/${msg.room}`); } catch { /* ignore */ }
          }
          setError('');
          setMode('play');
          onRejoin();
        }
        if (msg.t === 'drawing') onDrawing(msg.strokes);
        if (msg.t === 'view') { keepFresh(msg.view.version); syncClock(msg.view.now); setView(msg.view); }
        if (msg.t === 'race') onProgress(msg.progress);
        if (msg.t === 'tick') arena.live.tick(msg);
        if (msg.t === 'beat') arena.live.beat(msg);
        if (msg.t === 'cut' || msg.t === 'landed') arena.live.tell(msg);
        if (msg.t === 'notice') onNotice(msg.message);
        if (msg.t === 'error') setError(msg.message);
        if (msg.t === 'bye') { store.clear(activeRoom.current); setView(null); setMode('join'); }
        if (msg.t === 'closed') { store.clear(activeRoom.current); setView(null); setMode('closed'); }
        if (msg.t === 'replaced') { net.stop(); setMode('replaced'); }
      },
    });
  }, []);

  const leaveSession = (s) => {
    const label = s.roomName ? `${s.roomName} (${s.code})` : `Room ${s.code}`;
    const scoreNote = s.score > 0 ? ` (${s.score} points)` : '';
    if (!confirm(`Remove ${s.playerName}${scoreNote} from ${label}?`)) return;
    net.send({ t: 'leave', token: s.token });
  };

  const leaveCurrentRoom = () => {
    if (!view) return;
    const code = view.room?.code ?? activeRoom.current;
    const label = view.room?.name ? `${view.room.name} (${code})` : `Room ${code}`;
    const scoreNote = view.me.score > 0 ? ` (${view.me.score} points)` : '';
    if (!confirm(`Remove ${view.me.name}${scoreNote} from ${label}?`)) return;
    net.send({ t: 'leave' });
  };

  // Without localStorage the page still knows who it is until it reloads.
  if (mode === 'replaced') return html`<main class="screen centre"><h1>Playing in another tab</h1><p>Close this one, or reload to play here.</p></main>`;
  if (mode === 'missing' || mode === 'closed') return html`<main class="screen centre"><h1>${mode === 'closed' ? 'This room has closed' : 'Room not found'}</h1><p>${mode === 'closed' ? 'The host ended this room.' : 'Check the 4-letter code on the big screen.'}</p><a class="primary" href="/">Go to rooms</a></main>`;
  if (mode === 'join') return html`<${Join} error=${error} roomInfo=${roomInfo} sessions=${sessions} onLeaveSession=${leaveSession} />`;
  if (!view) return html`<main class="screen centre"><h1>Ugly Sweater Party</h1></main>`;
  // Hide the captain's buttons while thumbs are busy. The big screen still has them.
  const { type, phase } = view.scene;
  const running = (['snow', 'slice', 'flick', 'duel', 'tug'].includes(type) && phase !== 'results') || (type === 'race' && phase !== 'results') || (type === 'wordle' && phase === 'play' && view.scene.mine && !view.scene.mine.done) || (type === 'charades' && phase === 'act') || (type === 'sketch' && phase === 'draw') || (type === 'trivia' && phase === 'play' && view.scene.mine && !view.scene.mine.done);
  return html`<div class="shell">
    <${Screen} view=${view} onLeaveRoom=${leaveCurrentRoom} key=${view.scene.type + (view.scene.phase === 'results')} />
    ${view.controls.length > 0 && !running && html`<footer class="controls"><small>You run the show</small><div>${view.controls.map((c) => html`<button class=${c.quiet ? 'quiet' : 'primary'} onClick=${() => net.send({ t: 'control', do: c.do, sceneId: view.sceneId })}>${c.label}</button>`)}</div></footer>`}
    ${!online && html`<div class="offline">Reconnecting</div>`}
  </div>`;
}
render(html`<${App} />`, document.getElementById('app'));
