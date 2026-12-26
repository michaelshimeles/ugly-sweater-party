import { html, useState, useEffect } from '/vendor/preact.js';
import { knit } from '/knit.js';

export const RULES = {
  race: {
    title: 'Reindeer Race', icon: 'deer', blurb: 'Tap your hooves. Freeze when Santa looks.',
    steps: ['Tap left, right, left, right with both thumbs.', 'When Santa looks up, freeze. Tap and you slide back.', 'First across the line takes 500 points.'],
  },
  snow: {
    title: 'Snowball Fight', icon: 'snowman', blurb: 'Last one standing. The TV is the arena.',
    steps: ['Your phone is the controller. Drag on the left to move, and hold the right side to throw. Do both at once.', 'You throw the way you are facing. Three hits and you are out.', 'Stay inside the dotted line. The storm keeps closing in.'],
  },
  slice: {
    title: 'Present Slice', icon: 'sliced', blurb: 'Swipe to slice presents. Never the coal.',
    steps: ['Presents fly up your phone. Swipe through them before they fall.', 'A present is 1 point and a gold star is 3. Slice three or more in one swipe for extra.', 'Coal costs you 5 points and freezes your blade for a second.'],
  },
  flick: {
    title: 'Snowball Flick', icon: 'flicked', blurb: 'Flick snowballs from your phone to the TV.',
    steps: ['Find yourself at the bottom of the TV, then flick your snowball toward a target.', 'A harder flick goes farther. The far hills pay more, and the golden reindeer pays 5.', 'First ball to land gets it. Hitting Santa costs you 3.'],
  },
  duel: {
    title: 'Quick Draw', icon: 'bolt', blurb: 'One on one. Tap when Santa appears.',
    steps: ['A knockout tournament, two players at a time.', 'Tap your phone the moment Santa appears. Tap at anything else and you lose the point.', 'Not dueling? Bet on the winner for 25 points.'],
  },
  tug: {
    title: 'Tug of War', icon: 'rope', blurb: 'Two teams, one rope. Keep the beat.',
    steps: ['Two teams, picked at random.', 'Tap once each time the ring closes, in time with the drum. It gets faster.', 'Mashing slows your team down. When everyone hits the beat together, you pull harder.'],
  },
  impostor: {
    title: 'Elf Impostor', icon: 'gingerbread', blurb: 'One of you has no idea what the word is.',
    steps: ['Everyone gets the same secret word, except one impostor.', 'Take turns saying one clue out loud. Not too obvious, or the impostor will work it out.', 'Vote for the impostor. If you catch them, they get one guess at the word.'],
  },
  wordle: {
    title: 'Wordle Race', icon: 'tiles', blurb: 'Same word, own board. First to solve it wins.',
    steps: ['Everyone gets the same five-letter word. It can be any everyday word, not just a Christmas one.', 'Green is the right spot. Gold is the wrong spot. Dark is not in the word.', 'First to solve it takes 500 points. No clock, so everyone else can keep going for fewer.'],
  },
  trivia: {
    title: 'Christmas Bible Trivia', icon: 'bible', blurb: 'How well do you know the real story?',
    steps: ['Ten questions on your own phone, at your own pace. Nobody has to wait for anyone.', 'Everyone gets the same questions in a different order. Each right answer is 100 points.', 'Careful. Some things everyone "knows" are not actually in there.'],
  },
  sketch: {
    title: 'Sketch-Off', icon: 'pencil', blurb: 'Same prompt, everyone draws. Vote for the best.',
    steps: ['Everyone gets the same prompt and 90 seconds to draw it on their phone.', 'The drawings go up with no names. Vote for the best one that is not yours.', 'Most votes takes 400 points. Backing the winner is worth 50.'],
  },
  charades: {
    title: 'Reverse Charades', icon: 'actor', blurb: 'Everyone acts. One person guesses.',
    steps: ['One person guesses. Everyone else reads the word on their phone and acts it out together.', 'No talking and no sounds. Actors, tap Got it when they say the word.', 'You have 60 seconds to get as many as you can. Six or more players split into two teams.'],
  },
};

/** A socket that keeps coming back, because phones lock and Wi-Fi drops. */
export function connect(path, { onOpen, onMessage, onDenied, onMissing, onStatus = () => {} }) {
  let ws;
  let retry = 0;
  let stopped = false;
  let timer;
  let held = null; // a Join tapped before the connection was ready
  const open = () => {
    clearTimeout(timer);
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${path}`);
    ws.onopen = () => {
      retry = 0;
      onStatus(true);
      onOpen?.();
      if (held) ws.send(JSON.stringify(held));
      held = null;
    };
    ws.onmessage = (e) => onMessage(JSON.parse(e.data));
    ws.onclose = (e) => {
      if (e.code === 4003) { stopped = true; return onDenied?.(); }
      if (e.code === 4004) { stopped = true; return onMissing?.(); }
      onStatus(false);
      if (!stopped) timer = setTimeout(open, Math.min(4000, 300 * 2 ** retry++));
    };
  };
  open();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !stopped && ws.readyState > 1) { retry = 0; open(); }
  });
  return {
    send: (msg) => {
      if (ws.readyState === 1) ws.send(JSON.stringify(msg));
      else if (msg.t === 'join') held = msg; // anything else could land in the wrong round if it arrived late
    },
    stop: () => { stopped = true; ws.close(); },
  };
}

let offset = 0;
let synced = false;
/** Keep the best estimate. A message that took longer to arrive makes the server look further behind. */
export const syncClock = (time) => {
  const sample = time - Date.now();
  if (!synced || sample > offset || offset - sample > 1500) offset = sample;
  synced = true;
};
export const serverNow = () => Date.now() + offset;
export const secondsLeft = (endsAt) => Math.max(0, Math.ceil((endsAt - offset - Date.now()) / 1000));


export function useSeconds(endsAt) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => tick((n) => n + 1), 200);
    return () => clearInterval(id);
  }, [endsAt]);
  return endsAt ? secondsLeft(endsAt) : null;
}

export const Timer = ({ endsAt }) => {
  const left = useSeconds(endsAt);
  return left === null ? null : html`<span class=${`timer ${left <= 5 ? 'low' : ''}`}>${left > 99 ? clock(left) : left}</span>`;
};
export const Knit = ({ name, color, cls = '' }) => html`<img class=${`knit ${cls}`} src=${knit(name, color)} alt="" draggable="false" />`;
export const Person = ({ p, cls = '', children }) => p && html`<span class=${`person ${cls}`}><${Knit} name=${p.motif} color=${p.color} /><span class="pname">${p.name}</span>${children}</span>`;
export const Steps = ({ game }) => html`<ol class="steps">${RULES[game].steps.map((s) => html`<li>${s}</li>`)}</ol>`;
export const byId = (view) => { const m = new Map(view.players.map((p) => [p.id, p])); return (id) => m.get(id) ?? { id, name: 'Someone who left', color: '#4B5563', motif: 'star' }; };
export const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export function resultLines(s, who) {
  const impostor = who(s.impostorId).name;
  if (s.stole) return [`${impostor} was caught, then stole it`, `They guessed the word and take 200 points.`];
  if (s.caught) return [`You caught ${impostor}`, s.guess ? `Their guess was "${s.guess}". Wrong.` : 'They ran out of time to guess.'];
  return [`${impostor} fooled you all`, s.tied ? 'The vote was tied, so the impostor walks away with 400 points.' : 'Nobody pinned it on them. That is 400 points.'];
}

/** A row of letter tiles. Leave out the word to show colors only. */
export const Tiles = ({ word = '', marks = '', cls = '' }) => html`<span class=${`tiles ${cls}`}>${[0, 1, 2, 3, 4].map((i) => html`<i key=${`${i}${marks[i] ?? ''}`} class=${marks[i] ?? (word[i] ? 'typed' : '')} style=${`--d:${i * 110}ms`}>${word[i] ?? ''}</i>`)}</span>`;
export const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
export const ordinal = (n) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

export const Art = ({ art, cls = '' }) => html`<img class=${`art ${cls}`} src=${`/art/${art}.svg`} alt="" draggable="false" />`;


let version;
/** Reload the page when the game has been updated while it was open. */
export function keepFresh(next) {
  if (version && next !== version) location.reload();
  version ??= next;
}
