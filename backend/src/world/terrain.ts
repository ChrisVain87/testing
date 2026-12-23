import { createNoise2D, type NoiseFunction2D } from 'simplex-noise';

export const CHUNK = 64;
export const SEA = 100;

/** Order matters: the index travels over the wire and is mirrored in frontend/src/world/biomes.ts */
export const TERRAIN = [
  'water', 'beach', 'grass', 'forest', 'mountain', 'desert', 'snow',
  'swamp', 'lava', 'crystal', 'candy', 'neon', 'void', 'blossom',
] as const;
export type Terrain = (typeof TERRAIN)[number];
export const isTerrain = (v: unknown): v is Terrain => TERRAIN.includes(v as Terrain);

/** Pathfinding cost per tile; higher is slower */
export const COST: Record<Terrain, number> = {
  water: 7, beach: 1.1, grass: 1, forest: 1.4, mountain: 3.2, desert: 1.3, snow: 1.6,
  swamp: 2, lava: 8, crystal: 1.3, candy: 1, neon: 1, void: 1.5, blossom: 1,
};

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mod = (n: number, m: number) => ((n % m) + m) % m;
export const chunkOf = (n: number) => Math.floor(n / CHUNK);

export class TerrainGenerator {
  private readonly elevation: NoiseFunction2D;
  private readonly detail: NoiseFunction2D;
  private readonly heat: NoiseFunction2D;
  private readonly wet: NoiseFunction2D;
  private readonly magic: NoiseFunction2D;

  constructor(seed: number) {
    const layer = (n: number) => createNoise2D(mulberry32(seed + n * 7919));
    this.elevation = layer(1);
    this.detail = layer(2);
    this.heat = layer(3);
    this.wet = layer(4);
    this.magic = layer(5);
  }

  sample(x: number, y: number): { type: Terrain; height: number } {
    // Bend the coordinates a little so coasts meander instead of looking like blobs
    const wx = x + this.detail(x / 70, y / 70) * 14;
    const wy = y + this.detail(y / 70 + 40, x / 70) * 14;
    let e =
      this.elevation(wx / 210, wy / 210) * 0.62 +
      this.elevation(wx / 85 + 50, wy / 85) * 0.28 +
      this.detail(x / 26, y / 26) * 0.12;
    // Everyone starts near the origin, so make sure there is a continent there
    e += 0.34 * Math.exp(-(x * x + y * y) / (130 * 130));
    const height = Math.round(Math.min(255, Math.max(0, 118 + e * 118)));

    const heat = this.heat(x / 260, y / 260) + this.detail(x / 40, y / 40) * 0.12;
    const wet = this.wet(x / 170, y / 170) + this.detail(y / 40, x / 40) * 0.12;
    const magic = this.magic(x / 120, y / 120);

    let type: Terrain;
    if (height < SEA) type = 'water';
    else if (height > 212) type = heat > 0.35 ? 'lava' : 'snow';
    else if (height > 192) type = 'mountain';
    else if (heat < -0.52) type = 'snow';
    else if (height < SEA + 5) type = 'beach';
    else if (magic > 0.76) type = 'crystal';
    else if (magic < -0.72) type = 'blossom';
    else if (heat > 0.4 && wet < 0.05) type = 'desert';
    else if (wet > 0.52 && height < 138) type = 'swamp';
    else if (wet > 0.08) type = 'forest';
    else type = 'grass';
    return { type, height };
  }
}
