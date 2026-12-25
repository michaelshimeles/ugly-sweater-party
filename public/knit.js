// Pixel charts drawn as knit stitches. Each character is one stitch.
const CHARTS = {
  deer: ['#.#.....#.#', '#.#.....#.#', '.##.....##.', '..#######..', '.#########.', '#.#.###.#.#', '..#######..', '...#####...', '...##r##...', '....###....'],
  tree: ['.....y.....', '....###....', '...#####...', '....###....', '...#####...', '..#######..', '...#####...', '..#######..', '.#########.', '....bbb....', '....bbb....'],
  snowflake: ['.....#.....', '.#..###..#.', '..#..#..#..', '...#.#.#...', '.#..###..#.', '###########', '.#..###..#.', '...#.#.#...', '..#..#..#..', '.#..###..#.', '.....#.....'],
  gift: ['..yy...yy..', '..y.y.y.y..', '....yyy....', '#####y#####', '#####y#####', 'yyyyyyyyyyy', '.####y####.', '.####y####.', '.####y####.', '.####y####.'],
  star: ['.....#.....', '.....#.....', '....###....', '....###....', '###########', '.#########.', '..#######..', '...#####...', '..#######..', '..###.###..', '.##.....##.'],
  bell: ['.....y.....', '....###....', '...#####...', '...#####...', '..#######..', '..#######..', '..#######..', '.#########.', '###########', '.....y.....', '....yyy....'],
  mitten: ['...####....', '..######...', '..######...', '..######.#.', '..######.##', '..#########', '..########.', '..######...', '...........', '..yyyyyy...', '..yyyyyy...'],
  gingerbread: ['....###....', '...#####...', '...#####...', '....###....', '.####y####.', '###########', '....#y#....', '...#####...', '..##...##..', '.###...###.', '.##.....##.'],
  heart: ['..##...##..', '.####.####.', '###########', '###########', '###########', '.#########.', '..#######..', '...#####...', '....###....', '.....#.....'],
  snowman: ['....###....', '....###....', '..#######..', '...#w#w#...', '...##r##...', '....###....', '..yyyyyyy..', '.####w####.', '.#########.', '.####w####.', '..#######..'],
  tiles: ['###.yyy.ggg', '###.yyy.ggg', '###.yyy.ggg', '...........', 'ggg.###.yyy', 'ggg.###.yyy', 'ggg.###.yyy', '...........', 'ggg.ggg.ggg', 'ggg.ggg.ggg', 'ggg.ggg.ggg'],
  actor: ['##..###..##', '##.#####.##', '.#.#####.#.', '.##.###.##.', '..#######..', '...#####...', '...#####...', '...yyyyy...', '...#####...', '..##...##..', '.##.....##.'],
  pencil: ['........rr.', '.......rrrr', '......##rrr', '.....####r.', '....#####..', '...#####...', '..#####....', '.s####.....', '.sss#......', 'kss........', 'kk.........'],
  bible: ['.#########.', '.####y####.', '.####y####.', '.##yyyyy##.', '.####y####.', '.####y####.', '.####y####.', '.####y####.', '.#########.', '.wwwwwwwww.', '.#########.'],
  coal: ['...........', '....kkke...', '..kkkkekk..', '.kkekkkkkk.', '.kekkkkkek.', 'kkkkkkkekkk', 'kkkekkkkkkk', 'kkekkkekkkk', '.kkkkkekkk.', '..kkkkkkk..', '...........'],
  sliced: ['..........w', '.yy..yy..w.', '..yyyy..w..', '#####y.w.##', '#####.w.###', 'yyyy.w.yyyy', '###.w.y####', '##.w.#y####', '#.w.##y####', '.w.###y####', 'w..........'],
  flicked: ['.......###.', '......#####', '......#####', '......#####', '.....y.###.', '....y..y...', '...y..y....', '..y..y..y..', '.y..y..y...', 'y..y..y....', '..y..y.....'],
  bolt: ['......####.', '.....####..', '....####...', '...####....', '..########.', '.....####..', '....####...', '...####....', '..####.....', '..##.......', '..#........'],
  rope: ['.....krr...', '.....krrrr.', '.....krrrr.', '.....krr...', '.....k.....', '.....k.....', 'ybyybkybyyb', 'byybykbyyby', '.....k.....', '.....k.....'],
  santa: ['.......ww....', '.....rrww....', '....rrrrr....', '...rrrrrrr...', '..rrrrrrrrr..', '.wwwwwwwwwww.', '.wwwwwwwwwww.', '..sssssssss..', '..swkssswks..', '..swkssswks..', '..ssssrssss..', '.wwwwwwwwwww.', '.wwwwrrrwwww.', '..wwwwwwwww..', '...wwwwwww...', '....wwwww....'],
  runA: ['...........#..#.#.', '...........##.##..', '............###...', '............#k##..', '.#..........#####r', '..##############..', '..##yyyyyyy####...', '..##yyyyyyy###....', '..############....', '..##.##...##.##...', '.##...#..##...##..', '.#....#..#.....#..'],
  runB: ['...........#..#.#.', '...........##.##..', '............###...', '............#k##..', '.#..........#####r', '..##############..', '..##yyyyyyy####...', '..##yyyyyyy###....', '..############....', '...###.....###....', '....##.....##.....', '...##.......##....'],
};
const YARN = { r: '#D8263C', w: '#FFF8EA', y: '#E8B23A', s: '#F0BE96', k: '#2A1518', b: '#7A4A25', g: '#1E4B3B', e: '#6E6672' };

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(v + amount))));
  return `rgb(${c.join(',')})`;
}

// One stitch is a V: two slanted strands that tuck into the row above.
function stitch(ctx, x, y, s, color) {
  const leg = (dir, fill) => {
    const mid = x + s / 2;
    const out = mid + dir * s * 0.49;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(mid, y + s * 0.42);
    ctx.lineTo(mid, y + s * 1.12);
    ctx.quadraticCurveTo(out, y + s * 0.86, out, y + s * 0.5);
    ctx.lineTo(out, y - s * 0.08);
    ctx.quadraticCurveTo(out - dir * s * 0.1, y + s * 0.22, mid, y + s * 0.42);
    ctx.fill();
  };
  leg(-1, shade(color, 10));
  leg(1, shade(color, -14));
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  return [c, c.getContext('2d')];
}

/** A chart as a canvas, with '#' stitches in the given color and stitches s pixels wide. */
export function knitCanvas(name, color = '#8E1F2F', s = 14) {
  const rows = CHARTS[name] ?? CHARTS.star;
  const [c, ctx] = canvas(rows[0].length * s, (rows.length + 0.3) * s);
  rows.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') stitch(ctx, x * s, (y + 0.1) * s, s, ch === '#' ? color : YARN[ch]); }));
  return c;
}

const cache = new Map();
/** The same chart as an image URL. */
export function knit(name, color = '#8E1F2F', s = 14) {
  const key = `${name}${color}${s}`;
  if (!cache.has(key)) cache.set(key, knitCanvas(name, color, s).toDataURL());
  return cache.get(key);
}

/** A tile of plain knitting, for filling large areas. */
export function knitField(color, s) {
  const [c, ctx] = canvas(s * 4, s * 4);
  ctx.fillStyle = shade(color, -8);
  ctx.fillRect(0, 0, c.width, c.height);
  for (let y = -1; y < 5; y++) for (let x = 0; x < 4; x++) stitch(ctx, x * s, y * s, s, shadeHex(color, 4));
  return c;
}

/** Paint the sweater: plain knit for the page, a Fair Isle band for the edges. */
export function dressPage(wool = '#8E1F2F') {
  const s = 12 * 2;
  const [plain, p] = canvas(s * 4, s * 4);
  p.fillStyle = shade(wool, -12);
  p.fillRect(0, 0, plain.width, plain.height);
  for (let y = -1; y < 5; y++) for (let x = 0; x < 4; x++) stitch(p, x * s, y * s, s, shadeHex(wool, -2));
  const band = [
    'wwwwwwwwwwwwwwwwwwwwwwww',
    'g.g.g.g.g.g.g.g.g.g.g.g.',
    'wwwwwwwwwwwwwwwwwwwwwwww',
    'gggggggggggggggggggggggg',
    'gggggwggggggggggggyggggg',
    'gwgggwgggwgggggggwwwgggg',
    'ggwggwggwgggggggwwwwwggg',
    'gggwgwgwggggggggggwggggg',
    'gwwwwwwwwwgggggggwwwgggg',
    'gggwgwgwgggggggwwwwwwwgg',
    'ggwggwggwggggggggwwwgggg',
    'gwgggwgggwgggggwwwwwwwgg',
    'gggggwggggggggggggwggggg',
    'gggggggggggggggggggggggg',
    'yyyyyyyyyyyyyyyyyyyyyyyy',
    'w.w.w.w.w.w.w.w.w.w.w.w.',
  ];
  const [b, c] = canvas(band[0].length * s, band.length * s);
  c.fillStyle = shade(wool, -12);
  c.fillRect(0, 0, b.width, b.height);
  band.forEach((row, y) => [...row].forEach((ch, x) => stitch(c, x * s, y * s, s, ch === '.' ? wool : YARN[ch])));
  const root = document.documentElement.style;
  root.setProperty('--knit', `url(${plain.toDataURL()})`);
  root.setProperty('--band', `url(${b.toDataURL()})`);
  root.setProperty('--band-ratio', String(band[0].length / band.length));
}
function shadeHex(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, v + amount)));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
