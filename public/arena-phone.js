// Phone controllers for the three real-time games.
import { html, useState, useEffect, useLayoutEffect, useRef } from '/vendor/preact.js';
import { knit } from '/knit.js';
import { serverNow, Knit, Person, byId, list, useSeconds, ordinal } from '/shared.js';

export const live = { tick: () => {}, beat: () => {}, tell: () => {} };
const buzz = (pattern) => navigator.vibrate?.(pattern);
export const Gain = ({ points }) => html`<p class="gain">${points ? `+${points} points` : 'No points this time'}</p>`;
export const steady = (ref) => useEffect(() => { // no zooming, scrolling or text selection while thumbs are busy
  const hold = (e) => e.preventDefault();
  const el = ref.current;
  el?.addEventListener('touchstart', hold, { passive: false });
  return () => el?.removeEventListener('touchstart', hold);
}, []);

// ---- Snowball Fight ----

export function SnowPad({ view, send }) {
  const s = view.scene;
  const root = useRef();
  const stick = useRef({ pointer: null, x: 0, y: 0, sent: '0,0' }).current;
  const seconds = useSeconds(s.phase === 'countdown' ? s.endsAt : null);
  const [throws, setThrows] = useState(0);
  const [held, setHeld] = useState(false);
  const out = s.phase === 'play' && !s.lives;
  useEffect(() => { if (s.lives < 3 && s.phase === 'play') buzz([60, 40, 60]); }, [s.lives]);
  useEffect(() => {
    const id = setInterval(() => { // only when the thumb has actually moved
      const now = `${stick.x.toFixed(2)},${stick.y.toFixed(2)}`;
      if (now === stick.sent) return;
      stick.sent = now;
      send({ t: 'move', x: Number(stick.x.toFixed(2)), y: Number(stick.y.toFixed(2)) });
    }, 45);
    return () => clearInterval(id);
  }, []);
  // One set of controls, driven by touches or by a mouse. Each finger is followed separately, so two never get in each other's way.
  const pad = useRef({}).current;
  pad.out = out;
  pad.show = () => { const el = root.current?.querySelector('.stick'); el?.style.setProperty('--x', stick.x); el?.style.setProperty('--y', stick.y); };
  pad.grab = (id, x, y) => Object.assign(stick, { pointer: id, ox: x, oy: y });
  pad.drag = (x, y) => {
    const reach = Math.max(34, innerWidth * 0.12);
    const [dx, dy] = [(x - stick.ox) / reach, (y - stick.oy) / reach];
    const far = Math.max(1, Math.hypot(dx, dy));
    Object.assign(stick, { x: dx / far, y: dy / far });
    pad.show();
  };
  pad.letGo = () => { Object.assign(stick, { pointer: null, x: 0, y: 0 }); pad.show(); };
  pad.fire = (on) => {
    if (on === !!pad.firing) return;
    pad.firing = on;
    send({ t: 'fire', on });
    setHeld(on);
    if (on) { buzz(12); setThrows((n) => n + 1); }
  };
  useEffect(() => {
    const el = root.current;
    const throwing = new Set();
    const touch = (e) => {
      e.preventDefault(); // no zooming, scrolling or selecting
      if (e.type === 'touchstart') {
        for (const t of e.changedTouches) {
          if (!pad.out && t.clientX < innerWidth / 2) { if (stick.pointer === null) pad.grab(t.identifier, t.clientX, t.clientY); } else throwing.add(t.identifier);
        }
      }
      // Trust the list of fingers still down, so a lost event can never leave a control stuck.
      const down = new Map([...e.touches].map((t) => [t.identifier, t]));
      for (const id of throwing) if (!down.has(id)) throwing.delete(id);
      const thumb = down.get(stick.pointer);
      if (thumb) pad.drag(thumb.clientX, thumb.clientY); else if (typeof stick.pointer === 'number') pad.letGo();
      pad.fire(throwing.size > 0);
    };
    const drop = () => { throwing.clear(); pad.letGo(); pad.fire(false); };
    const kinds = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
    for (const kind of kinds) el.addEventListener(kind, touch, { passive: false });
    document.addEventListener('visibilitychange', drop);
    return () => { for (const kind of kinds) el.removeEventListener(kind, touch); document.removeEventListener('visibilitychange', drop); };
  }, []);
  const mouse = (fn) => (e) => { if (e.pointerType === 'touch') return; e.preventDefault(); fn(e); };
  const down = mouse((e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* already lifted */ } pad.grab('mouse', e.clientX, e.clientY); });
  const move = mouse((e) => { if (stick.pointer === 'mouse') pad.drag(e.clientX, e.clientY); });
  const up = mouse(() => { if (stick.pointer === 'mouse') pad.letGo(); });
  const title = s.phase === 'countdown' ? `Find this on the TV` : s.phase === 'roundend' ? (s.order[0] === view.me.id ? 'You win the round' : `${ordinal(s.order.indexOf(view.me.id) + 1)} place`) : out ? 'You are out' : `${s.standing} standing`;
  return html`<main ref=${root} class=${`snowpad ${out ? 'out' : ''}`}><div class="hoof-top">
      ${s.phase === 'countdown' ? html`<${Knit} name=${view.me.motif} color="#F7ECD6" cls="hero" />` : ''}<h1>${title}</h1>
      ${s.phase === 'roundend' ? html`<${Gain} points=${s.gains[view.me.id]} />` : out ? html`<p>Drop giant snowballs on whoever is left.</p>` : html`<p class="lives" aria-label=${`${s.lives} lives left`}>${[0, 1, 2].map((i) => html`<i class=${i < s.lives ? 'on' : ''}></i>`)}</p>`}</div>
    <div class="pads"><div class="stick" role="application" aria-label="Drag to move" onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up}><i></i><span>${seconds ? Math.min(3, seconds) : 'Drag to move'}</span></div>
      <button class=${`throw ${held ? 'held' : ''}`} onPointerDown=${mouse(() => pad.fire(true))} onPointerUp=${mouse(() => pad.fire(false))} onPointerLeave=${mouse(() => pad.fire(false))}><i key=${throws} class=${throws ? 'reload' : ''}></i>${out ? 'Drop one' : html`<span>Throw<small>Hold to keep throwing</small></span>`}</button></div></main>`;
}

export function SnowResults({ view }) {
  const { ranking } = view.scene;
  const i = ranking.findIndex((r) => r.id === view.me.id);
  const mine = ranking[i];
  return html`<main class="screen centre"><${Knit} name=${view.me.motif} color=${i === 0 ? '#E8B23A' : '#F7ECD6'} cls="hero" /><h1>${i === 0 ? 'You rule the snow' : mine ? `${ordinal(i + 1)} place` : 'Snowball Fight is over'}</h1>
    ${mine && html`<p>${mine.hits} ${mine.hits === 1 ? 'hit' : 'hits'} landed, ${mine.wins} ${mine.wins === 1 ? 'round' : 'rounds'} won.</p><${Gain} points=${mine.points} />`}</main>`;
}

// ---- Quick Draw ----

export function Duel({ view, send }) {
  const s = view.scene;
  const who = byId(view);
  const root = useRef();
  const me = view.me.id;
  const [locked, setLocked] = useState(false);
  const draw = useRef({ seen: 0, sent: false }).current;
  steady(root);
  useLayoutEffect(() => {
    if (s.phase === 'wait') { Object.assign(draw, { seen: 0, sent: false }); setLocked(false); }
    if (s.phase !== 'go') return;
    const id = requestAnimationFrame(() => { draw.seen = performance.now(); }); // the frame Santa is painted in
    return () => cancelAnimationFrame(id);
  }, [s.phase, view.sceneId]);
  const other = who(s.a === me ? s.b : s.a).name;
  if (!s.dueling) {
    const can = s.phase === 'ready' && s.first;
    return html`<main class="screen centre" ref=${root}><p class="kicker">${s.round}</p><h1>${who(s.a).name} vs ${who(s.b).name}</h1>
      ${s.phase === 'point' ? html`<p>${s.point.early ? `${who(s.point.early).name} went too early.` : `${who(s.point.winner).name} was faster.`}</p>${s.point.over && s.bet && html`<${Gain} points=${s.gains[me]} />`}`
        : can ? html`<p>Who wins? A right guess is worth 25 points.</p><div class="ballot">${[s.a, s.b].map((id) => html`<button key=${id} class=${s.bet === id ? 'picked' : ''} aria-pressed=${s.bet === id} onClick=${() => { buzz(10); send({ t: 'bet', target: id }); }}><${Person} p=${who(id)} /></button>`)}</div>`
          : html`<p>${s.bet ? `You picked ${who(s.bet).name}. ` : ''}Watch the big screen, and heckle.</p>`}</main>`;
  }
  const tap = (e) => {
    e.preventDefault();
    if (draw.sent || !['wait', 'go'].includes(s.phase)) return;
    draw.sent = true;
    setLocked(true);
    if (s.phase === 'go' && draw.seen) { buzz(20); send({ t: 'draw', ms: Math.max(1, Math.round(performance.now() - draw.seen)) }); } else { buzz([80, 40, 80]); send({ t: 'draw', early: true }); }
  };
  const point = s.phase === 'point' ? s.point : null;
  const body = s.phase === 'ready' ? html`<p class="kicker">${s.round}. First to ${s.target}</p><h1>${s.again ?? `You vs ${other}`}</h1><p>Tap anywhere the moment you see Santa. Nothing else counts.</p>`
    : point ? html`<h1>${point.early === me ? 'Too early' : point.winner === me ? (point.over ? (s.round === 'Final' ? 'You are the champion' : 'You go through') : 'Point to you') : point.over ? 'You are out' : `Point to ${other}`}</h1><p>${point.times[me] ? `${point.times[me]} ms` : point.toss ? 'It went to a coin toss.' : ''}</p><p class="kicker">${s.a === me ? `${s.sa} to ${s.sb}` : `${s.sb} to ${s.sa}`}</p>`
      : s.phase === 'go' ? html`<img src=${knit('santa', '#D8263C', 26)} alt="Santa" />`
        : locked ? html`<h1>Too early</h1>` : s.show ? html`<img src=${knit(s.show, '#F7ECD6', 26)} alt="" />` : html`<h1>Wait for Santa</h1>`;
  return html`<main ref=${root} class=${`draw ${s.phase} ${point ? (point.winner === me ? 'won' : 'lost') : ''}`} onPointerDown=${tap}>${body}</main>`;
}

export function DuelResults({ view }) {
  const s = view.scene;
  const who = byId(view);
  const mine = s.ranking.find((r) => r.id === view.me.id);
  const won = s.champion === view.me.id;
  return html`<main class="screen centre"><${Knit} name=${view.me.motif} color=${won ? '#E8B23A' : '#F7ECD6'} cls="hero" /><h1>${won ? 'Quickest draw at the party' : `${who(s.champion).name} wins`}</h1>
    ${mine && html`<p>You won ${mine.wins} ${mine.wins === 1 ? 'match' : 'matches'}.</p><${Gain} points=${mine.wins * 100 + (won ? 300 : 0)} />`}${s.fastest && html`<p>Fastest: ${who(s.fastest.id).name}, ${s.fastest.ms} ms.</p>`}</main>`;
}

// ---- Tug of War ----

export function Tug({ view, send }) {
  const s = view.scene;
  const who = byId(view);
  const root = useRef();
  const [word, setWord] = useState(null);
  const seconds = useSeconds(s.phase === 'countdown' ? s.endsAt : null);
  steady(root);
  const set = (name, value) => root.current?.style.setProperty(name, value);
  const mine = s.mine ?? 0;
  useEffect(() => { set('--rope', ((mine ? 1 : -1) * s.rope) / 100); }, [s.rope, s.phase]);
  useEffect(() => {
    live.tick = (tick) => set('--rope', ((mine ? 1 : -1) * tick.rope) / 100);
    live.beat = (msg) => setWord({ ...msg, at: performance.now() });
    return () => { live.tick = () => {}; live.beat = () => {}; };
  }, [mine]);
  useEffect(() => {
    setWord(null);
    if (s.phase !== 'pull') return;
    let frame;
    const loop = () => {
      const now = serverNow() - s.startAt;
      const next = s.beats.findIndex((t) => t > now);
      if (next >= 0) {
        const gap = next ? s.beats[next] - s.beats[next - 1] : 720;
        set('--ring', Math.min(1, (s.beats[next] - now) / gap));
        set('--pulse', next ? Math.max(0, 1 - (now - s.beats[next - 1]) / 160) : 0);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [s.phase, s.round]);
  const tap = (e) => {
    e.preventDefault();
    if (s.phase !== 'pull' || s.mine === null) return;
    const now = serverNow() - s.startAt;
    let k = 0;
    for (let i = 1; i < s.beats.length && s.beats[i - 1] < now; i++) if (Math.abs(s.beats[i] - now) < Math.abs(s.beats[k] - now)) k = i;
    buzz(12);
    send({ t: 'pull', k, off: Math.round(now - s.beats[k]) });
  };
  if (s.mine === null) return html`<main class="screen centre" ref=${root}><h1>You are in next round</h1></main>`;
  const team = s.teams[mine];
  return html`<main ref=${root} class=${`tugpad side${mine}`}><div class="hoof-top"><h1>${s.phase === 'countdown' ? team.name : s.phase === 'pullend' ? (s.side === mine ? 'You pulled it' : 'Dragged in') : word?.word ?? 'On the beat'}</h1>
      <div class="ropebar"><i></i></div><p>${s.phase === 'countdown' ? `With ${list(team.ids.filter((id) => id !== view.me.id).map((id) => who(id).name)) || 'just you'}` : s.phase === 'pullend' ? html`<${Gain} points=${s.gains[view.me.id]} />` : 'One tap each time the ring closes'}</p></div>
    <button class=${`beat ${word ? (word.good ? 'good' : 'bad') : ''}`} onPointerDown=${tap}><i class="ring"></i><span>${s.phase === 'countdown' ? seconds : s.phase === 'pull' ? 'Pull' : ''}</span></button></main>`;
}

export function TugResults({ view }) {
  const s = view.scene;
  const i = s.rhythm.findIndex((r) => r.id === view.me.id);
  const won = s.mine === s.side;
  return html`<main class="screen centre"><h1>${s.mine === null ? `${s.teams[s.side].name} wins` : won ? 'Your team wins' : 'Your team got wet'}</h1>${i >= 0 && html`<p>${i === 0 ? 'Best rhythm in the room' : 'Your rhythm'}: ${s.rhythm[i].percent}%</p>`}${s.mine !== null && html`<${Gain} points=${s.gains[view.me.id]} />`}</main>`;
}
