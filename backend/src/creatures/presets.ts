interface Preset { maxHealth?: number; maxEnergy?: number; maxFood?: number; maxMaterials?: number; speed?: number }

/** Keep in step with frontend/src/creatures/species.ts */
export const PRESETS: Record<string, Preset> = {
  blobbo: { maxHealth: 120, speed: 1.1 },
  fuzzling: { maxHealth: 150, speed: 0.85 },
  snorkle: { maxEnergy: 120, speed: 1.2 },
  zipplet: { maxHealth: 80, speed: 1.6 },
  gloomp: { maxFood: 150, maxMaterials: 130 },
  wobblo: { maxMaterials: 180, speed: 0.95 },
  squidlet: { maxEnergy: 150, speed: 1.05 },
  boomba: { maxHealth: 170, speed: 0.85 },
  fluffnik: { maxFood: 120, speed: 1.25 },
  crinkle: { maxEnergy: 170 },
  plonker: { maxFood: 140, maxMaterials: 120 },
  zazzle: { maxHealth: 115, maxEnergy: 120, speed: 1.1 },
};

/** Territory colours, one per colour variant and spread per player. */
export const TERRITORY = [
  0xff6b5e, 0xffa62b, 0xffd23f, 0x8ac926, 0x2ec4b6, 0x4fc3f7, 0x5c7cfa, 0x9775fa, 0xf06292, 0xe0563f,
];
