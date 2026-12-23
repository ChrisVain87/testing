/** Plants, rocks and buildings, all drawn into one atlas. Each cell is 160×160 with the foot at (80, 148). */
type Ctx = CanvasRenderingContext2D;
const INK = '#2b2440';
export const CELL = 160;
export const FOOT = 148;

const shape = (c: Ctx, fill: string, draw: () => void, line = 5) => {
  c.beginPath();
  draw();
  c.closePath();
  c.lineJoin = 'round';
  if (line) { c.strokeStyle = INK; c.lineWidth = line; c.stroke(); }
  c.fillStyle = fill;
  c.fill();
};
const poly = (c: Ctx, ...p: number[]) => { for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); };
const ball = (c: Ctx, fill: string, x: number, y: number, rx: number, ry = rx, line = 5) =>
  shape(c, fill, () => c.ellipse(x, y, rx, ry, 0, 0, 7), line);
/** Paint only inside the outline drawn last */
const inside = (c: Ctx, outline: () => void, paint: () => void) => { c.save(); c.beginPath(); outline(); c.clip(); paint(); c.restore(); };

function crown(c: Ctx, dark: string, mid: string, light: string, y = 66) {
  const puffs = [[80, y - 26, 32], [52, y, 28], [108, y, 28], [80, y + 12, 34]];
  c.beginPath();
  for (const [x, py, r] of puffs) { c.moveTo(x + r, py); c.arc(x, py, r, 0, 7); }
  c.strokeStyle = INK; c.lineWidth = 9; c.stroke(); c.fillStyle = dark; c.fill();
  for (const [x, py, r] of puffs) { c.beginPath(); c.arc(x - 4, py - 5, r * 0.8, 0, 7); c.fillStyle = mid; c.fill(); }
  for (const [x, py, r] of puffs.slice(0, 3)) { c.beginPath(); c.arc(x - 8, py - 10, r * 0.4, 0, 7); c.fillStyle = light; c.fill(); }
}
const trunk = (c: Ctx, color = '#8a5a3c', h = 60) => shape(c, color, () => poly(c, 72, FOOT - h, 70, FOOT - 4, 64, FOOT, 96, FOOT, 90, FOOT - 4, 88, FOOT - h));
function pine(c: Ctx, dark: string, light: string, snow = false) {
  trunk(c, '#7a4c36', 26);
  for (const [y, w] of [[128, 42], [98, 35], [68, 26]]) {
    const tri = () => { c.moveTo(80, y - 50); c.quadraticCurveTo(80 + w * 0.5, y - 8, 80 + w, y); c.quadraticCurveTo(80, y + 11, 80 - w, y); c.quadraticCurveTo(80 - w * 0.5, y - 8, 80, y - 50); };
    shape(c, dark, tri, 7);
    inside(c, tri, () => { c.fillStyle = light; c.beginPath(); poly(c, 80, y - 52, 84, y + 10, 30, y + 10); c.fill(); if (snow) { c.fillStyle = '#fff'; c.beginPath(); c.ellipse(76, y - 40, 22, 20, 0, 0, 7); c.fill(); } });
  }
}
function crystal(c: Ctx, x: number, w: number, h: number, a: string, b: string, tilt = 0) {
  const top = FOOT - h;
  shape(c, a, () => poly(c, x - w, FOOT - 6, x - w + tilt, top + w, x + tilt * 1.4, top, x + w + tilt, top + w, x + w, FOOT - 6, x, FOOT));
  shape(c, b, () => poly(c, x + 2, FOOT - 3, x + tilt * 1.2, top + w * 1.4, x + w - 3 + tilt, top + w + 2, x + w - 3, FOOT - 8), 0);
  shape(c, 'rgba(255,255,255,.65)', () => poly(c, x - w * 0.6, FOOT - 14, x - w * 0.6 + tilt, top + w * 1.3, x - w * 0.25 + tilt, top + w * 1.1, x - w * 0.3, FOOT - 14), 0);
}
const flower = (c: Ctx, x: number, y: number, r: number, petal: string, heart = '#ffd84a') => {
  c.beginPath(); c.moveTo(x, y); c.lineTo(x, FOOT - 2); c.strokeStyle = '#4f9a48'; c.lineWidth = 4; c.stroke();
  for (let i = 0; i < 5; i++) ball(c, petal, x + Math.cos(i * 1.257 - 1.57) * r, y + Math.sin(i * 1.257 - 1.57) * r, r * 0.78, r * 0.78, 0);
  ball(c, heart, x, y, r * 0.6, r * 0.6, 0);
};
const rock = (c: Ctx, base: string, light: string, h = 50) => {
  const o = () => poly(c, 34, FOOT, 30, FOOT - h * 0.5, 54, FOOT - h, 92, FOOT - h * 1.05, 122, FOOT - h * 0.55, 128, FOOT);
  shape(c, base, o);
  inside(c, o, () => { c.fillStyle = light; c.beginPath(); poly(c, 30, FOOT - h * 0.5, 54, FOOT - h, 92, FOOT - h * 1.05, 78, FOOT - h * 0.55, 44, FOOT - h * 0.3); c.fill(); });
};
const window_ = (c: Ctx, x: number, y: number, w = 14, h = 16) => { shape(c, '#ffe08a', () => c.roundRect(x - w / 2, y - h / 2, w, h, 4), 4); };
const door = (c: Ctx, x: number, w: number, h: number, color = '#7a4c36') => shape(c, color, () => { c.moveTo(x - w / 2, FOOT - 4); c.lineTo(x - w / 2, FOOT - h + w / 2); c.arc(x, FOOT - h + w / 2, w / 2, Math.PI, 0); c.lineTo(x + w / 2, FOOT - 4); }, 4);

/** Buildings get a roof in their owner's colour through a second, tinted layer ("name+"). */
const DRAW: Record<string, (c: Ctx) => void> = {
  oak: (c) => { trunk(c); crown(c, '#3f9150', '#59b05b', '#8bd26f'); },
  birch: (c) => { trunk(c, '#efe9dc'); crown(c, '#6ba93f', '#8cc850', '#c0e876', 67); },
  pine: (c) => pine(c, '#2f7a56', '#47996a'),
  firsnow: (c) => pine(c, '#3b7f7c', '#62a59b', true),
  cherry: (c) => { trunk(c, '#7d5148'); crown(c, '#e8799f', '#f99dbb', '#ffd0de'); },
  bush: (c) => { shape(c, '#4b9c4c', () => { c.moveTo(34, FOOT); c.bezierCurveTo(26, 104, 60, 98, 68, 108); c.bezierCurveTo(84, 84, 116, 98, 112, 114); c.bezierCurveTo(136, 114, 132, FOOT, 124, FOOT); }); ball(c, '#7cc65d', 66, 118, 15, 10, 0); ball(c, '#7cc65d', 98, 112, 12, 8, 0); for (const [x, y] of [[56, 132], [84, 126], [110, 134]]) ball(c, '#ff6b6b', x, y, 5, 5, 0); },
  flowers: (c) => { flower(c, 52, 122, 9, '#fff'); flower(c, 84, 108, 10, '#ff9ec4'); flower(c, 110, 126, 8, '#b79bff'); },
  tuft: (c) => { for (const [x, l, h] of [[58, -14, 26], [70, -5, 38], [82, 4, 42], [94, 12, 28]]) shape(c, '#6bb84e', () => { c.moveTo(x - 5, FOOT); c.quadraticCurveTo(x, FOOT - h * 0.6, x + l, FOOT - h); c.quadraticCurveTo(x + 6, FOOT - h * 0.5, x + 6, FOOT); }, 0); },
  rock: (c) => rock(c, '#8c8499', '#b9b2c4'),
  peak: (c) => { const o = () => poly(c, 14, FOOT, 48, 62, 62, 74, 88, 18, 116, 70, 124, 64, 150, FOOT); shape(c, '#8a8199', o, 7); inside(c, o, () => { c.fillStyle = '#b1a8bd'; c.beginPath(); poly(c, 14, FOOT, 48, 62, 62, 74, 88, 18, 80, 96, 62, FOOT); c.fill(); c.fillStyle = '#fff'; c.beginPath(); poly(c, 60, 60, 74, 66, 84, 56, 96, 66, 112, 58, 90, 6); c.fill(); }); },
  cactus: (c) => { for (const [x, y, t] of [[48, 92, 116], [112, 78, 104]]) { c.beginPath(); c.moveTo(80, t); c.lineTo(x, t); c.lineTo(x, y); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = INK; c.lineWidth = 25; c.stroke(); c.strokeStyle = '#5aa866'; c.lineWidth = 16; c.stroke(); } shape(c, '#5aa866', () => c.roundRect(66, 48, 28, 100, 14)); c.fillStyle = '#86cb85'; c.beginPath(); c.roundRect(71, 58, 7, 82, 4); c.fill(); ball(c, '#ff8ab0', 80, 46, 9, 7, 4); },
  palm: (c) => { shape(c, '#b98a58', () => { c.moveTo(66, FOOT); c.quadraticCurveTo(66, 96, 88, 56); c.lineTo(98, 60); c.quadraticCurveTo(82, 100, 86, FOOT); }); for (const [x, y, d] of [[28, 62, 1], [50, 26, 1], [118, 24, 1], [146, 58, 1], [104, 92, 0]]) shape(c, d ? '#4fae6a' : '#3b9058', () => { c.moveTo(92, 56); c.quadraticCurveTo((92 + x) / 2, y - 22, x, y + 8); c.quadraticCurveTo((92 + x) / 2, y + 6, 92, 62); }); ball(c, '#8a5a3c', 86, 64, 7, 7, 4); ball(c, '#8a5a3c', 99, 66, 7, 7, 4); },
  reeds: (c) => { for (const [x, l, h] of [[52, -8, 60], [72, -2, 84], [92, 5, 70], [108, 12, 48]]) { c.beginPath(); c.moveTo(x, FOOT); c.quadraticCurveTo(x, FOOT - h / 2, x + l, FOOT - h); c.strokeStyle = '#4d7f45'; c.lineWidth = 5; c.stroke(); shape(c, '#8a5a3c', () => c.roundRect(x + l - 5, FOOT - h - 14, 10, 24, 5), 3); } },
  mushroom: (c) => { shape(c, '#f6ead2', () => { c.moveTo(68, 100); c.quadraticCurveTo(72, 126, 64, FOOT); c.lineTo(98, FOOT); c.quadraticCurveTo(90, 126, 94, 100); }); shape(c, '#e4596a', () => { c.moveTo(34, 104); c.bezierCurveTo(36, 52, 126, 52, 128, 104); c.quadraticCurveTo(80, 118, 34, 104); }); for (const [x, y, r] of [[62, 82, 8], [88, 74, 6], [106, 92, 7]]) ball(c, '#fff', x, y, r, r * 0.8, 0); },
  vent: (c) => { shape(c, '#4a2b38', () => poly(c, 26, FOOT, 54, 92, 66, 86, 96, 86, 108, 92, 134, FOOT)); ball(c, '#ff8a3a', 81, 90, 24, 8, 4); ball(c, '#ffe07a', 81, 91, 13, 4, 0); c.beginPath(); c.moveTo(70, 96); c.quadraticCurveTo(62, 118, 68, 140); c.strokeStyle = '#ff8a3a'; c.lineWidth = 6; c.stroke(); },
  crystals: (c) => { crystal(c, 54, 13, 56, '#a99bf2', '#8474dc', -12); crystal(c, 108, 12, 48, '#a99bf2', '#8474dc', 12); crystal(c, 80, 18, 104, '#c6bbff', '#9d8ef0'); },
  shard: (c) => { crystal(c, 72, 11, 44, '#c6bbff', '#9d8ef0', -5); crystal(c, 94, 8, 28, '#a99bf2', '#8474dc', 6); },
  lolly: (c) => { shape(c, '#fff', () => c.roundRect(75, 80, 10, 68, 4), 4); ball(c, '#ff7aa8', 80, 58, 36); c.beginPath(); for (let a = 0; a < 15; a += 0.2) c.lineTo(80 + Math.cos(a) * a * 2.1, 58 + Math.sin(a) * a * 2.1); c.strokeStyle = '#fff'; c.lineWidth = 6; c.stroke(); },
  cane: (c) => { const p = () => { c.beginPath(); c.moveTo(94, FOOT - 4); c.lineTo(94, 70); c.arc(74, 70, 20, 0, Math.PI, true); }; c.lineCap = 'round'; p(); c.strokeStyle = INK; c.lineWidth = 22; c.stroke(); p(); c.strokeStyle = '#fff'; c.lineWidth = 13; c.stroke(); c.lineCap = 'butt'; c.setLineDash([11, 11]); p(); c.strokeStyle = '#f04f6d'; c.stroke(); c.setLineDash([]); },
  pylon: (c) => { shape(c, '#241b5e', () => poly(c, 58, FOOT, 68, 40, 92, 40, 102, FOOT)); shape(c, '#2ff0ff', () => poly(c, 74, FOOT - 12, 77, 52, 83, 52, 86, FOOT - 12), 0); shape(c, '#ff4fd0', () => poly(c, 80, 6, 100, 26, 80, 46, 60, 26)); },
  orb: (c) => { shape(c, '#3d2b70', () => poly(c, 52, FOOT, 62, 118, 98, 118, 108, FOOT)); ball(c, '#9a6bff', 80, 78, 28); ball(c, '#e3d2ff', 71, 68, 10, 8, 0); c.beginPath(); c.ellipse(80, 80, 46, 11, -0.3, 0, 7); c.strokeStyle = '#ffd6fa'; c.lineWidth = 4; c.stroke(); },
  shell: (c) => { shape(c, '#ffd0c2', () => { c.moveTo(80, FOOT); c.lineTo(54, 126); c.quadraticCurveTo(80, 98, 106, 126); }, 4); for (const x of [68, 80, 92]) { c.beginPath(); c.moveTo(80, FOOT - 4); c.lineTo(x, 118); c.strokeStyle = '#ef9a8a'; c.lineWidth = 3; c.stroke(); } },

  hut: (c) => { shape(c, '#f6e6c8', () => c.roundRect(38, 84, 84, 64, 8), 6); door(c, 80, 24, 38); window_(c, 52, 108); window_(c, 108, 108); shape(c, '#8c8499', () => c.rect(104, 34, 14, 26), 5); },
  'hut+': (c) => shape(c, '#fff', () => { c.moveTo(80, 28); c.quadraticCurveTo(116, 58, 138, 90); c.quadraticCurveTo(80, 104, 22, 90); c.quadraticCurveTo(44, 58, 80, 28); }, 6),
  tower: (c) => { shape(c, '#d8d2df', () => poly(c, 50, FOOT, 56, 54, 104, 54, 110, FOOT), 6); for (const [x, y] of [[62, 124], [88, 104], [66, 82], [92, 132]]) shape(c, '#bbb3c6', () => c.roundRect(x, y, 14, 7, 2), 0); door(c, 80, 22, 30); window_(c, 80, 88, 14, 20); },
  'tower+': (c) => { shape(c, '#fff', () => { c.moveTo(80, 4); c.lineTo(118, 58); c.quadraticCurveTo(80, 70, 42, 58); }, 6); },
  bridge: (c) => { shape(c, '#b98a58', () => { c.moveTo(8, FOOT); c.quadraticCurveTo(80, 92, 152, FOOT); c.lineTo(152, FOOT - 22); c.quadraticCurveTo(80, 68, 8, FOOT - 22); }, 6); for (const x of [34, 57, 80, 103, 126]) { c.beginPath(); const y = 98 + ((x - 80) / 72) ** 2 * 28; c.moveTo(x, y - 12); c.lineTo(x, y + 14); c.strokeStyle = '#7a4c36'; c.lineWidth = 4; c.stroke(); } },
  'bridge+': (c) => { for (const x of [12, 148]) shape(c, '#fff', () => c.arc(x, 112, 8, 0, 7), 4); },
  wall: (c) => { shape(c, '#c4bccd', () => poly(c, 18, FOOT, 18, 92, 42, 92, 42, 104, 66, 104, 66, 92, 94, 92, 94, 104, 118, 104, 118, 92, 142, 92, 142, FOOT), 6); for (const [x, y] of [[28, 116], [70, 118], [106, 128], [50, 134], [120, 112]]) shape(c, '#a59caf', () => c.roundRect(x, y, 18, 8, 2), 0); },
  'wall+': (c) => shape(c, '#fff', () => poly(c, 80, 60, 108, 68, 80, 78), 4),
  farm: (c) => { shape(c, '#a9713f', () => c.roundRect(12, 116, 136, 32, 8), 5); for (let x = 24; x < 146; x += 15) { for (const y of [120, 136]) { c.beginPath(); c.moveTo(x, y + 8); c.lineTo(x, y - 12); c.strokeStyle = '#6fae3c'; c.lineWidth = 4; c.stroke(); ball(c, '#ffd24a', x, y - 14, 4, 7, 0); } } shape(c, '#f6e6c8', () => c.rect(54, 72, 52, 38), 6); shape(c, '#7a4c36', () => c.rect(70, 86, 20, 24), 4); },
  'farm+': (c) => shape(c, '#fff', () => poly(c, 44, 76, 58, 48, 80, 34, 102, 48, 116, 76), 6),
  mine: (c) => { rock(c, '#7d758c', '#a69eb4', 92); shape(c, '#2b2440', () => { c.moveTo(56, FOOT); c.lineTo(56, 112); c.arc(80, 112, 24, Math.PI, 0); c.lineTo(104, FOOT); }); shape(c, '#b98a58', () => poly(c, 48, FOOT, 48, 104, 112, 104, 112, FOOT, 103, FOOT, 103, 113, 57, 113, 57, FOOT), 4); for (const [x, y] of [[44, 116], [116, 100], [84, 68]]) shape(c, '#6fe6ff', () => poly(c, x, y - 7, x + 6, y, x, y + 7, x - 6, y), 3); },
  'mine+': (c) => shape(c, '#fff', () => poly(c, 82, 26, 114, 36, 82, 48), 4),
  library: (c) => { shape(c, '#f3ead9', () => c.rect(28, 74, 104, 74), 6); for (const x of [40, 64, 96, 120]) shape(c, '#fff', () => c.rect(x - 5, 80, 10, 62), 3); door(c, 80, 20, 40); shape(c, '#d8cbb4', () => c.roundRect(20, 138, 120, 10, 3), 5); },
  'library+': (c) => shape(c, '#fff', () => poly(c, 16, 78, 80, 36, 144, 78), 6),
  market: (c) => { shape(c, '#b98a58', () => c.rect(28, 112, 104, 36), 6); for (const x of [32, 128]) shape(c, '#7a4c36', () => c.rect(x - 4, 66, 8, 80), 4); for (const [x, k] of [[46, '#ff6b5e'], [62, '#ffd23f'], [78, '#7ccf5a'], [94, '#ff9f43'], [110, '#b79bff']] as const) ball(c, k, x, 108, 9, 9, 4); },
  'market+': (c) => { for (let i = 0; i < 6; i++) shape(c, i % 2 ? '#fff' : '#ddd', () => { const x = 17 + i * 21; c.moveTo(x + 4, 44); c.lineTo(x + 18, 44); c.lineTo(x + 21, 72); c.arc(x + 10.5, 72, 10.5, 0, Math.PI); }, 4); },
  portal: (c) => { ball(c, '#6a5a94', 80, 92, 50, 56, 6); ball(c, '#37e0e8', 80, 92, 36, 42, 5); c.beginPath(); for (let a = 0; a < 17; a += 0.2) c.lineTo(80 + Math.cos(a) * a * 1.9, 92 + Math.sin(a) * a * 2.2); c.strokeStyle = '#fff'; c.lineWidth = 5; c.stroke(); shape(c, '#4b3f70', () => c.roundRect(34, 136, 92, 12, 4)); },
  'portal+': (c) => { for (const [x, y] of [[80, 34], [32, 80], [128, 80]]) shape(c, '#fff', () => poly(c, x, y - 11, x + 10, y, x, y + 11, x - 10, y), 4); },
  beacon: (c) => { shape(c, '#d8d2df', () => poly(c, 60, FOOT, 68, 72, 92, 72, 100, FOOT), 6); ball(c, '#ffe58a', 80, 54, 18, 18, 6); ball(c, '#fff', 76, 50, 7, 7, 0); },
  'beacon+': (c) => { shape(c, '#fff', () => poly(c, 56, 34, 80, 14, 104, 34), 5); shape(c, '#fff', () => c.rect(66, 100, 28, 12), 4); },
  statue: (c) => { shape(c, '#b9b2c4', () => c.roundRect(42, 122, 76, 26, 5), 6); shape(c, '#d8d2df', () => { c.moveTo(56, 122); c.bezierCurveTo(50, 56, 110, 56, 104, 122); }, 6); for (const x of [70, 90]) ball(c, INK, x, 92, 4, 5, 0); },
  'statue+': (c) => shape(c, '#fff', () => poly(c, 58, 72, 56, 46, 69, 58, 80, 40, 91, 58, 104, 46, 102, 72), 5),
};

export const STRUCTURE_NAMES = new Set(['hut', 'tower', 'bridge', 'wall', 'farm', 'mine', 'library', 'market', 'portal', 'beacon', 'statue']);
/** Which of them give off light after dark, and what colour */
export const GLOW: Record<string, number> = {
  hut: 0xffc861, tower: 0xffc861, library: 0xffc861, market: 0xffb35c, farm: 0xffc861, portal: 0x37e0e8, beacon: 0xffe58a,
  crystals: 0x9d8ef0, vent: 0xff7a2a, pylon: 0x2ff0ff, orb: 0x9a6bff,
};

export interface Atlas { canvas: HTMLCanvasElement; frames: Record<string, [number, number]> }
export function paintAtlas(): Atlas {
  const names = Object.keys(DRAW);
  const cols = 10;
  const canvas = document.createElement('canvas');
  canvas.width = cols * CELL;
  canvas.height = Math.ceil(names.length / cols) * CELL;
  const c = canvas.getContext('2d')!;
  const frames: Atlas['frames'] = {};
  names.forEach((name, i) => {
    const x = (i % cols) * CELL;
    const y = Math.floor(i / cols) * CELL;
    c.save();
    c.beginPath(); c.rect(x + 1, y + 1, CELL - 2, CELL - 2); c.clip();
    c.translate(x, y);
    DRAW[name](c);
    c.restore();
    frames[name] = [x, y];
  });
  return { canvas, frames };
}

/** What grows on each terrain: [sprite, chance per tile, height in tiles] */
export const FLORA: Record<string, [string, number, number][]> = {
  beach: [['palm', 0.018, 3.2], ['shell', 0.014, 0.7]],
  grass: [['flowers', 0.05, 1], ['tuft', 0.09, 0.9], ['birch', 0.014, 2.8], ['bush', 0.014, 1.3], ['rock', 0.006, 1.2]],
  forest: [['oak', 0.13, 2.9], ['pine', 0.1, 3], ['bush', 0.04, 1.3], ['mushroom', 0.012, 0.9], ['tuft', 0.05, 0.9]],
  mountain: [['peak', 0.05, 3.6], ['rock', 0.08, 1.5], ['pine', 0.012, 2.4]],
  desert: [['cactus', 0.026, 2.1], ['rock', 0.012, 1.1]],
  snow: [['firsnow', 0.055, 3], ['rock', 0.008, 1.1]],
  swamp: [['reeds', 0.09, 1.5], ['mushroom', 0.045, 1.2], ['bush', 0.02, 1.2]],
  lava: [['vent', 0.03, 1.8], ['rock', 0.04, 1.2]],
  crystal: [['crystals', 0.05, 2.2], ['shard', 0.07, 1.2]],
  candy: [['lolly', 0.05, 2.2], ['cane', 0.045, 1.9]],
  neon: [['pylon', 0.045, 2.2]],
  void: [['orb', 0.04, 1.8]],
  blossom: [['cherry', 0.12, 2.9], ['flowers', 0.09, 1], ['tuft', 0.04, 0.9]],
};
