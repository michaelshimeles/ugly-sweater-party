// Draws the flying presents, for the phones and for the copy on the TV.
import { knitCanvas, knitField } from '/knit.js';
import { presentAt } from '/flight.js';

const PAPER = ['#C0392B', '#1F6F54', '#2C5AA0', '#7A3E9D', '#B83B7C'];
const TRAIL_MS = 130;

/** world has items, time() in ms, and cut, a Set of the ones that are gone. */
export function flyPresents(canvas, world, most = 6) { // most is how many words can float at once
  const ctx = canvas.getContext('2d');
  let dpr; let w; let h; let size; let field; let sprites;
  const measure = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    [w, h] = [canvas.clientWidth, canvas.clientHeight];
    canvas.width = Math.max(1, w * dpr);
    canvas.height = Math.max(1, h * dpr);
    size = Math.min(w * 0.25, h * 0.15);
    const s = Math.max(1, (size * dpr) / 11);
    sprites = new Map([['star', knitCanvas('star', '#E09A12', s)], ['coal', knitCanvas('coal', '#2A1518', s)], ...PAPER.map((color, i) => [`gift${i}`, knitCanvas('gift', color, s)])]);
    field = ctx.createPattern(knitField('#C3D9E4', Math.max(8, Math.round(w * dpr * 0.045))), 'repeat');
  };
  const watcher = new ResizeObserver(measure);
  watcher.observe(canvas);
  measure();
  const pieces = [];
  const bits = [];
  const words = [];
  const trails = new Map();
  const spriteFor = (i) => sprites.get(world.items[i][5] === 'gift' ? `gift${i % PAPER.length}` : world.items[i][5]);
  const spot = (i, t = world.time()) => { const at = presentAt(world.items[i], t); return { p: at.p, x: at.x * w, y: at.y * h }; };
  const spin = (i, t) => ((i % 2 ? 1 : -1) * (t - world.items[i][0])) / (700 + (i % 5) * 120);
  const stamp = (sprite, half, angle) => { // one half of a sprite, on one side of the cut
    ctx.save();
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.rect(-size, half < 0 ? -size : 0, size * 2, size);
    ctx.clip();
    ctx.rotate(-angle);
    ctx.drawImage(sprite, -size / 2, (-size / 2) * (sprite.height / sprite.width), size, (size * sprite.height) / sprite.width);
    ctx.restore();
  };
  let frame;
  let last = performance.now();
  const draw = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const t = world.time();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = field;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    world.items.forEach((item, i) => {
      if (world.cut.has(i) || t < item[0] || t > item[0] + item[1]) return;
      const { x, y } = spot(i, t);
      const sprite = spriteFor(i);
      ctx.save();
      ctx.translate(x, y);
      if (item[5] !== 'gift') { ctx.fillStyle = item[5] === 'star' ? '#FFFBF2' : 'rgba(216, 38, 60, .28)'; ctx.beginPath(); ctx.arc(0, 0, size * 0.62, 0, 7); ctx.fill(); }
      ctx.rotate(spin(i, t));
      ctx.drawImage(sprite, -size / 2, (-size / 2) * (sprite.height / sprite.width), size, (size * sprite.height) / sprite.width);
      ctx.restore();
    });
    const fade = (list, rate, each) => { for (let i = list.length - 1; i >= 0; i--) { const it = list[i]; it.life -= dt * rate; if (it.life <= 0) list.splice(i, 1); else each(it); } };
    fade(pieces, 1.3, (it) => {
      it.vy += h * 2.2 * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.turn += it.half * dt * 3;
      ctx.save(); ctx.globalAlpha = Math.min(1, it.life * 2); ctx.translate(it.x, it.y); ctx.rotate(it.turn); stamp(it.sprite, it.half, it.angle); ctx.restore();
    });
    fade(bits, 2, (it) => {
      it.vy += h * 1.6 * dt; it.x += it.vx * dt; it.y += it.vy * dt;
      ctx.globalAlpha = it.life; ctx.fillStyle = it.color; ctx.beginPath(); ctx.arc(it.x, it.y, size * 0.07, 0, 7); ctx.fill();
    });
    ctx.globalAlpha = 1;
    for (const [id, trail] of trails) { // the blade: thick at the finger, gone a moment later
      while (trail.length && now - trail[0].at > TRAIL_MS) trail.shift();
      if (!trail.length && trail.lifted) { trails.delete(id); continue; }
      for (const [color, width] of [['#8E1F2F', 15], ['#fff', 8]]) {
        ctx.strokeStyle = color; ctx.lineCap = 'round';
        for (let i = 1; i < trail.length; i++) {
          ctx.lineWidth = width * (1 - (now - trail[i].at) / TRAIL_MS) + 1;
          ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
        }
      }
    }
    ctx.textAlign = 'center'; ctx.lineJoin = 'round';
    fade(words, 1.1, (it) => {
      it.y -= h * 0.06 * dt;
      ctx.globalAlpha = Math.min(1, it.life * 2.5);
      ctx.font = `400 ${it.size}px Display, sans-serif`; ctx.lineWidth = it.size * 0.22; ctx.strokeStyle = '#FFFBF2'; ctx.strokeText(it.text, it.x, it.y);
      ctx.fillStyle = it.color; ctx.fillText(it.text, it.x, it.y);
    });
    ctx.globalAlpha = 1;
    frame = requestAnimationFrame(draw);
  };
  frame = requestAnimationFrame(draw);
  return {
    spot,
    get reach() { return size * 0.52; },
    trail(id, x, y) { const list = trails.get(id) ?? []; trails.set(id, list); list.lifted = false; list.push({ x, y, at: performance.now() }); },
    lift(id) { const list = trails.get(id); if (list) list.lifted = true; },
    /** Split it along the swipe and say what it was worth. */
    burst(i, angle, text, color = '#8E1F2F') {
      const { x, y } = spot(i);
      const sprite = spriteFor(i);
      const coal = world.items[i][5] === 'coal';
      if (!coal) for (const half of [-1, 1]) pieces.push({ x, y, sprite, half, angle, turn: 0, vx: -Math.sin(angle) * half * w * 0.35, vy: Math.cos(angle) * half * h * 0.12 - h * 0.25, life: 1 });
      for (let n = 0; n < (coal ? 16 : 9); n++) { const a = Math.random() * 7; const v = w * (0.2 + Math.random() * 0.5); bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, color: coal ? '#2A1518' : ['#E8B23A', '#fff', '#D8263C'][n % 3] }); }
      if (!text) return;
      if (words.length >= most) words.shift();
      const big = Math.min(w * 0.11, 46);
      ctx.font = `400 ${big}px Display, sans-serif`;
      const fit = Math.min(big, (big * w * 0.86) / ctx.measureText(text).width);
      const half = (ctx.measureText(text).width * fit) / big / 2 + 8;
      words.push({ text, color, x: Math.max(half, Math.min(w - half, x)), y: Math.max(h * 0.2, y - size * 0.7), size: fit, life: 1 });
    },
    stop() { cancelAnimationFrame(frame); watcher.disconnect(); },
  };
}
