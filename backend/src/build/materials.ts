/** Surfaces a design can use. A colour can be given too; the rest follows from the name. */
export type Pattern = 'none' | 'brick' | 'stone' | 'wood' | 'shingle' | 'tile' | 'grass' | 'sand' | 'leaf' | 'fabric' | 'bark' | 'rock' | 'water';
export interface Surface { color: number; rough: number; metal: number; pattern: Pattern; alpha?: number; glow?: number }

const S = (color: number, rough = 0.85, metal = 0, pattern: Pattern = 'none', more: Partial<Surface> = {}): Surface => ({ color, rough, metal, pattern, ...more });
export const SURFACES: Record<string, Surface> = {
  matte: S(0xe8e4da), satin: S(0xe8e4da, 0.45), gloss: S(0xe8e4da, 0.12), plastic: S(0xe85d4a, 0.3),
  metal: S(0xc4c8d0, 0.32, 1), gold: S(0xffc653, 0.24, 1), copper: S(0xd98256, 0.32, 1), bronze: S(0x9c7440, 0.4, 1), iron: S(0x4d5160, 0.55, 0.9), chrome: S(0xe6ebf2, 0.05, 1),
  glass: S(0xbfe6f2, 0.06, 0, 'none', { alpha: 0.32 }), crystal: S(0xb9a4ff, 0.05, 0.1, 'none', { alpha: 0.72, glow: 0.12 }), water: S(0x2f9fc0, 0.06, 0, 'water', { alpha: 0.82 }), ice: S(0xbfe7f7, 0.12, 0, 'none', { alpha: 0.8 }),
  light: S(0xffd58a, 0.6, 0, 'none', { glow: 1 }), neon: S(0x4fe3ff, 0.5, 0, 'none', { glow: 1 }), lava: S(0xff6a2b, 0.9, 0, 'rock', { glow: 0.9 }),
  wood: S(0xb98756, 0.75, 0, 'wood'), oak: S(0xc89a62, 0.72, 0, 'wood'), dark_wood: S(0x6f4a35, 0.75, 0, 'wood'), birch: S(0xe9d8b0, 0.7, 0, 'wood'), bark: S(0x7d5a41, 0.95, 0, 'bark'), thatch: S(0xd8b45c, 1, 0, 'fabric'),
  brick: S(0xb65f4a, 0.9, 0, 'brick'), stone: S(0xa9a7ae, 0.92, 0, 'stone'), dark_stone: S(0x5b5d6b, 0.9, 0, 'stone'), rock: S(0x8f8b92, 0.95, 0, 'rock'), marble: S(0xf4f1ec, 0.28), concrete: S(0xbab9b6, 0.95, 0, 'sand'), plaster: S(0xf4e9d6, 0.95, 0, 'sand'), clay: S(0xcf7f58, 0.85, 0, 'sand'),
  roof_tile: S(0xc4503f, 0.75, 0, 'shingle'), slate: S(0x4f5b73, 0.6, 0, 'shingle'), floor_tile: S(0xe7dcc8, 0.35, 0, 'tile'), paving: S(0xc9bba0, 0.92, 0, 'tile'),
  grass: S(0x7fb94e, 1, 0, 'grass'), dirt: S(0x8f6748, 1, 0, 'sand'), sand: S(0xf0dba4, 1, 0, 'sand'), snow: S(0xf7fbff, 0.8), leaves: S(0x5aa84c, 0.95, 0, 'leaf'), blossom: S(0xf6a6c2, 0.95, 0, 'leaf'),
  fabric: S(0xd9534f, 1, 0, 'fabric'), leather: S(0x8a5437, 0.6, 0, 'fabric'), skin: S(0xf0bf98, 0.7), scales: S(0x3f9f6b, 0.45, 0, 'shingle'), fur: S(0xc78f5a, 1, 0, 'grass'),
};

const NAMED: Record<string, number> = { red: 0xd8433f, orange: 0xf28b30, yellow: 0xf9cc3d, green: 0x4a9d4c, teal: 0x25a097, blue: 0x3e6fd0, navy: 0x25356b, sky: 0x7cc6f0, purple: 0x8450c4, pink: 0xf490b8, brown: 0x7f5539, black: 0x24242f, gray: 0x84868f, grey: 0x84868f, white: 0xf8f6f1, cream: 0xf6e8c8 };
export function toColor(v: unknown): number | null {
  if (typeof v === 'number' && v >= 0 && v <= 0xffffff) return Math.floor(v);
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase();
  if (/^#?[0-9a-f]{6}$/.test(s)) return parseInt(s.replace('#', ''), 16);
  if (/^#[0-9a-f]{3}$/.test(s)) return parseInt(s.slice(1).replace(/./g, '$&$&'), 16);
  return NAMED[s] ?? null;
}

/** "oak", "roof_tile #3355aa", "#ff8800" or { surface, color }. */
export function surfaceOf(spec: unknown, note: (s: string) => void, fallback = 'matte'): Surface {
  if (spec && typeof spec === 'object') {
    const o = spec as Record<string, unknown>;
    return surfaceOf([o.surface ?? o.finish ?? '', o.color ?? ''].join(' '), note, fallback);
  }
  let base = SURFACES[fallback];
  let color: number | null = null;
  for (const word of String(spec ?? fallback).trim().split(/\s+/).slice(0, 3)) {
    if (!word) continue;
    const c = toColor(word);
    if (Object.hasOwn(SURFACES, word.toLowerCase())) base = SURFACES[word.toLowerCase()];
    else if (c !== null) color = c;
    else note(`There is no material called "${word.slice(0, 30)}"; ${fallback} was used`);
  }
  return color === null ? base : { ...base, color };
}
