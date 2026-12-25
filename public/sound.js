// Everything is synthesised, so there are no audio files to load.
let ctx;
let master;
let song;

export const soundOn = () => ctx?.state === 'running';
export async function unlockSound() {
  ctx ??= new AudioContext();
  if (!master) {
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
  }
  await ctx.resume();
}

function note(freq, at, length, { type = 'triangle', gain = 0.5, out = master } = {}) {
  const osc = ctx.createOscillator();
  const env = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + 0.01);
  env.gain.exponentialRampToValueAtTime(0.001, at + length);
  osc.connect(env).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

const N = { C: 523.25, D: 587.33, E: 659.25, F: 698.46, G: 783.99, A: 880, B: 987.77, c: 1046.5 };
// Jingle Bells chorus: note and length in beats.
const JINGLE = 'E1 E1 E2 E1 E1 E2 E1 G1 C1.5 D.5 E4 F1 F1 F1.5 F.5 F1 E1 E1 E.5 E.5 E1 D1 D1 E1 D2 G2 E1 E1 E2 E1 E1 E2 E1 G1 C1.5 D.5 E4 F1 F1 F1.5 F.5 F1 E1 E1 E.5 E.5 G1 G1 F1 D1 C4'
  .split(' ').map((n) => [N[n[0]], Number(n.slice(1))]);

export function startSong() {
  if (!soundOn() || song) return;
  const out = ctx.createGain();
  out.connect(master);
  song = { out, i: song?.i ?? startSong.i ?? 0, at: ctx.currentTime + 0.05 };
  const beat = 0.24;
  const fill = () => {
    while (song && song.at < ctx.currentTime + 0.3) {
      const [freq, beats] = JINGLE[song.i];
      note(freq, song.at, beats * beat * 0.95, { type: 'square', gain: 0.16, out });
      for (let b = 0; b < beats; b++) note(freq / 4, song.at + b * beat, 0.12, { gain: 0.45, out });
      song.at += beats * beat;
      song.i = (song.i + 1) % JINGLE.length;
    }
  };
  fill();
  song.id = setInterval(fill, 100);
}
export function stopSong({ rewind = false } = {}) {
  if (song) {
    clearInterval(song.id);
    song.out.disconnect();
    startSong.i = song.i;
    song = null;
  }
  if (rewind) startSong.i = 0;
}

const play = (notes, options) => {
  if (soundOn()) notes.forEach(([freq, at, length]) => note(freq, ctx.currentTime + at, length, options));
};
/** A low drum hit, delay seconds from now. */
export function drum(delay, strong) {
  if (soundOn()) note(strong ? 98 : 82, ctx.currentTime + Math.max(0, delay), 0.22, { type: 'sine', gain: strong ? 1.1 : 0.8 });
}
export const sfx = {
  cut: () => play([[1500 + Math.random() * 500, 0, 0.05], [900, 0.03, 0.07]], { type: 'triangle', gain: 0.22 }),
  coal: () => play([[110, 0, 0.22], [82, 0.05, 0.3]], { type: 'sawtooth', gain: 0.3 }),
  ding: (worth) => play([[N.G, 0, 0.12], [[N.c, N.c, 1318, 1568, 1568, 2093][worth] ?? N.c, 0.07, 0.25]], { type: 'triangle', gain: 0.35 }),
  splat: () => play([[150 + Math.random() * 60, 0, 0.1], [90, 0.03, 0.12]], { type: 'triangle', gain: 0.4 }),
  join: () => play([[N.E, 0, 0.15], [N.G, 0.08, 0.2]]),
  tick: () => play([[N.C, 0, 0.18]], { type: 'square', gain: 0.25 }),
  go: () => play([[N.c, 0, 0.5]], { type: 'square', gain: 0.3 }),
  freeze: () => play([[196, 0, 0.5], [185, 0, 0.5], [98, 0, 0.7]], { type: 'sawtooth', gain: 0.35 }),
  reveal: () => play([[N.C, 0, 0.2], [N.E, 0.1, 0.2], [N.G, 0.2, 0.2], [N.c, 0.3, 0.6]]),
  sting: () => play([[220, 0, 0.3], [207, 0.25, 0.3], [196, 0.5, 0.9]], { type: 'sawtooth', gain: 0.3 }),
};

/** Read something aloud, in a clear voice if the computer has one. */
export function speak(text) {
  if (!soundOn() || !window.speechSynthesis) return;
  const voices = speechSynthesis.getVoices();
  const line = new SpeechSynthesisUtterance(text);
  line.voice = voices.find((v) => v.name === 'Daniel') ?? voices.find((v) => v.name === 'Samantha') ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
  line.rate = 0.95;
  speechSynthesis.cancel();
  speechSynthesis.speak(line);
}
export const hush = () => window.speechSynthesis?.cancel();
