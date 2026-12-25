import { html, render, useState, useEffect, useRef } from '/vendor/preact.js';
import { dressPage, knit, knitCanvas } from '/knit.js';
import { connect, syncClock, useSeconds, Timer, Knit, Person, Steps, RULES, byId, list, resultLines, Tiles, clock, ordinal, Art, keepFresh } from '/shared.js';
import { live, Snow, SnowResults, Duel, DuelResults, Tug, TugResults } from '/arena-tv.js';
import { Slice, SliceResults, Flick, FlickResults } from '/swipe-tv.js';
import { unlockSound, soundOn, startSong, stopSong, sfx, speak, hush } from '/sound.js';

dressPage();
let paintRace = () => {};
let net;

function Controls({ view }) {
  if (!view.controls.length) return null;
  return html`<footer class="controls">
    ${view.controls.map((c, i) => html`<button class=${c.quiet ? 'quiet' : 'primary'} onClick=${() => net.send({ t: 'control', do: c.do, sceneId: view.sceneId })}>${c.label}${i === 0 && !c.quiet ? html`<kbd>space</kbd>` : ''}</button>`)}
  </footer>`;
}

function JoinCode({ links, room }) {
  const [wantWifi, setWifi] = useState(false);
  const code = wantWifi || links.tunnel === 'off' || links.tunnel === 'failed' ? links.wifi : links.online;
  return html`<section class="patch join">
    ${code
      ? html`<svg viewBox=${`-2 -2 ${code.size + 4} ${code.size + 4}`} shape-rendering="crispEdges" role="img" aria-label="QR code to join"><path d=${code.path} /></svg>
        <h2>Scan to play</h2>
        ${room?.code && html`<p class="room-tag">Room <b>${room.code}</b></p>`}
        <p class="url">${code.url.replace(/^https?:\/\//, '')}</p>`
      : html`<div class="qr-wait"><${Knit} name="snowflake" color="#8E1F2F" cls="spin" /></div><h2>Making your link</h2>${room?.code && html`<p class="room-tag">Room <b>${room.code}</b></p>`}<p class="url">This takes about 15 seconds</p>`}
    ${links.wifi && links.tunnel !== 'off' && links.tunnel !== 'failed' && html`<button class="link" onClick=${() => setWifi(!wantWifi)}>${wantWifi ? 'Use the online code' : 'Not loading? Use the Wi-Fi code'}</button>`}
    ${links.tunnel === 'failed' && html`<p class="url">Phones must be on this Wi-Fi network</p>`}
  </section>`;
}

const roomMatch = location.pathname.match(/^\/host\/([A-Za-z0-9]{2,12})$/);
const urlRoom = roomMatch ? roomMatch[1].toUpperCase() : null;
const savedHostKey = (() => { try { return localStorage.getItem('sweater-host-key') ?? ''; } catch { return ''; } })();
const urlHostKey = new URLSearchParams(location.search).get('key') ?? '';
const hostKey = urlHostKey || savedHostKey;
const adminHref = `/admin${hostKey ? `?key=${encodeURIComponent(hostKey)}` : ''}`;

const remembered = {
  key(code) { return code ? `sweater-admin:${code}` : 'sweater-admin'; },
  get(code) { try { return JSON.parse(localStorage.getItem(this.key(code))) ?? undefined; } catch { return undefined; } },
  set(code, v) { try { typeof v === 'string' ? localStorage.setItem(this.key(code), JSON.stringify(v)) : localStorage.removeItem(this.key(code)); } catch { /* private window */ } },
};
const setAdmin = (code, name) => { remembered.set(code, name); net.send({ t: 'admin', name }); };

/** Only the big screen can change this, and it stays put until the big screen changes it again. */
function AdminMenu({ view }) {
  const captain = view.players.find((p) => p.id === view.captainId);
  const away = typeof view.admin === 'string' && !view.players.some((p) => p.name.toLowerCase() === view.admin.toLowerCase());
  const value = view.admin === undefined ? 'auto' : view.admin === null ? 'none' : `=${captain?.name ?? view.admin}`;
  const change = (e) => { const v = e.target.value; setAdmin(view.room?.code, v === 'auto' ? undefined : v === 'none' ? null : v.slice(1)); e.target.blur(); };
  return html`<div class="hint admin"><label for="admin">Admin</label>
    <select id="admin" value=${value} onChange=${change}>
      <option value="auto" selected=${value === 'auto'}>First to join${view.admin === undefined && captain ? ` (${captain.name})` : ''}</option>
      ${view.players.map((p) => html`<option key=${p.id} value=${`=${p.name}`} selected=${value === `=${p.name}`}>${p.name}</option>`)}
      ${away && html`<option value=${`=${view.admin}`} selected>${view.admin} (not here yet)</option>`}
      <option value="none" selected=${value === 'none'}>Big screen only</option>
    </select><span>${view.admin === null ? 'Games start from here only.' : 'Can start games from their phone.'}</span></div>`;
}

function Lobby({ view }) {
  const players = [...view.players].sort((a, b) => b.score - a.score);
  const scored = players.some((p) => p.score > 0);
  const room = view.room;
  return html`<main class="lobby">
    <header>
      <h1>Ugly Sweater Party</h1>
      <div class="room-bar">
        ${room?.code && html`<span class="room-badge">${room.name ? `${room.name} · ` : ''}Room <b>${room.code}</b></span>`}
        <a class="quiet rooms-link" href=${adminHref}>Host Admin${view.roomCount > 1 ? ` (${view.roomCount})` : ''}</a>
      </div>
    </header>
    <${JoinCode} links=${view.links} room=${room} />
    <section class="patch guests">
      <div class="guests-top"><h2>${players.length ? (scored ? 'Scores' : `${players.length} at the party`) : 'Waiting for the first guest'}</h2>
        ${scored && html`<button class="primary crown" onClick=${() => net.send({ t: 'control', do: 'finale', sceneId: view.sceneId })}>Crown the winner</button>`}</div>
      ${players.length > 0 && html`<ul class=${players.length > 12 ? 'many' : ''}>${players.map((p) => html`<li key=${p.id} class=${p.connected ? '' : 'away'}>
        <${Person} p=${p} />
        ${scored && html`<b>${p.score}</b>`}
        <button class="kick" title=${`Remove ${p.name}`} aria-label=${`Remove ${p.name}`} onClick=${() => confirm(`Remove ${p.name}?`) && net.send({ t: 'kick', id: p.id })}>×</button>
      </li>`)}</ul>`}
      <${AdminMenu} view=${view} />
    </section>
    <nav class="games">
      ${view.games.map((g) => html`<button class="game" disabled=${!g.ready} onClick=${() => net.send({ t: 'control', do: 'start', game: g.id, sceneId: view.sceneId })}>
        <${Knit} name=${RULES[g.id].icon} color="#8E1F2F" /><span><strong>${g.title}</strong>${!g.ready && html`<small>Needs ${g.min} players</small>`}</span>
      </button>`)}
    </nav>
  </main>`;
}

const Intro = ({ view }) => html`<main class="intro">
  <${Knit} name=${RULES[view.scene.game].icon} color="#F7ECD6" cls="hero" />
  <div><h1>${RULES[view.scene.game].title}</h1><section class="patch"><${Steps} game=${view.scene.game} /></section></div>
</main>`;

function Countdown({ endsAt }) {
  const left = Math.min(3, useSeconds(endsAt));
  useEffect(() => { sfx.tick(); }, [left]);
  return html`<div class="big-count" key=${left}>${left || 'Go'}</div>`;
}

// One canvas for every reindeer, so 24 runners cost about the same as two.
function drawRace(track, runners, live) {
  const canvas = track.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const scale = Math.min(2, devicePixelRatio || 1);
  const at = new Map();
  let lanes = [];
  const measure = () => {
    canvas.width = track.clientWidth * scale;
    canvas.height = track.clientHeight * scale;
    const finish = track.querySelector('.finish').offsetLeft;
    lanes = [...track.querySelectorAll('.lane')].map((el, i) => {
      const stitchSize = (el.offsetHeight * 0.94 * scale) / 12.3;
      const [run, stride, caught] = [['runA', runners[i].color], ['runB', runners[i].color], ['runA', '#5b5353']].map(([name, color]) => knitCanvas(name, color, stitchSize));
      return { id: runners[i].id, left: el.offsetLeft * scale, top: (el.offsetTop + el.offsetHeight * 0.03) * scale, run, stride, caught, length: (finish - el.offsetLeft) * scale - run.width };
    });
  };
  const watcher = new ResizeObserver(measure);
  watcher.observe(track);
  measure();
  let frame;
  let last = performance.now();
  const draw = (now) => {
    const ease = 1 - Math.exp(-(now - last) / 80);
    last = now;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    lanes.forEach((lane, i) => {
      const [target, flinched] = live.progress[lane.id] ?? [0, 0];
      const from = at.get(lane.id) ?? 0;
      const to = from + (target - from) * ease;
      at.set(lane.id, to);
      const moving = Math.abs(target - from) > 0.15;
      const sprite = flinched ? lane.caught : moving && Math.floor(now / 130 + i * 0.5) % 2 ? lane.stride : lane.run;
      ctx.drawImage(sprite, Math.round(lane.left + Math.min(1, to / live.goal) * lane.length), Math.round(lane.top));
    });
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  return () => { cancelAnimationFrame(frame); watcher.disconnect(); };
}

function Race({ view }) {
  const s = view.scene;
  const who = byId(view);
  const track = useRef();
  const live = useRef({ progress: s.progress, goal: s.goal });
  useEffect(() => {
    paintRace = (progress) => {
      live.current.progress = progress;
      for (const el of track.current.querySelectorAll('.lane')) el.classList.toggle('flinched', !!progress[el.dataset.id]?.[1]);
    };
    const stop = drawRace(track.current, s.runners.map(who), live.current);
    return () => { paintRace = () => {}; stop(); };
  }, [s.runners.length]);
  useEffect(() => {
    if (s.phase !== 'run') return;
    if (s.frozen) { stopSong(); sfx.freeze(); } else startSong();
  }, [s.phase, s.frozen]);
  useEffect(() => () => stopSong({ rewind: true }), []);
  return html`<main class=${`race ${s.frozen ? 'frozen' : ''} ${s.phase}`}>
    <header><h1>${s.phase === 'countdown' ? 'Thumbs ready' : s.frozen ? 'Freeze!' : 'Run!'}</h1></header>
    <div class="track" ref=${track} style=${`--lanes:${s.runners.length}`}>
      ${s.runners.map((id) => html`<div class="lane" key=${id} data-id=${id}><span class="lane-name">${who(id).name}</span></div>`)}
      <div class="finish"></div>
      <canvas></canvas>
    </div>
    <img class="santa" src=${knit('santa', '#D8263C', 20)} alt="" />
    ${s.phase === 'countdown' && html`<${Countdown} endsAt=${s.endsAt} />`}
  </main>`;
}

function RaceResults({ view }) {
  const who = byId(view);
  useEffect(() => sfx.reveal(), []);
  const [first] = view.scene.ranking;
  return html`<main class="split">
    <div class="shout"><${Knit} name="runA" color=${who(first.id).color} cls="hero" /><h1>${who(first.id).name} wins</h1></div>
    <section class="patch"><ol class=${`ranking ${view.players.length > 12 ? 'many' : ''}`}>${view.scene.ranking.map((r) => html`<li key=${r.id}><${Person} p=${who(r.id)} />
      <small>${r.seconds ? `${r.seconds.toFixed(1)}s` : 'Still running'}${r.flinches ? `, caught ${r.flinches}×` : ''}</small><b>+${r.points}</b></li>`)}</ol></section>
  </main>`;
}

function Impostor({ view }) {
  const s = view.scene;
  const who = byId(view);
  useEffect(() => { if (s.phase === 'guess') sfx.sting(); if (s.phase === 'result') sfx.reveal(); if (s.phase === 'clues') sfx.join(); }, [s.phase, s.turn]);
  const here = s.order.filter((id) => who(id).connected);
  const kicker = html`<p class="kicker">Round ${s.round} of ${s.rounds}. ${s.category}</p>`;
  if (s.phase === 'deal') return html`<main class="middle">${kicker}<h1>Check your phone. Hide your screen.</h1>
    <div class="waiting"><p>${s.ready.length} of ${here.length} ready</p></div></main>`;
  if (s.phase === 'clues') {
    const lap = Math.floor(s.turn / s.order.length);
    return html`<main class="split">
      <div class="shout">${kicker}<${Knit} name=${who(s.turns[s.turn]).motif} color="#F7ECD6" cls="hero" /><h1>${who(s.turns[s.turn]).name}, say your clue</h1></div>
      <section class="patch"><h2>${s.turns.length > s.order.length ? `Lap ${lap + 1} of 2` : 'Clue order'}</h2><ol class=${`order ${s.order.length > 12 ? 'many' : ''}`}>${s.order.map((id, i) => {
        const at = s.turn % s.order.length;
        return html`<li key=${id} class=${i === at ? 'now' : i < at ? 'done' : ''}><${Person} p=${who(id)} /></li>`;
      })}</ol></section></main>`;
  }
  if (s.phase === 'discuss' || s.phase === 'vote') return html`<main class="middle">${kicker}
    <h1>${s.phase === 'discuss' ? 'Argue. Who is faking it?' : 'Vote for the impostor'}</h1>
    <div class="waiting"><${Timer} endsAt=${s.endsAt} />${s.phase === 'vote' && html`<p>${s.voted.length} of ${here.length} votes in</p>`}</div></main>`;
  const votes = html`<ul class="accuse">${s.accusations.slice(0, 4).map((a) => html`<li key=${a.id}><${Person} p=${who(a.id)} /><small>blamed by ${a.voters.length > 3 ? `${a.voters.length} people` : list(a.voters.map((v) => who(v).name))}</small></li>`)}</ul>`;
  if (s.phase === 'guess') return html`<main class="split">
    <div class="shout">${kicker}<h1>${who(s.impostorId).name} is the impostor</h1><div class="waiting"><${Timer} endsAt=${s.endsAt} /><p>One guess at the word</p></div></div>
    <section class="patch"><ul class="words">${s.words.map((w) => html`<li>${w}</li>`)}</ul></section></main>`;
  const [title, line] = resultLines(s, who);
  return html`<main class="split">
    <div class="shout">${kicker}<${Knit} name=${who(s.impostorId).motif} color="#F7ECD6" cls="hero" /><h1>${title}</h1><p>${line}</p></div>
    <section class="patch"><h2>The word was ${s.word}</h2>${votes}</section></main>`;
}

function WordleRace({ view }) {
  const s = view.scene;
  const who = byId(view);
  const over = s.phase === 'result';
  useEffect(() => { if (s.solved && !over) sfx.join(); }, [s.solved]);
  useEffect(() => { if (over) sfx.reveal(); }, [over]);
  const n = s.boards.length;
  const cols = n <= 6 ? n : n <= 12 ? 6 : 8;
  const first = over && s.ranking[0]?.place ? s.ranking[0] : null;
  const boards = over ? s.ranking.map((r) => s.boards.find((b) => b.id === r.id)).filter(Boolean) : s.boards;
  return html`<main class="wordle-tv">
    <header><div><p class="kicker">Word ${s.round} of ${s.rounds}</p>
      <h1>${over ? (first ? `${who(first.id).name} got it first in ${clock(first.seconds)}` : 'Nobody got it') : s.solved ? `${s.solved} solved it so far` : 'First to solve it wins'}</h1></div>
      ${over ? html`<${Tiles} word=${s.answer} marks="ggggg" cls="answer" />` : html`<p class="count">${s.finished} of ${s.racing} finished</p>`}</header>
    <div class="boards" style=${`--cols:${cols};--rows:${Math.ceil(n / cols)}`}>
      ${boards.map((b) => html`<figure class=${`mini ${b.place === 1 ? 'first' : b.done && !b.place ? 'out' : ''}`} key=${b.id}>
        <div>${[0, 1, 2, 3, 4, 5].map((i) => html`<${Tiles} key=${i} marks=${b.rows[i]?.marks} word=${b.rows[i]?.word} />`)}</div>
        <figcaption>${who(b.id).name}${b.place ? html` <b>${ordinal(b.place)}</b>` : b.done ? html` <b>out</b>` : ''}</figcaption></figure>`)}
    </div>
  </main>`;
}

function Trivia({ view }) {
  const s = view.scene;
  const who = byId(view);
  const over = s.phase === 'results';
  useEffect(() => { if (!over && s.finished) sfx.join(); }, [s.finished]);
  useEffect(() => { if (over) { sfx.reveal(); if (s.toughest) speak(`The toughest question was: ${s.toughest.q} The answer: ${s.toughest.answer}.`); } }, [over]);
  useEffect(() => hush, []);
  if (!over) return html`<main class="wordle-tv pace"><header><div><p class="kicker">Christmas Bible Trivia</p><h1>Go at your own pace</h1></div><p class="count">${s.finished} of ${s.racing} finished</p></header>
    <ul class=${`tracks ${s.board.length > 8 ? 'two' : ''}`} style=${`--rows:${Math.ceil(s.board.length / (s.board.length > 8 ? 2 : 1))}`}>${s.board.map((b) => html`<li key=${b.id} class=${b.at >= s.total ? 'home' : ''}>
      <${Person} p=${who(b.id)} /><span class="pips">${Array.from({ length: s.total }, (_, i) => html`<i key=${i} class=${b.marks[i] === undefined ? '' : b.marks[i] ? 'yes' : 'no'}></i>`)}</span><b>${b.marks.filter(Boolean).length}</b></li>`)}</ul></main>`;
  const best = s.ranking[0]?.right ?? 0;
  const top = s.ranking.filter((r) => r.right === best);
  return html`<main class="split"><div class="shout"><p class="kicker">Christmas Bible Trivia</p>
      <h1>${!best ? 'Time to read Luke 2' : top.length > 2 ? `${top.length}-way tie on ${best}` : top.length > 1 ? `${list(top.map((r) => who(r.id).name))} tie` : `${who(top[0].id).name} wins`}</h1>
      ${s.toughest ? html`<section class="patch tough"><h2>Toughest question</h2><p>${s.toughest.q}</p><p><b>${s.toughest.answer}</b></p><small>${s.toughest.ref}. ${s.toughest.right ? `${s.toughest.right} of ${s.toughest.asked} got it.` : 'Nobody got it.'}${s.toughest.note ? ` ${s.toughest.note}` : ''}</small></section>` : html`<p>Not one wrong answer in the room.</p>`}</div>
    <section class="patch"><ol class=${`ranking ${s.ranking.length > 12 ? 'many' : ''}`}>${s.ranking.map((r) => html`<li key=${r.id}><${Person} p=${who(r.id)} /><small>+${r.points}</small><b>${r.right} of ${s.total}</b></li>`)}</ol></section></main>`;
}

function Sketch({ view }) {
  const s = view.scene;
  const who = byId(view);
  useEffect(() => { if (s.phase !== 'draw') sfx.reveal(); }, [s.phase]);
  const kicker = html`<p class="kicker">Drawing ${s.round} of ${s.rounds}</p>`;
  if (s.phase === 'draw') return html`<main class="middle sketching">${kicker}<h1 class=${s.prompt.length > 34 ? 'long' : ''}><small>Everybody draw</small> ${s.prompt}</h1>
    <div class="waiting"><${Timer} endsAt=${s.endsAt} /><p>${s.finished.length} of ${s.artists.filter((id) => who(id).connected).length} finished</p></div>
    <ul class="artists">${s.artists.map((id) => html`<li key=${id} class=${s.finished.includes(id) ? 'done' : ''}><${Knit} name=${who(id).motif} color="#F7ECD6" /></li>`)}</ul></main>`;
  const grid = (n, wide) => { const cols = wide ? (n <= 4 ? n : n <= 6 ? 3 : n <= 8 ? 4 : n <= 10 ? 5 : n <= 18 ? 6 : n <= 21 ? 7 : 8) : Math.max(2, Math.ceil(Math.sqrt(n))); return `--cols:${cols};--rows:${Math.ceil(n / cols)}`; };
  if (s.phase === 'vote') return html`<main class="wordle-tv hang"><header><div>${kicker}<h1>${s.prompt}</h1></div><div class="waiting"><p>${s.voted} of ${s.voters} voted</p><${Timer} endsAt=${s.endsAt} /></div></header>
    <div class="gallery" style=${grid(s.show.length, true)}>${s.show.map((art, i) => html`<figure key=${art}><div class="frame"><${Art} art=${art} /><b>${i + 1}</b></div></figure>`)}</div></main>`;
  const top = s.ranking.filter((r) => s.winners.includes(r.art));
  const rest = s.ranking.filter((r) => !s.winners.includes(r.art));
  const names = list(top.map((r) => who(r.artist).name));
  return html`<main class=${`split podium ${rest.length ? '' : 'solo'}`}><div class="shout">${kicker}
      <h1>${!s.ranking.length ? 'Nobody drew a thing' : !top.length ? 'Nobody voted' : top.length > 2 ? `${top.length}-way tie` : top.length > 1 ? `${names} tie` : `${names} wins`}</h1>
      ${top.length > 0 && html`<div class=${`gallery ${top.length > 1 ? 'named' : ''}`} style=${top.length < 3 ? `--cols:${top.length};--rows:1` : grid(top.length, false)}>${top.map((r) => html`<figure key=${r.art}><div class="frame gold"><${Art} art=${r.art} />${r.votes > 0 && html`<b>${r.votes}${top.length > 2 ? '' : r.votes === 1 ? ' vote' : ' votes'}</b>`}</div>${top.length > 1 && html`<figcaption>${who(r.artist).name}</figcaption>`}</figure>`)}</div>`}</div>
    ${rest.length > 0 && html`<div class="gallery named" style=${grid(rest.length, false)}>${rest.map((r) => html`<figure key=${r.art}><div class="frame"><${Art} art=${r.art} />${r.votes > 0 && html`<b>${r.votes}</b>`}</div><figcaption>${who(r.artist).name}</figcaption></figure>`)}</div>`}
  </main>`;
}

const TeamLists = ({ s, who }) => html`<div class=${`teams ${s.teams.length > 1 ? 'two' : ''}`}>${s.teams.map((t, i) => html`<div class=${s.team === i ? 'up' : ''}>
  ${t.name && html`<h2>${t.name} <b>${t.total}</b></h2>`}<ul class=${`order ${t.ids.length > 8 ? 'tight' : ''}`}>${t.ids.map((id) => html`<li key=${id} class=${id === s.guesserId ? 'now' : ''}><${Person} p=${who(id)} /></li>`)}</ul></div>`)}</div>`;

function Charades({ view }) {
  const s = view.scene;
  const who = byId(view);
  const guesser = who(s.guesserId).name;
  const left = useSeconds(s.phase === 'act' ? s.endsAt : null);
  useEffect(() => { if (s.phase === 'act' && s.right) sfx.join(); }, [s.right]);
  useEffect(() => { if (left !== null && left <= 5) sfx.tick(); }, [left]);
  useEffect(() => { if (s.phase === 'act') sfx.go(); if (s.phase === 'tally') sfx.reveal(); }, [s.phase]);
  const team = s.teams[s.team].name;
  const kicker = html`<p class="kicker">Turn ${s.round} of ${s.rounds}${team ? `. ${team}` : ''}</p>`;
  if (s.phase === 'act') return html`<main class="middle acting">${kicker}<h1>${guesser} is guessing</h1>
    <div class="waiting"><${Timer} endsAt=${s.endsAt} /><p><strong>${s.right}</strong> right</p></div>
    <p class="note">Actors, the word is on your phones. No talking.</p></main>`;
  if (s.phase === 'ready') return html`<main class="split"><div class="shout">${kicker}<${Knit} name=${who(s.guesserId).motif} color="#F7ECD6" cls="hero" />
      <h1>${guesser} guesses</h1><p>${team ? `The rest of ${team}` : 'Everyone else'}, stand up where ${guesser} can see you.</p></div>
    <section class="patch"><${TeamLists} s=${s} who=${who} /></section></main>`;
  const calls = s.calls.slice(0, 16);
  return html`<main class="split"><div class="shout">${kicker}
      <h1>${s.winner !== null ? `${s.teams[s.winner].name} wins ${Math.max(...s.teams.map((t) => t.total))} to ${Math.min(...s.teams.map((t) => t.total))}` : `${guesser} got ${s.right}`}</h1>
      <p>${s.winner !== null ? 'Everyone on the team takes a 200 point bonus.' : s.teams.length > 1 ? s.teams.map((t) => `${t.name} ${t.total}`).join(', ') : s.right ? 'Nice acting.' : 'Rough crowd.'}</p></div>
    <section class="patch"><h2>${calls.length ? 'The words' : 'No words called'}</h2><ul class=${`called ${calls.length > 8 ? 'two' : ''}`}>${calls.map((c) => html`<li class=${c.got ? '' : 'skipped'}><span>${c.word}</span><small>${c.got ? 'Got it' : 'Skipped'}</small></li>`)}</ul></section></main>`;
}

function Finale({ view }) {
  const who = byId(view);
  useEffect(() => { sfx.reveal(); startSong(); return () => stopSong({ rewind: true }); }, []);
  const ranked = [...view.players].sort((a, b) => b.score - a.score);
  return html`<main class="split finale">
    <div class="shout"><${Knit} name=${ranked[0]?.motif} color="#E8B23A" cls="hero" /><h1>${ranked[0]?.name} wins Christmas</h1>
    </div>
    <section class="patch"><ol class=${`ranking ${view.players.length > 12 ? 'many' : ''}`}>${ranked.map((p) => html`<li key=${p.id}><${Person} p=${p} /><b>${p.score}</b></li>`)}</ol></section>
    <ul class="awards">${view.scene.awards.map((a) => html`<li><b>${a.title}</b><strong>${who(a.id).name}</strong><small>${a.line}</small></li>`)}</ul>
  </main>`;
}

function Screen({ view }) {
  const { type, phase } = view.scene;
  if (type === 'intro') return html`<${Intro} view=${view} />`;
  if (type === 'race') return phase === 'results' ? html`<${RaceResults} view=${view} />` : html`<${Race} view=${view} />`;
  if (type === 'impostor') return html`<${Impostor} view=${view} />`;
  const done = phase === 'results';
  if (type === 'snow') return done ? html`<${SnowResults} view=${view} />` : html`<${Snow} view=${view} />`;
  if (type === 'slice') return done ? html`<${SliceResults} view=${view} />` : html`<${Slice} view=${view} />`;
  if (type === 'flick') return done ? html`<${FlickResults} view=${view} />` : html`<${Flick} view=${view} />`;
  if (type === 'duel') return done ? html`<${DuelResults} view=${view} />` : html`<${Duel} view=${view} />`;
  if (type === 'tug') return done ? html`<${TugResults} view=${view} />` : html`<${Tug} view=${view} />`;
  if (type === 'wordle') return html`<${WordleRace} view=${view} />`;
  if (type === 'trivia') return html`<${Trivia} view=${view} />`;
  if (type === 'sketch') return html`<${Sketch} view=${view} />`;
  if (type === 'charades') return html`<${Charades} view=${view} />`;
  if (type === 'finale') return html`<${Finale} view=${view} />`;
  return html`<${Lobby} view=${view} />`;
}

function App() {
  const [view, setView] = useState(null);
  const [online, setOnline] = useState(true);
  const [denied, setDenied] = useState(false);
  const [missing, setMissing] = useState(false);
  const [closed, setClosed] = useState(false);
  const [sound, setSound] = useState(false);
  const latest = useRef();
  latest.current = view;
  useEffect(() => {
    let count = 0;
    const roomQuery = urlRoom ? `&room=${encodeURIComponent(urlRoom)}` : '';
    net = connect(`/ws?role=host${roomQuery}&key=${encodeURIComponent(hostKey)}`, {
      onStatus: setOnline,
      onDenied: () => { try { localStorage.removeItem('sweater-host-key'); } catch {} setDenied(true); },
      onMissing: () => setMissing(true),
      onMessage: (msg) => {
        if (msg.t === 'closed') { setClosed(true); return; }
        if (msg.t === 'tick') live.tick(msg);
        if (msg.t === 'race') paintRace(msg.progress);
        if (msg.t !== 'view') return;
        if (hostKey) { try { localStorage.setItem('sweater-host-key', hostKey); } catch {} }
        keepFresh(msg.view.version);
        syncClock(msg.view.now);
        const savedAdmin = remembered.get(msg.view.room?.code);
        if (!('admin' in msg.view) && savedAdmin) net.send({ t: 'admin', name: savedAdmin }); // the server started fresh
        if (msg.view.players.length > count) sfx.join();
        count = msg.view.players.length;
        setView(msg.view);
      },
    });
    const unlock = () => unlockSound().then(() => setSound(soundOn()));
    addEventListener('pointerdown', unlock);
    addEventListener('keydown', (e) => {
      unlock();
      const v = latest.current;
      if (e.code !== 'Space' || e.repeat || !v?.controls.length || v.controls[0].quiet || e.target.closest?.('button')) return;
      e.preventDefault();
      net.send({ t: 'control', do: v.controls[0].do, sceneId: v.sceneId });
    });
  }, []);
  if (denied) return html`<main class="loading"><h1>Private screen</h1><p>Open the big screen with its full link, or unlock Host Admin first.</p><p class="loading-act"><a class="primary" href="/admin">Open Host Admin</a></p></main>`;
  if (closed || missing) return html`<main class="loading"><h1>${closed ? 'This room has closed' : 'Room not found'}</h1><p>Pick another room or start a new one from Host Admin.</p><p class="loading-act"><a class="primary" href=${adminHref}>Open Host Admin</a></p></main>`;
  if (!view) return html`<main class="loading"><h1>Ugly Sweater Party</h1></main>`;
  return html`<div class=${`stage on-${view.scene.type}`}>
    <${Screen} view=${view} key=${view.scene.type + (view.scene.phase === 'results')} />
    <${Controls} view=${view} />
    ${!sound && html`<button class="sound" onClick=${() => {}}>Turn sound on</button>`}
    ${!online && html`<div class="offline">Lost the connection. Trying again</div>`}
  </div>`;
}
render(html`<${App} />`, document.getElementById('app'));
