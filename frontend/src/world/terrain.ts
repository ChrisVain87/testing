export const CHUNK = 64;
export const SEA = 100;
export const mod = (n: number, m: number) => ((n % m) + m) % m;
export const chunkOf = (n: number) => Math.floor(n / CHUNK);

interface Info { id: string; name: string; color: number; kind: number }

/**
 * The index is the wire format; mirrors backend/src/world/terrain.ts.
 * `kind` selects the surface treatment in the terrain shader.
 */
export const TERRAIN: Info[] = [
  { id: 'water', name: 'Open water', color: 0x35bfd0, kind: 0 },
  { id: 'beach', name: 'Beach', color: 0xf6e2ac, kind: 1 },
  { id: 'grass', name: 'Meadow', color: 0x9bd765, kind: 2 },
  { id: 'forest', name: 'Forest', color: 0x5fb45c, kind: 2 },
  { id: 'mountain', name: 'Mountains', color: 0xa79fb3, kind: 3 },
  { id: 'desert', name: 'Desert', color: 0xf3c67c, kind: 1 },
  { id: 'snow', name: 'Snowfield', color: 0xf0f7ff, kind: 4 },
  { id: 'swamp', name: 'Swamp', color: 0x7da364, kind: 5 },
  { id: 'lava', name: 'Lava field', color: 0x57303c, kind: 6 },
  { id: 'crystal', name: 'Crystal plains', color: 0xc0b8f8, kind: 7 },
  { id: 'candy', name: 'Candy land', color: 0xffbad8, kind: 8 },
  { id: 'neon', name: 'Neon grid', color: 0x32277a, kind: 9 },
  { id: 'void', name: 'The void', color: 0x2a1d50, kind: 10 },
  { id: 'blossom', name: 'Blossom grove', color: 0xf9c4d6, kind: 2 },
];

export const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** 0 = midnight, 0.5 = noon. Everyone shares the same sky; a day lasts 16 minutes. */
export const timeOfDay = () => ((Date.now() / 960_000) + 0.35) % 1;

/** Light colour for the ground and everything standing on it. */
export function daylight(t = timeOfDay()): { rgb: [number, number, number]; night: number } {
  const keys: [number, number, number, number][] = [
    [0, 0.56, 0.62, 0.94], [0.1, 0.58, 0.64, 0.94], [0.18, 1.0, 0.84, 0.78], [0.26, 1, 1, 0.98],
    [0.76, 1, 1, 0.97], [0.84, 1.04, 0.82, 0.66], [0.92, 0.62, 0.64, 0.94], [1, 0.56, 0.62, 0.94],
  ];
  const k = keys.findIndex((key) => key[0] >= t) || 1;
  const [a, b] = [keys[k - 1], keys[k]];
  const f = (t - a[0]) / (b[0] - a[0]);
  const mix = (i: number) => a[i] + (b[i] - a[i]) * f;
  const rgb: [number, number, number] = [mix(1), mix(2), mix(3)];
  return { rgb, night: Math.min(1, Math.max(0, (0.95 - rgb[1]) / 0.33)) };
}
