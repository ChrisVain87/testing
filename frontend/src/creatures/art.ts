import { speciesOf } from './species';

/**
 * Every creature is drawn in code in a 200×200 box, standing on y = 186.
 * Light comes from the top left; each has one dark outline, a pale belly and a face.
 */
type Ctx = CanvasRenderingContext2D;
const INK = '#2b2440';

function blob(c: Ctx, draw: () => void, fill: string | CanvasGradient, line = 7) {
  c.beginPath();
  draw();
  c.closePath();
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = INK;
  c.lineWidth = line;
  c.stroke();
  c.fillStyle = fill;
  c.fill();
}
const oval = (c: Ctx, x: number, y: number, rx: number, ry: number, rot = 0) => {
  c.moveTo(x + Math.cos(rot) * rx, y + Math.sin(rot) * rx);
  c.ellipse(x, y, rx, ry, rot, 0, 7);
};
const fillOval = (c: Ctx, x: number, y: number, rx: number, ry: number, fill: string, rot = 0) => {
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, 7);
  c.fillStyle = fill;
  c.fill();
};
function lit(c: Ctx, color: string, top: number, bottom: number) {
  const g = c.createRadialGradient(72, top + 10, 4, 100, (top + bottom) / 2, (bottom - top) * 0.85);
  g.addColorStop(0, `color-mix(in srgb, ${color}, white 38%)`);
  g.addColorStop(0.45, color);
  g.addColorStop(1, `color-mix(in srgb, ${color}, #3a2a6a 26%)`);
  return g;
}
const feet = (c: Ctx, color: string, gap = 26, y = 180) => {
  for (const s of [-1, 1]) blob(c, () => oval(c, 100 + s * gap, y, 17, 9), color, 6);
};
const shine = (c: Ctx, x: number, y: number, r = 9) => fillOval(c, x, y, r, r * 0.6, 'rgba(255,255,255,.75)', -0.6);

function face(c: Ctx, y: number, opt: { gap?: number; r?: number; closed: boolean; mouth?: 'smile' | 'open' | 'cat' | 'fang'; x?: number }) {
  const { gap = 23, r = 13, closed, mouth = 'smile', x = 100 } = opt;
  for (const s of [-1, 1]) {
    fillOval(c, x + s * (gap + 15), y + 16, 9, 6, 'rgba(255,90,120,.38)');
    if (closed) {
      c.beginPath();
      c.arc(x + s * gap, y - 3, r * 0.75, 0.25, Math.PI - 0.25);
      c.strokeStyle = INK;
      c.lineWidth = 5;
      c.lineCap = 'round';
      c.stroke();
    } else {
      fillOval(c, x + s * gap, y, r, r * 1.18, INK);
      fillOval(c, x + s * gap - r * 0.32, y - r * 0.42, r * 0.42, r * 0.48, '#fff');
      fillOval(c, x + s * gap + r * 0.34, y + r * 0.45, r * 0.2, r * 0.22, 'rgba(255,255,255,.8)');
    }
  }
  const my = y + 13;
  c.strokeStyle = INK;
  c.lineWidth = 4.5;
  c.lineCap = 'round';
  c.beginPath();
  if (mouth === 'open') {
    c.arc(x, my, 9, 0, Math.PI);
    c.closePath();
    c.fillStyle = '#a8324a';
    c.fill();
    c.stroke();
    return;
  }
  if (mouth === 'cat') {
    c.arc(x - 6, my, 6, 0.1, Math.PI);
    c.moveTo(x + 12, my);
    c.arc(x + 6, my, 6, 0, Math.PI - 0.1);
  } else c.arc(x, my - 3, 9, 0.35, Math.PI - 0.35);
  c.stroke();
  if (mouth === 'fang') {
    c.beginPath();
    c.moveTo(x + 1, my + 6);
    c.lineTo(x + 5, my + 14);
    c.lineTo(x + 9, my + 4);
    c.fillStyle = '#fff';
    c.fill();
    c.lineWidth = 2.5;
    c.stroke();
  }
}

const ART: Record<string, (c: Ctx, s: [string, string, string], closed: boolean) => void> = {
  blobbo(c, [body, belly, dark], closed) {
    blob(c, () => {
      c.moveTo(100, 46);
      c.bezierCurveTo(158, 46, 184, 118, 178, 158);
      c.bezierCurveTo(174, 188, 142, 184, 128, 186);
      c.bezierCurveTo(114, 178, 90, 190, 74, 185);
      c.bezierCurveTo(48, 190, 24, 184, 22, 156);
      c.bezierCurveTo(18, 112, 46, 46, 100, 46);
    }, lit(c, body, 46, 186));
    fillOval(c, 100, 158, 44, 20, belly);
    for (const [x, y, r] of [[146, 88, 7], [158, 112, 4.5], [52, 138, 5]]) fillOval(c, x, y, r, r, dark + '66');
    shine(c, 66, 76, 15);
    shine(c, 50, 98, 6);
    face(c, 116, { closed, r: 14, mouth: 'open' });
    blob(c, () => oval(c, 116, 34, 9, 9), belly, 5);
  },
  fuzzling(c, [body, belly, dark], closed) {
    blob(c, () => {
      for (let i = 0; i <= 22; i++) {
        const a = Math.PI * (0.93 + (i / 22) * 1.14);
        const r = i % 2 ? 92 : 70;
        c.lineTo(100 + Math.cos(a) * r * 0.98, 128 + Math.sin(a) * r);
      }
      c.lineTo(150, 180);
      c.lineTo(50, 180);
    }, lit(c, dark, 30, 190));
    feet(c, dark);
    for (const s of [-1, 1]) blob(c, () => oval(c, 100 + s * 45, 88, 14, 15), body, 6);
    blob(c, () => oval(c, 100, 132, 60, 50), lit(c, body, 82, 182));
    fillOval(c, 100, 146, 42, 32, belly);
    face(c, 122, { closed, mouth: 'smile' });
    fillOval(c, 100, 126, 8, 6, INK);
  },
  snorkle(c, [body, belly, dark], closed) {
    blob(c, () => { c.moveTo(150, 170); c.quadraticCurveTo(196, 172, 190, 120); c.quadraticCurveTo(178, 150, 140, 140); }, dark);
    for (let i = 0; i < 4; i++) blob(c, () => { const x = 128 + i * 9, y = 66 + i * 24; c.moveTo(x - 4, y - 10); c.lineTo(x + 24, y - 4); c.lineTo(x + 6, y + 14); }, dark, 5);
    feet(c, dark, 30);
    blob(c, () => { c.moveTo(56, 80); c.bezierCurveTo(60, 40, 142, 40, 146, 84); c.bezierCurveTo(168, 130, 160, 182, 100, 182); c.bezierCurveTo(40, 182, 32, 130, 56, 80); }, lit(c, body, 44, 182));
    fillOval(c, 100, 158, 38, 20, belly);
    for (const s of [-1, 1]) blob(c, () => oval(c, 100 + s * 26, 58, 19, 20), body, 6);
    for (const s of [-1, 1]) {
      if (closed) { c.beginPath(); c.arc(100 + s * 26, 56, 9, 0.2, 2.9); c.strokeStyle = INK; c.lineWidth = 5; c.stroke(); }
      else { fillOval(c, 100 + s * 26, 58, 12, 14, INK); fillOval(c, 96 + s * 26, 52, 5, 6, '#fff'); }
    }
    blob(c, () => oval(c, 100, 112, 54, 27), belly, 6);
    for (const s of [-1, 1]) fillOval(c, 100 + s * 12, 97, 4, 5, INK);
    c.beginPath(); c.moveTo(56, 114); c.quadraticCurveTo(100, 136, 144, 114); c.strokeStyle = INK; c.lineWidth = 5; c.stroke();
    for (const x of [70, 88, 112, 130]) blob(c, () => { const y = 114 + 11 * (1 - ((x - 100) / 44) ** 2); c.moveTo(x - 5, y); c.lineTo(x, y + 11); c.lineTo(x + 5, y); }, '#fff', 3);
  },
  zipplet(c, [body, belly, dark], closed) {
    for (const s of [-1, 1]) blob(c, () => {
      c.moveTo(100 + s * 28, 84); c.lineTo(100 + s * 78, 14); c.lineTo(100 + s * 66, 50); c.lineTo(100 + s * 88, 48); c.lineTo(100 + s * 52, 104);
    }, dark);
    blob(c, () => { c.moveTo(146, 150); c.lineTo(182, 130); c.lineTo(172, 150); c.lineTo(194, 148); c.lineTo(150, 176); }, dark);
    feet(c, dark, 22);
    blob(c, () => { c.moveTo(100, 62); c.bezierCurveTo(158, 62, 162, 182, 100, 182); c.bezierCurveTo(38, 182, 42, 62, 100, 62); }, lit(c, body, 62, 182));
    fillOval(c, 100, 156, 28, 20, belly);
    shine(c, 74, 84, 10);
    face(c, 116, { closed, r: 14, gap: 22, mouth: 'cat' });
  },
  gloomp(c, [body, belly, leaf], closed) {
    feet(c, body, 28);
    blob(c, () => { c.moveTo(100, 62); c.bezierCurveTo(146, 60, 150, 100, 162, 134); c.bezierCurveTo(178, 178, 134, 184, 100, 184); c.bezierCurveTo(66, 184, 22, 178, 38, 134); c.bezierCurveTo(50, 100, 54, 60, 100, 62); }, lit(c, body, 60, 184));
    fillOval(c, 100, 158, 42, 20, belly);
    c.beginPath(); c.moveTo(100, 64); c.quadraticCurveTo(96, 44, 102, 34); c.strokeStyle = INK; c.lineWidth = 11; c.stroke(); c.strokeStyle = leaf; c.lineWidth = 5; c.stroke();
    blob(c, () => { c.moveTo(102, 38); c.bezierCurveTo(112, 6, 150, 2, 168, 16); c.bezierCurveTo(158, 44, 124, 52, 102, 38); }, leaf, 6);
    blob(c, () => { c.moveTo(102, 40); c.bezierCurveTo(86, 12, 54, 14, 42, 28); c.bezierCurveTo(52, 52, 84, 54, 102, 40); }, leaf, 6);
    c.beginPath(); c.moveTo(108, 36); c.quadraticCurveTo(132, 28, 152, 20); c.moveTo(95, 38); c.quadraticCurveTo(76, 32, 56, 30); c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 3; c.stroke();
    shine(c, 68, 90, 10);
    face(c, 118, { closed });
  },
  wobblo(c, [body, belly, dark], closed) {
    for (const [x, bend] of [[36, -14], [60, -8], [84, -3], [116, 3], [140, 8], [164, 14]]) blob(c, () => {
      c.moveTo(100 + (x - 100) * 0.6 - 11, 128); c.quadraticCurveTo(x - 14 + bend, 150, x - 11, 176); c.quadraticCurveTo(x, 194, x + 12, 178); c.quadraticCurveTo(x + 10, 150, 100 + (x - 100) * 0.6 + 12, 128);
    }, x === 36 || x === 164 ? dark : body, 6);
    blob(c, () => { c.moveTo(100, 24); c.bezierCurveTo(168, 24, 172, 100, 150, 136); c.quadraticCurveTo(100, 160, 50, 136); c.bezierCurveTo(28, 100, 32, 24, 100, 24); }, lit(c, body, 24, 150));
    for (const [x, y, r] of [[142, 58, 9], [150, 82, 5], [124, 42, 5]]) fillOval(c, x, y, r, r, belly);
    shine(c, 62, 56, 13);
    face(c, 98, { closed, r: 14, gap: 25, mouth: 'smile' });
  },
  squidlet(c, [body, belly, dark], closed) {
    for (const s of [-1, 1]) blob(c, () => { c.moveTo(100 + s * 22, 44); c.quadraticCurveTo(100 + s * 82, 34, 100 + s * 60, 96); c.lineTo(100 + s * 34, 84); }, dark, 6);
    for (const x of [58, 79, 100, 121, 142]) blob(c, () => { c.moveTo(x - 10, 138); c.lineTo(x - 11, 172); c.quadraticCurveTo(x, 194, x + 11, 172); c.lineTo(x + 10, 138); }, x === 100 || x === 58 || x === 142 ? body : dark, 6);
    blob(c, () => { c.moveTo(100, 10); c.bezierCurveTo(130, 30, 162, 84, 154, 132); c.quadraticCurveTo(100, 166, 46, 132); c.bezierCurveTo(38, 84, 70, 30, 100, 10); }, lit(c, body, 14, 160));
    fillOval(c, 100, 44, 9, 12, belly); fillOval(c, 84, 62, 5, 6, belly); fillOval(c, 118, 64, 6, 7, belly);
    face(c, 106, { closed, r: 15, gap: 25, mouth: 'open' });
  },
  boomba(c, [body, belly, spark], closed) {
    c.beginPath(); c.moveTo(118, 48); c.bezierCurveTo(120, 18, 146, 34, 156, 18); c.strokeStyle = INK; c.lineWidth = 13; c.lineCap = 'round'; c.stroke(); c.strokeStyle = '#e9d3a8'; c.lineWidth = 6; c.stroke();
    blob(c, () => { for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, r = i % 2 ? 9 : 20; c.lineTo(160 + Math.cos(a) * r, 18 + Math.sin(a) * r * 0.9); } }, spark, 4);
    fillOval(c, 160, 18, 6, 6, '#fff6c9');
    feet(c, spark, 30);
    blob(c, () => oval(c, 100, 116, 68, 66), lit(c, body, 50, 182));
    blob(c, () => { c.moveTo(92, 44); c.lineTo(134, 54); c.lineTo(130, 68); c.lineTo(88, 58); }, belly, 6);
    shine(c, 62, 82, 15);
    for (const s of [-1, 1]) { fillOval(c, 100 + s * 24, 114, 19, 21, '#fff'); }
    face(c, 114, { closed, r: 12, gap: 24, mouth: 'fang' });
    c.strokeStyle = INK; c.lineWidth = 7; c.beginPath(); c.moveTo(60, 88); c.lineTo(88, 98); c.moveTo(140, 88); c.lineTo(112, 98); c.stroke();
  },
  fluffnik(c, [body, belly, pink], closed) {
    for (const s of [-1, 1]) {
      blob(c, () => oval(c, 100 + s * 27, 44, 17, 40, s * 0.16), body);
      fillOval(c, 100 + s * 27, 48, 8, 27, pink, s * 0.16);
    }
    blob(c, () => oval(c, 158, 156, 18, 17), belly, 6);
    feet(c, belly, 28);
    blob(c, () => {
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, b = ((i + 0.5) / 14) * Math.PI * 2, d = ((i + 1) / 14) * Math.PI * 2; if (!i) c.moveTo(100 + Math.cos(a) * 60, 128 + Math.sin(a) * 52); c.quadraticCurveTo(100 + Math.cos(b) * 72, 128 + Math.sin(b) * 63, 100 + Math.cos(d) * 60, 128 + Math.sin(d) * 52); }
    }, lit(c, body, 70, 186));
    fillOval(c, 100, 154, 30, 20, belly);
    face(c, 116, { closed, mouth: 'cat' });
    fillOval(c, 100, 123, 6, 4.5, pink);
  },
  crinkle(c, [body, belly, crest], closed) {
    c.beginPath(); for (let a = 0; a < 9.4; a += 0.2) { const r = 27 - a * 2.3; c.lineTo(160 + Math.cos(a + 2.2) * r, 142 + Math.sin(a + 2.2) * r); }
    c.strokeStyle = INK; c.lineWidth = 19; c.lineCap = 'round'; c.stroke(); c.strokeStyle = body; c.lineWidth = 10; c.stroke();
    for (let i = 0; i < 5; i++) blob(c, () => { const a = -2.35 + i * 0.4, x = 96 + Math.cos(a) * 56, y = 96 + Math.sin(a) * 52; c.moveTo(x - 12, y + 9); c.lineTo(x + Math.cos(a) * 25, y + Math.sin(a) * 25); c.lineTo(x + 13, y + 7); }, crest, 6);
    feet(c, crest, 24);
    blob(c, () => { c.moveTo(94, 44); c.bezierCurveTo(152, 42, 158, 100, 148, 132); c.bezierCurveTo(144, 184, 56, 184, 48, 132); c.bezierCurveTo(34, 98, 42, 46, 94, 44); }, lit(c, body, 44, 182));
    fillOval(c, 98, 154, 32, 22, belly);
    for (const y of [146, 156, 166]) { c.beginPath(); c.moveTo(76, y); c.quadraticCurveTo(98, y + 5, 120, y); c.strokeStyle = body + '99'; c.lineWidth = 3; c.stroke(); }
    for (const s of [-1, 1]) blob(c, () => oval(c, 96 + s * 28, 96, 23, 23), crest, 5);
    for (const s of [-1, 1]) fillOval(c, 96 + s * 28, 96, 17, 17, '#fff');
    face(c, 97, { closed, r: 10, gap: 26, x: 96, mouth: 'smile' });
  },
  plonker(c, [body, belly, dark], closed) {
    for (const s of [-1, 1]) blob(c, () => oval(c, 100 + s * 54, 158, 27, 24), dark, 6);
    for (const s of [-1, 1]) blob(c, () => oval(c, 100 + s * 34, 182, 21, 8), body, 6);
    blob(c, () => { c.moveTo(100, 74); c.bezierCurveTo(174, 72, 178, 180, 100, 182); c.bezierCurveTo(22, 180, 26, 72, 100, 74); }, lit(c, body, 70, 182));
    for (const s of [-1, 1]) blob(c, () => oval(c, 100 + s * 34, 68, 25, 25), body, 7);
    fillOval(c, 100, 92, 50, 20, body);
    for (const s of [-1, 1]) {
      fillOval(c, 100 + s * 34, 68, 18, 18, closed ? body : '#fff');
      if (closed) { c.beginPath(); c.arc(100 + s * 34, 66, 12, 0.2, 2.9); c.strokeStyle = INK; c.lineWidth = 5; c.stroke(); }
      else { fillOval(c, 100 + s * 32, 70, 11, 12, INK); fillOval(c, 96 + s * 32, 65, 4.5, 5, '#fff'); }
      fillOval(c, 100 + s * 48, 116, 10, 7, 'rgba(255,90,120,.4)');
    }
    fillOval(c, 100, 156, 44, 22, belly);
    c.beginPath(); c.moveTo(58, 110); c.quadraticCurveTo(100, 142, 142, 110); c.strokeStyle = INK; c.lineWidth = 5.5; c.lineCap = 'round'; c.stroke();
    for (const [x, y] of [[132, 90], [144, 100], [60, 96]]) fillOval(c, x, y, 5, 4, dark + '88');
  },
  zazzle(c, [body, belly, dark], closed) {
    blob(c, () => {
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5, b = a + Math.PI / 5;
        const [x, y] = [100 + Math.cos(a) * 92, 106 + Math.sin(a) * 90];
        const [ix, iy] = [100 + Math.cos(b) * 52, 106 + Math.sin(b) * 51];
        if (!i) c.moveTo(100 + Math.cos(a - Math.PI / 5) * 52, 106 + Math.sin(a - Math.PI / 5) * 51);
        c.quadraticCurveTo(x, y, x + Math.cos(b) * 3, y + Math.sin(b) * 3);
        c.quadraticCurveTo(x, y, ix, iy);
      }
    }, lit(c, body, 20, 186), 9);
    fillOval(c, 100, 142, 28, 16, belly);
    shine(c, 84, 60, 9);
    face(c, 106, { closed, r: 14, mouth: 'open' });
    for (const [x, y, r] of [[172, 40, 10], [28, 52, 7], [164, 176, 6]]) {
      blob(c, () => { c.moveTo(x, y - r); c.quadraticCurveTo(x, y, x + r, y); c.quadraticCurveTo(x, y, x, y + r); c.quadraticCurveTo(x, y, x - r, y); c.quadraticCurveTo(x, y, x, y - r); }, dark, 2);
    }
  },
};

export function drawCreature(canvas: HTMLCanvasElement, preset: string, variant: number, closed = false) {
  const c = canvas.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.scale(canvas.width / 200, canvas.height / 200);
  const s = speciesOf(preset);
  ART[s.id](c, s.skins[variant] ?? s.skins[0], closed);
}
