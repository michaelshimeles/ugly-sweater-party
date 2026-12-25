// Phone controllers for the two swiping games.
import { html, useState, useEffect, useRef } from '/vendor/preact.js';
import { knit } from '/knit.js';
import { serverNow, Knit, useSeconds, ordinal } from '/shared.js';
import { live, Gain, steady } from '/arena-phone.js';
import { flyPresents } from '/presents.js';
import { ICE_MS, addCut, middleOf, newRun, power, powerFor } from '/flight.js';

const buzz = (pattern) => navigator.vibrate?.(pattern);
const placeOf = (scores, me) => 1 + Object.values(scores).filter((n) => n > (scores[me] ?? 0)).length;

/** How far a point is from the line between two others. */
function distance(p, a, b) {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const along = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * along, p.y - a.y - dy * along);
}

const Standing = ({ points, place, right }) => html`<div class="standing"><strong>${points}</strong><span>${points ? ordinal(place) : ''}</span>${right !== null && html`<b>${right}s</b>`}</div>`;

/** Points and place, kept up to date between views. */
function useScore(view) {
  const me = view.me.id;
  const [scores, setScores] = useState(view.scene.scores);
  useEffect(() => { setScores(view.scene.scores); }, [view.sceneId]);
  return { points: scores[me] ?? 0, place: placeOf(scores, me), setScores, setPoints: (n) => setScores((all) => ({ ...all, [me]: n })) };
}

// ---- Present Slice ----

const SWIPE = 0.28; // px a ms. Slower than this is a finger resting on the glass, not a slice

export function Slice({ view, send }) {
  const s = view.scene;
  const root = useRef();
  const canvas = useRef();
  const [ice, setIce] = useState(false);
  const { points, place, setScores, setPoints } = useScore(view);
  const seconds = useSeconds(s.phase === 'roundend' ? null : s.endsAt);
  steady(root);
  useEffect(() => {
    live.tick = (tick) => setScores(tick.p);
    live.tell = (msg) => setPoints(msg.points);
    return () => { live.tick = live.tell = () => {}; };
  }, []);
  useEffect(() => {
    if (s.phase !== 'play') return;
    const el = root.current;
    const world = { items: s.items, cut: new Set(s.cut), time: () => serverNow() - s.startAt };
    const show = flyPresents(canvas.current, world);
    const run = newRun();
    const blades = new Map();
    let strokes = Math.floor(performance.now()); // still climbing after a reload
    let iceUntil = 0;
    let thaw;
    const down = (e) => { e.preventDefault(); if (performance.now() < iceUntil) return; blades.set(e.pointerId, { x: e.clientX, y: e.clientY, at: e.timeStamp, stroke: ++strokes }); show.trail(e.pointerId, e.clientX, e.clientY); };
    const move = (e) => {
      if (performance.now() < iceUntil) return;
      const from = blades.get(e.pointerId);
      if (!from) { if (e.buttons) down(e); return; } // still on the glass after the ice melted
      const to = { x: e.clientX, y: e.clientY, at: e.timeStamp, stroke: from.stroke };
      blades.set(e.pointerId, to);
      show.trail(e.pointerId, to.x, to.y);
      if (Math.hypot(to.x - from.x, to.y - from.y) / Math.max(1, to.at - from.at) < SWIPE) return;
      const t = world.time();
      for (let i = 0; i < s.items.length; i++) {
        const item = s.items[i];
        if (world.cut.has(i) || t < item[0] || t > item[0] + item[1] || distance(show.spot(i, t), from, to) > show.reach) continue;
        world.cut.add(i);
        const { gain, chain } = addCut(run, item[5], to.stroke, t);
        send({ t: 'cut', i, s: to.stroke, at: Math.round(t) });
        const coal = item[5] === 'coal';
        show.burst(i, Math.atan2(to.y - from.y, to.x - from.x), coal ? '-5' : chain >= 3 ? `${chain} in a row` : `+${gain}`, coal ? '#D8263C' : chain >= 3 ? '#1E4B3B' : '#8E1F2F');
        buzz(coal ? [90, 40, 90] : 14);
        if (!coal) continue;
        iceUntil = performance.now() + ICE_MS;
        for (const id of blades.keys()) show.lift(id);
        blades.clear();
        setIce(true);
        clearTimeout(thaw);
        thaw = setTimeout(() => setIce(false), ICE_MS);
        return;
      }
    };
    const up = (e) => { blades.delete(e.pointerId); show.lift(e.pointerId); };
    const on = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up]];
    for (const [kind, fn] of on) el.addEventListener(kind, fn);
    return () => { for (const [kind, fn] of on) el.removeEventListener(kind, fn); clearTimeout(thaw); setIce(false); show.stop(); };
  }, [s.phase, s.round]);
  return html`<main ref=${root} class=${`slicepad ${ice ? 'ice' : ''}`}>${s.phase === 'play' && html`<canvas ref=${canvas} key=${s.round}></canvas>`}
    ${s.phase === 'countdown' ? html`<div class="swipe-note"><p class="kicker">Round ${s.round} of ${s.rounds}</p><h1>${s.round === 1 ? 'Slice the presents' : 'Faster this time'}</h1>
        <ul class="worth"><li><img src=${knit('gift', '#C0392B')} alt="" />+1</li><li><img src=${knit('star', '#E8B23A')} alt="" />+3</li><li><img src=${knit('coal')} alt="" />-5</li></ul><p class="swipe-count">${seconds ? Math.min(3, seconds) : 'Go'}</p></div>`
      : s.phase === 'roundend' ? html`<div class="swipe-note"><p class="kicker">Round ${s.round} of ${s.rounds}</p><h1>${points ? `${ordinal(place)} place` : 'Nothing yet'}</h1><p>${points} ${points === 1 ? 'point' : 'points'} so far.</p></div>`
        : html`<${Standing} points=${points} place=${place} right=${seconds} />${ice && html`<div class="thaw"><h1>Coal</h1><p>Your blade is frozen</p></div>`}`}</main>`;
}

export function SliceResults({ view }) {
  const mine = view.scene.ranking.find((r) => r.id === view.me.id);
  return html`<main class="screen centre"><${Knit} name="sliced" color=${mine?.place === 1 ? '#E8B23A' : '#F7ECD6'} cls="hero" /><h1>${!mine ? 'Present Slice is over' : mine.score && mine.place === 1 ? 'Sharpest blade here' : `${ordinal(mine.place)} place`}</h1>
    ${mine && html`<p>${mine.cuts} ${mine.cuts === 1 ? 'present' : 'presents'} sliced${mine.best >= 3 ? `, ${mine.best} in one swipe` : ''}${mine.coal ? `, ${mine.coal} ${mine.coal === 1 ? 'lump' : 'lumps'} of coal` : ''}.</p><${Gain} points=${mine.points} />`}</main>`;
}

// ---- Snowball Flick ----

const RELOAD_MS = 350;
const WINDOW_MS = 80; // the speed of a flick is the speed of its last moments
const NAMES = { snowman: 'Snowman', gingerbread: 'Gingerbread', bell: 'Bell', runner: 'Golden reindeer' };
const MARKS = [['snowman', '#2C6E8F', 0], ['gingerbread', '#9C5A2B', 1], ['bell', '#D8263C', 2]];

/** How fast the finger was going when it left the glass, or null if it had stopped. up is positive. */
export function flickSpeed(points, liftedAt) {
  const last = points.at(-1);
  if (!last || liftedAt - last.at > WINDOW_MS) return null;
  const first = points.find((p) => last.at - p.at <= WINDOW_MS);
  if (first === last) return null;
  const seconds = Math.max(8, last.at - first.at) / 1000;
  return { across: (last.x - first.x) / seconds, up: (first.y - last.y) / seconds };
}

export function Flick({ view, send }) {
  const s = view.scene;
  const root = useRef();
  const ball = useRef();
  const { points, place, setScores } = useScore(view);
  const [word, setWord] = useState(null);
  const [mark, setMark] = useState(null);
  const seconds = useSeconds(s.phase === 'countdown' ? s.endsAt : s.phase === 'play' ? s.stopAt : null);
  steady(root);
  useEffect(() => {
    live.tell = (msg) => {
      setScores(msg.scores);
      setWord(msg.kind === 'santa' ? { text: 'That was Santa', sub: '-3', cls: 'bad' }
        : msg.kind ? { text: NAMES[msg.kind], sub: `+${msg.gain}`, cls: 'good' }
          : { text: msg.power >= 0.93 ? 'Over the hills' : msg.power <= 0.1 ? 'Flick harder' : 'Missed', sub: '', cls: '' });
      buzz(msg.kind === 'santa' ? [90, 40, 90] : msg.kind ? 25 : 0);
    };
    return () => { live.tell = () => {}; };
  }, []);
  useEffect(() => {
    setWord(null);
    if (s.phase !== 'play') return;
    const el = root.current;
    let finger = null;
    let readyAt = 0;
    let saved = null; // a flick made during the reload goes as soon as the next ball is up
    let reload;
    const put = (x, y, how = 'none') => { ball.current.style.transition = how; ball.current.style.transform = `translate(${x}px, ${y}px)`; };
    const go = (speed, x = 0, y = 0) => {
      readyAt = performance.now() + RELOAD_MS;
      send({ t: 'flick', x: Math.round(speed.across), y: Math.round(speed.up) });
      setMark(power(Math.hypot(speed.across, speed.up)));
      buzz(12);
      // It leaves the finger at the finger's speed and keeps going off the top.
      const gone = Math.min(0.3, innerHeight / speed.up);
      put(x + speed.across * gone, y - speed.up * gone, `transform ${gone}s linear`);
      clearTimeout(reload);
      reload = setTimeout(() => {
        put(0, 0);
        ball.current.animate?.([{ scale: 0.3, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 140, easing: 'ease-out' });
        if (saved) { const next = saved; saved = null; go(next); }
      }, RELOAD_MS);
    };
    const down = (e) => { e.preventDefault(); if (finger) return; finger = { id: e.pointerId, x: e.clientX, y: e.clientY, points: [{ x: e.clientX, y: e.clientY, at: e.timeStamp }] }; };
    const move = (e) => {
      if (finger?.id !== e.pointerId) return;
      finger.points.push({ x: e.clientX, y: e.clientY, at: e.timeStamp });
      if (finger.points.length > 40) finger.points.shift();
      if (performance.now() >= readyAt) put(e.clientX - finger.x, e.clientY - finger.y);
    };
    const up = (e) => {
      if (finger?.id !== e.pointerId) return;
      const { x, y, points: path } = finger;
      finger = null;
      const speed = flickSpeed(path, e.timeStamp);
      const ready = performance.now() >= readyAt;
      if (!speed || speed.up < 200 || speed.up < Math.abs(speed.across) * 0.35) {
        if (ready) put(0, 0, 'transform .3s cubic-bezier(.2, 1.3, .4, 1)');
        if (path.length > 2) setWord({ text: speed && speed.up < 0 ? 'Flick up' : 'Flick it, then let go', sub: '', cls: '' });
        return;
      }
      if (ready) go(speed, path.at(-1).x - x, path.at(-1).y - y); else saved = speed;
    };
    const cancel = (e) => { if (finger?.id === e.pointerId) { finger = null; if (performance.now() >= readyAt) put(0, 0, 'transform .3s ease-out'); } };
    const on = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel]];
    for (const [kind, fn] of on) el.addEventListener(kind, fn);
    return () => { for (const [kind, fn] of on) el.removeEventListener(kind, fn); clearTimeout(reload); };
  }, [s.phase, s.round]);
  if (s.phase === 'countdown') return html`<main ref=${root} class="flickpad"><div class="swipe-note"><p class="kicker">Round ${s.round} of ${s.rounds}</p><${Knit} name=${view.me.motif} color="#F7ECD6" cls="hero" /><h1>${s.round === 1 ? 'Find this on the TV' : 'You moved. Find yourself'}</h1><p>Flick toward a target. Harder goes farther.</p><p class="swipe-count">${seconds ? Math.min(3, seconds) : 'Go'}</p></div></main>`;
  if (s.phase === 'roundend') return html`<main ref=${root} class="flickpad"><div class="swipe-note"><p class="kicker">Round ${s.round} of ${s.rounds}</p><h1>${points ? `${ordinal(place)} place` : 'Nothing yet'}</h1><p>${points} ${points === 1 ? 'point' : 'points'} so far.</p></div></main>`;
  return html`<main ref=${root} class="flickpad"><${Standing} points=${points} place=${place} right=${seconds} />
    <div class=${`landed ${word?.cls ?? ''}`}><h1>${word?.text ?? 'Flick up'}</h1><p>${word?.sub ?? ''}</p></div>
    <div class="gauge" aria-hidden="true">${MARKS.map(([kind, color, row]) => html`<img src=${knit(kind, color)} alt="" style=${`bottom:${powerFor(middleOf(row)) * 100}%`} />`)}${mark !== null && html`<i style=${`bottom:${mark * 100}%`}></i>`}</div>
    <div class="snowball" ref=${ball}></div><p class="tip">${mark === null ? 'Harder goes farther' : 'The arrow shows your last flick'}</p></main>`;
}

export function FlickResults({ view }) {
  const mine = view.scene.ranking.find((r) => r.id === view.me.id);
  return html`<main class="screen centre"><${Knit} name="flicked" color=${mine?.place === 1 ? '#E8B23A' : '#F7ECD6'} cls="hero" /><h1>${!mine ? 'Snowball Flick is over' : mine.score && mine.place === 1 ? 'Best arm in the room' : `${ordinal(mine.place)} place`}</h1>
    ${mine && html`<p>${mine.hits} ${mine.hits === 1 ? 'hit' : 'hits'} from ${mine.throws} ${mine.throws === 1 ? 'throw' : 'throws'}${mine.santa ? `, and you hit Santa ${mine.santa === 1 ? 'once' : `${mine.santa} times`}` : ''}.</p><${Gain} points=${mine.points} />`}</main>`;
}
