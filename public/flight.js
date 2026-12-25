// Where things are in Present Slice and Snowball Flick. The server and every screen do the same sums, so they agree.

// ---- Present Slice ----

/** A present is [thrown at, ms in the air, from x, to x, height, kind]. x and y run 0 to 1 across and down the screen. */
export function presentAt([at, ms, from, to, height], t) {
  const p = (t - at) / ms;
  return { p, x: from + (to - from) * p, y: 1.12 - 4 * height * p * (1 - p) };
}

export const WORTH = { gift: 1, star: 3, coal: -5 };
export const ICE_MS = 1000; // coal stops your blade for this long
const CHAIN_MS = 400;
export const newRun = () => ({ points: 0, cuts: 0, coal: 0, best: 0, chain: 0, stroke: -1, at: 0 });

/** Score one cut. Three presents in one swipe earn 3 extra, and each one after that earns 1 more. */
export function addCut(run, kind, stroke, at) {
  if (kind === 'coal') {
    const before = run.points;
    run.points = Math.max(0, run.points + WORTH.coal);
    run.coal++;
    run.chain = 0;
    return { gain: run.points - before, chain: 0 };
  }
  run.chain = stroke === run.stroke && Math.abs(at - run.at) < CHAIN_MS ? run.chain + 1 : 1;
  Object.assign(run, { stroke, at, best: Math.max(run.best, run.chain) });
  run.cuts++;
  const gain = WORTH[kind] + (run.chain === 3 ? 3 : run.chain > 3 ? 1 : 0);
  run.points += gain;
  return { gain, chain: run.chain };
}

// ---- Snowball Flick ----

/** foot is where the hill hides their feet, size is how tall they are. Farther rows are smaller and worth more. */
export const FIELD = {
  w: 1600, h: 900, hand: 790, near: 730, far: 230,
  rows: [{ foot: 690, size: 160, scale: 1 }, { foot: 510, size: 124, scale: 0.78 }, { foot: 372, size: 92, scale: 0.6 }],
};
export const PRIZE = { snowman: 1, gingerbread: 2, bell: 3, runner: 5, santa: -3 };
export const middleOf = (row) => FIELD.rows[row].foot - FIELD.rows[row].size / 2;

const SOFT = 350; // px a second that only just reaches the snow
const HARD = 5000;
/** How far a flick goes, 0 to 1. Thumbs feel speed in steps of "twice as fast", so this does too. */
export const power = (speed) => Math.max(0, Math.min(1, Math.log(Math.max(1, speed) / SOFT) / Math.log(HARD / SOFT)));
export const speedFor = (p) => SOFT * (HARD / SOFT) ** p;
export const powerFor = (y) => (FIELD.near - y) / (FIELD.near - FIELD.far);

/** Flick toward what you see: the ball leaves your spot on the TV at the same angle as your thumb. up is positive. */
export function throwFrom(x, across, up) {
  const p = power(Math.hypot(across, up));
  const y = FIELD.near - p * (FIELD.near - FIELD.far);
  return { p, x: x + (across / up) * (FIELD.hand - y), y, ms: Math.round(520 + p * 330) };
}

/** A target is [id, kind, row, from x, to x, appears at, ms on show]. */
export const targetX = ([, , , from, to, at, ms], t) => from + (to - from) * Math.max(0, Math.min(1, (t - at) / ms));
