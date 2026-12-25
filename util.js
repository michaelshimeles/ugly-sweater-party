export const rand = (min, max) => min + Math.random() * (max - min);
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
export function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Pauses between rounds. The browser checks shorten them with PARTY_PACE. */
const PACE = Number(process.env.PARTY_PACE) || 1;
export const pace = (ms) => ms * PACE;

const PRIZES = [500, 400, 300, 250, 200, 150];
/** Party points for a finished game, best score first. A tie shares the better place, and a zero earns nothing. */
export function placed(list) {
  const sorted = [...list].sort((a, b) => b.score - a.score);
  return sorted.map((entry) => {
    const place = sorted.findIndex((other) => other.score === entry.score);
    return { ...entry, place: place + 1, points: entry.score > 0 ? PRIZES[place] ?? 100 : 0 };
  });
}
