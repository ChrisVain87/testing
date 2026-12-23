import * as THREE from 'three';
import { ChunkStore, type Chunk } from './chunks';
import { CHUNK, SEA, TERRAIN, chunkOf, mod } from './terrain';

/** Units per tile on a building site, and tiles between its edge and the edge of the chunk */
export const UNIT = 0.75;
export const INSET = 8;
export const SURFACE = 0;

/** Terrain height (0-255) in tiles; the sea surface is 0. */
export const heightOf = (h: number) => (h >= SEA ? 0.35 + (h - SEA) / 6.5 : -0.35 + Math.max(-5, (h - SEA) / 8));
export const inPlot = (mx: number, my: number) => mx >= INSET && my >= INSET && mx < CHUNK - INSET && my < CHUNK - INSET;

function tileHeight(store: ChunkStore, x: number, y: number): number | null {
  const c = store.chunks.get(`${chunkOf(x)},${chunkOf(y)}`);
  if (!c) return null;
  const mx = mod(x, CHUNK), my = mod(y, CHUNK);
  const natural = heightOf(ChunkStore.heightOf(c, my * CHUNK + mx));
  if (!c.plot) return natural;
  // Ease the land around a building site towards its level, so it lies in the hills like a clearing
  const away = Math.max(0, INSET - Math.min(mx, my, CHUNK - 1 - mx, CHUNK - 1 - my));
  const f = THREE.MathUtils.smoothstep(away, 1, INSET + 0.5);
  return heightOf(c.plot.ground) * (1 - f) + natural * f;
}
/** Height where four tiles meet */
function corner(store: ChunkStore, x: number, y: number): number | null {
  let sum = 0;
  let n = 0;
  for (let j = -1; j < 1; j++) for (let i = -1; i < 1; i++) { const h = tileHeight(store, x + i, y + j); if (h !== null) { sum += h; n++; } }
  return n ? sum / n : null;
}
/** Ground height anywhere, matching the drawn surface */
export function groundAt(store: ChunkStore, x: number, y: number): number | null {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
  const h = [corner(store, i, j), corner(store, i + 1, j), corner(store, i, j + 1), corner(store, i + 1, j + 1)];
  if (h.some((k) => k === null)) return h.find((k) => k !== null) ?? null;
  return (h[0]! * (1 - u) + h[1]! * u) * (1 - v) + (h[2]! * (1 - u) + h[3]! * u) * v;
}

export function meshChunk(store: ChunkStore, c: Chunk) {
  const N = CHUNK + 1;
  const [ox, oy] = [c.cx * CHUNK, c.cy * CHUNK];
  const S = CHUNK + 3;
  const H = new Float32Array(S * S);
  for (let y = -1; y <= CHUNK + 1; y++) for (let x = -1; x <= CHUNK + 1; x++) {
    // Beyond what is loaded, the ground just continues; it is redone when the neighbour arrives
    H[(y + 1) * S + x + 1] = corner(store, ox + x, oy + y) ?? corner(store, ox + Math.min(CHUNK, Math.max(0, x)), oy + Math.min(CHUNK, Math.max(0, y))) ?? 0;
  }
  const h = (x: number, y: number) => H[(y + 1) * S + x + 1];

  // Colour per tile first, with a border where somebody's land ends
  const T = CHUNK + 2;
  const tone = new Float32Array(T * T * 3);
  const col = new THREE.Color();
  const mix = new THREE.Color();
  for (let y = -1; y <= CHUNK; y++) for (let x = -1; x <= CHUNK; x++) {
    const tile = store.tile(ox + x, oy + y) ?? store.tile(ox + Math.min(CHUNK - 1, Math.max(0, x)), oy + Math.min(CHUNK - 1, Math.max(0, y)))!;
    const height = tileHeight(store, ox + x, oy + y) ?? 1;
    if (height < 0) col.set(0xe3cf9a).lerp(mix.set(0x3f7f8c), Math.min(0.8, -height * 0.2));
    else {
      // Sea bed raised to meet a building site is a beach
      if (TERRAIN[ChunkStore.typeOf(tile.chunk, tile.i)].id === 'water') col.set(0xf0dcae); else col.set(store.colorOf(tile.chunk, tile.i));
      const owner = tile.chunk.overrides.get(tile.i)?.o;
      const who = owner && store.owners.get(owner);
      if (who) {
        const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => store.ownerAt(ox + x + a, oy + y + b) !== owner);
        col.lerp(mix.set(who.color), edge ? 0.62 : 0.1);
      }
    }
    tone.set([col.r, col.g, col.b], ((y + 1) * T + x + 1) * 3);
  }
  const pos = new Float32Array(N * N * 3);
  const nor = new Float32Array(N * N * 3);
  const color = new Float32Array(N * N * 3);
  const v = new THREE.Vector3();
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 3;
    pos.set([x, h(x, y), y], i);
    v.set(h(x - 1, y) - h(x + 1, y), 2, h(x, y - 1) - h(x, y + 1)).normalize();
    nor.set([v.x, v.y, v.z], i);
    for (let k = 0; k < 3; k++) color[i + k] = (tone[(y * T + x) * 3 + k] + tone[(y * T + x + 1) * 3 + k] + tone[((y + 1) * T + x) * 3 + k] + tone[((y + 1) * T + x + 1) * 3 + k]) / 4;
  }
  const index: number[] = [];
  const wet: number[] = [];
  for (let y = 0; y < CHUNK; y++) for (let x = 0; x < CHUNK; x++) {
    const a = y * N + x;
    // Split along the shorter diagonal, so ridges run smoothly
    if (Math.abs(h(x, y) - h(x + 1, y + 1)) < Math.abs(h(x + 1, y) - h(x, y + 1))) index.push(a, a + N, a + N + 1, a, a + N + 1, a + 1);
    else index.push(a, a + N, a + 1, a + 1, a + N, a + N + 1);
    if (Math.min(h(x, y), h(x + 1, y), h(x, y + 1), h(x + 1, y + 1)) < SURFACE) wet.push(a, a + N, a + 1, a + 1, a + N, a + N + 1);
  }
  const land = new THREE.BufferGeometry();
  land.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  land.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  land.setAttribute('color', new THREE.BufferAttribute(color, 3));
  land.setIndex(index);
  land.computeBoundingSphere();
  if (!wet.length) return { land, sea: null };
  const sea = new THREE.BufferGeometry();
  const flat = pos.slice();
  const depth = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) { depth[i] = SURFACE - pos[i * 3 + 1]; flat[i * 3 + 1] = SURFACE; }
  sea.setAttribute('position', new THREE.BufferAttribute(flat, 3));
  sea.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
  sea.setIndex(wet);
  sea.computeBoundingSphere();
  return { land, sea };
}

/** What grows where: [model, chance per tile, size] */
export const FLORA: Record<string, [string, number, number][]> = {
  beach: [['palm', 0.007, 1], ['rock', 0.006, 0.8]],
  grass: [['flower', 0.05, 1], ['birch', 0.007, 1], ['oak2', 0.004, 1], ['bush', 0.011, 1], ['rock', 0.004, 1]],
  forest: [['oak', 0.026, 1], ['oak2', 0.02, 1], ['pine', 0.036, 1], ['bush', 0.02, 1], ['mushroom', 0.008, 1]],
  mountain: [['rock', 0.035, 2.2], ['pine', 0.008, 0.85]],
  desert: [['cactus', 0.011, 1], ['rock', 0.008, 1.1]],
  snow: [['firsnow', 0.024, 1], ['rock', 0.005, 1.1]],
  swamp: [['reeds', 0.05, 1], ['mushroom', 0.016, 1.6], ['bush', 0.014, 1]],
  lava: [['vent', 0.013, 1], ['rock', 0.02, 1.5]],
  crystal: [['crystals', 0.026, 1]],
  candy: [['lolly', 0.018, 1], ['cane', 0.02, 1]],
  neon: [['pylon', 0.02, 1]],
  void: [['orb', 0.018, 1]],
  blossom: [['cherry', 0.04, 1], ['flower', 0.07, 1]],
};
export { TERRAIN };
