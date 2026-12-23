export interface CreatureView {
  id: string; name: string; preset: string; colorVariant: number; color: number; level: number;
  isWild: boolean; x: number; y: number; activity: string;
  tilesOwned: number; structuresBuilt: number; biomesInvented: number; allies: number;
}

export interface Action {
  type: string; say?: string; done?: boolean;
  structure?: string; name?: string; terrain?: string; direction?: string; resource?: string; intent?: string;
}

export interface Plan { summary: string; goal: string; mood: string; actions: Action[]; source: string; createdAt: string }

export interface Vitals {
  x: number; y: number; level: number; activity: string;
  health: number; energy: number; food: number; materials: number;
  maxHealth: number; maxEnergy: number; maxFood: number; maxMaterials: number;
  experience: number; experienceToNext: number;
  tilesOwned: number; structuresBuilt: number; biomesInvented: number; allies: number;
  plan: Plan | null; step: number; improvising: boolean;
}

export interface Me extends CreatureView, Omit<Vitals, keyof CreatureView> {
  systemPrompt: string; provider: string; model: string | null; planError: string | null;
  promptCooldownEndsAt: string | null;
}

export interface User { id: string; username: string; email: string; hasCreature: boolean }
export interface WorldEvent { type: string; creatureId: string; text: string; x: number; y: number; createdAt: string }
export interface Memory { id: string; content: string; category: string; importance: number; createdAt: string }

export interface TileOverride { i: number; t: number | null; b: string | null; o: string | null }
export interface OwnerInfo { id: string; name: string; color: number }
export interface BiomeInfo { id: string; name: string; base: string; color: number }
export interface StructureInfo { id: string; type: string; name: string | null; x: number; y: number; ownerId: string }
export interface TileBatch {
  cx: number; cy: number; tiles: TileOverride[];
  owners: Record<string, OwnerInfo>; biomes: Record<string, BiomeInfo>;
}
export interface ChunkPayload extends TileBatch { types: string; heights: string; structures: StructureInfo[] }
export interface TopBiome {
  id: string; name: string; base: string; color: number; description: string; tileCount: number;
  creature: { name: string; preset: string; colorVariant: number; posX: number; posY: number };
}
