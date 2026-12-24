import * as THREE from 'three';
import { deflateSync } from 'zlib';
import type { Tri } from './glb';

/**
 * A small software renderer: z-buffer, sunlight, a shadow on the grass. It gives the model eyes and
 * makes the preview images, without a browser or a GPU.
 */
export type Side = 'front' | 'back' | 'top';
const ANGLES: Record<Side, [azimuth: number, height: number]> = { front: [-0.62, 0.42], back: [Math.PI - 0.62, 0.42], top: [0, 1.35] };
const OVER = 2; // rendered larger and scaled down, for smooth edges

export function render(tris: Tri[], side: Side = 'front', size = 560): Buffer {
  const N = size * OVER;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const t of tris) for (let i = 0; i < t.pos.length; i += 3) box.expandByPoint(v.set(t.pos[i], t.pos[i + 1], t.pos[i + 2]));
  if (box.isEmpty()) box.set(new THREE.Vector3(-8, 0, -8), new THREE.Vector3(8, 6, 8));
  box.min.clamp(new THREE.Vector3(-60, -5, -60), new THREE.Vector3(60, 100, 60));
  box.max.clamp(new THREE.Vector3(-60, 1, -60), new THREE.Vector3(60, 100, 60));
  const mid = box.getCenter(new THREE.Vector3());
  const [az, el] = ANGLES[side];
  // Visitors arrive from +z, so that is the front
  const eye = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
  const up = new THREE.Vector3().crossVectors(eye, right);
  let reach = 4;
  for (let i = 0; i < 8; i++) {
    v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(mid);
    reach = Math.max(reach, Math.abs(v.dot(right)), Math.abs(v.dot(up)));
  }
  const k = N / 2 / (reach * 1.06);
  const sun = new THREE.Vector3(-0.45, 0.78, 0.5).normalize();
  const depth = new Float32Array(N * N).fill(-Infinity);
  const rgb = new Float32Array(N * N * 3);

  // Shadow map on the ground, seen from the sun
  const G = 420;
  const span = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) + box.max.y * 1.4 + 4;
  const shade = new Uint8Array(G * G);
  const cell = (x: number, y: number, z: number): [number, number] => {
    const t = Math.max(0, y) / sun.y;
    return [((x - sun.x * t - mid.x) / span + 0.5) * G, ((z - sun.z * t - mid.z) / span + 0.5) * G];
  };
  const fill = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, W: number, H: number, put: (x: number, y: number, u: number, w: number) => void) => {
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-6) return;
    const [x0, x1] = [Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) + 0.5))];
    const [y0, y1] = [Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), Math.min(H - 1, Math.floor(Math.max(ay, by, cy) + 0.5))];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area;
      const w = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
      if (u >= -1e-4 && w >= -1e-4 && u + w <= 1.0001) put(x, y, u, w);
    }
  };

  const each = (t: Tri, f: (i: number, j: number, l: number) => void) => {
    const n = t.index ? t.index.length : t.pos.length / 3;
    for (let i = 0; i + 2 < n; i += 3) f((t.index ? t.index[i] : i) * 3, (t.index ? t.index[i + 1] : i + 1) * 3, (t.index ? t.index[i + 2] : i + 2) * 3);
  };
  for (const t of tris) if (t.alpha > 0.5) each(t, (a, b, c) => {
    const [p, q, r] = [a, b, c].map((i) => cell(t.pos[i], t.pos[i + 1], t.pos[i + 2]));
    fill(p[0], p[1], q[0], q[1], r[0], r[1], G, G, (x, y) => { shade[y * G + x] = 1; });
  });
  const ground = [146, 200, 98];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const [sx, sy] = [(x - N / 2) / k, (N / 2 - y) / k];
    // Where this pixel's line of sight meets the ground
    const px = mid.x + right.x * sx + up.x * sy, py = mid.y + up.y * sy, pz = mid.z + right.z * sx + up.z * sy;
    const t = py / eye.y;
    const [gx, gz] = [px - eye.x * t, pz - eye.z * t];
    const i = y * N + x;
    if (Math.abs(gx) <= 32 && Math.abs(gz) <= 32) {
      depth[i] = -t - 0.02;
      const [cx, cz] = cell(gx, 0, gz).map(Math.floor);
      const s = cx >= 0 && cz >= 0 && cx < G && cz < G && shade[cz * G + cx] ? 0.7 : 1;
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = ground[c] * s;
    } else for (let c = 0; c < 3; c++) rgb[i * 3 + c] = [196, 228, 238][c] + (y / N) * [30, 12, 4][c];
  }
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
  // Clear things last, over what is behind them
  for (const t of [...tris].sort((a, b) => b.alpha - a.alpha)) each(t, (a, b, c) => {
    const P = t.pos;
    n.crossVectors(e1.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]), e2.set(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2])).normalize();
    if (n.dot(eye) < 0) { if (t.alpha < 1) return; n.negate(); }
    const l = t.glow ? 1.05 : 0.52 + 0.55 * Math.max(0, n.dot(sun)) + 0.1 * n.y;
    const s = [a, b, c].map((i) => { v.set(P[i], P[i + 1], P[i + 2]).sub(mid); return [N / 2 + v.dot(right) * k, N / 2 - v.dot(up) * k, v.dot(eye)]; });
    fill(s[0][0], s[0][1], s[1][0], s[1][1], s[2][0], s[2][1], N, N, (x, y, u, w) => {
      const z = s[0][2] * u + s[1][2] * w + s[2][2] * (1 - u - w);
      const i = y * N + x;
      if (z <= depth[i]) return;
      if (t.alpha === 1) depth[i] = z;
      for (let q = 0; q < 3; q++) rgb[i * 3 + q] = rgb[i * 3 + q] * (1 - t.alpha) + t.color[q] * l * t.alpha;
    });
  });
  const out = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let c = 0; c < 3; c++) {
    let sum = 0;
    for (let j = 0; j < OVER; j++) for (let i = 0; i < OVER; i++) sum += Math.min(255, rgb[((y * OVER + j) * N + x * OVER + i) * 3 + c]);
    out[(y * size + x) * 3 + c] = sum / OVER ** 2;
  }
  return png(out, size, size);
}

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function png(rgb: Uint8Array, w: number, h: number): Buffer {
  const chunk = (type: string, body: Buffer) => {
    const data = Buffer.concat([Buffer.from(type), body]);
    let crc = 0xffffffff;
    for (const b of data) crc = CRC[(crc ^ b) & 255] ^ (crc >>> 8);
    const out = Buffer.alloc(data.length + 8);
    out.writeUInt32BE(body.length, 0);
    data.copy(out, 4);
    out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, data.length + 4);
    return out;
  };
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
