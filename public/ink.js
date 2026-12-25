// Shared by the phones (canvas) and the server (SVG), so a drawing looks the same everywhere.
// A drawing is a list of strokes: { k: id, c: color, w: size, p: [x, y, x, y, ...] } on a 1000 by 1000 sheet.
export const SHEET = 1000;
export const PAPER = '#FFFBF2';
export const INKS = ['#2A1518', '#D8263C', '#E8762C', '#F2B632', '#2E7D5B', '#2C6FBF', '#8A5A2B', '#F0BE96', PAPER];
export const INK_NAMES = ['Black', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Brown', 'Peach', 'Eraser'];
export const SIZES = [10, 26, 64];
const MAX_NUMBERS = 16_000;
const MAX_STROKES = 600;

/** Keep only what a drawing can contain. Everything from a phone goes through here. */
export function cleanStroke(raw) {
  const { k, c, w, p } = raw ?? {};
  if (!Number.isFinite(k) || !INKS[c] || !SIZES[w] || !Array.isArray(p) || p.length < 2) return null;
  const points = p.slice(0, p.length - (p.length % 2)).map((n) => Math.max(0, Math.min(SHEET, Math.round(Number(n)) || 0)));
  return { k, c, w, p: points };
}

/** Add ink to a drawing. Ink with the same id as the last stroke continues that stroke. */
export function addInk(strokes, raw) {
  const ink = cleanStroke(raw);
  if (!ink) return;
  const used = strokes.reduce((n, s) => n + s.p.length, 0);
  if (used + ink.p.length > MAX_NUMBERS) return;
  const last = strokes.at(-1);
  if (last?.k === ink.k) last.p.push(...ink.p);
  else if (strokes.length < MAX_STROKES) strokes.push(ink);
}

export function toSvg(strokes) {
  const paths = strokes.map(({ c, w, p }) => {
    let d = `M${p[0]} ${p[1]}`;
    for (let i = 2; i < p.length; i += 2) d += `L${p[i]} ${p[i + 1]}`;
    if (p.length === 2) d += 'h.1'; // a dot
    return `<path d="${d}" stroke="${INKS[c]}" stroke-width="${SIZES[w]}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SHEET} ${SHEET}" width="${SHEET}" height="${SHEET}"><rect width="${SHEET}" height="${SHEET}" fill="${PAPER}"/><g fill="none" stroke-linecap="round" stroke-linejoin="round">${paths.join('')}</g></svg>`;
}

export function inkStroke(ctx, { c, w, p }) {
  ctx.strokeStyle = INKS[c];
  ctx.lineWidth = SIZES[w];
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
  if (p.length === 2) ctx.lineTo(p[0] + 0.1, p[1]);
  ctx.stroke();
}
