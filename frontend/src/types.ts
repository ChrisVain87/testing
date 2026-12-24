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

export interface User { id: string; username: string; email: string; hasCreature: boolean; adult: boolean }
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
export interface ChunkPayload extends TileBatch { types: string; heights: string; structures: StructureInfo[]; plot: PlotInfo | null }
export interface TopBiome {
  id: string; name: string; base: string; color: number; description: string; tileCount: number;
  creature: { name: string; preset: string; colorVariant: number; posX: number; posY: number };
}

/** What the owner did to a part by hand: moved, turned (degrees), scaled, recoloured */
export interface Placement { p?: number[]; r?: number[]; s?: number[]; c?: string }
export interface AssetInfo { id: string; name: string; size: number[]; triangles: number }
export interface PlotInfo {
  id: string; slug: string; title: string; cx: number; cy: number; ground: number; version: number; triangles: number;
  creatureId: string; owner: string; color: number; wild: boolean;
  likes: number; remixes: number; remixable: boolean; credit: Credit | null; updated: number;
  medals: [number, number, number];
}
export interface Credit { plotId: string; slug: string; title: string; owner: string }
export interface Entry {
  id: string; title: string; mine: boolean; stars: number | null;
  /** Only once the contest is over */
  score?: number | null; votes?: number; rank?: number | null; owner?: string; preset?: string; colorVariant?: number; plot?: string | null;
}
export interface Contest {
  id: string; number: number; theme: string; brief: string; stage: 'building' | 'voting' | 'finished';
  buildUntil: string; voteUntil: string; count: number; mine: { id: string; title: string } | null; entries: Entry[];
}
export interface PastContest { id: string; number: number; theme: string; finishedAt: string; winners: { id: string; title: string; rank: number; owner: string }[] }
export type ShowdownPhase = 'lobby' | 'build' | 'finish' | 'reveal' | 'vote' | 'result';
export interface ShowdownEntry { id: string; title: string; orders: string[]; mine: boolean; maker?: string; best?: number; funny?: number; points?: number }
export interface Showdown {
  code: string; phase: ShowdownPhase; left: number | null; round: number; minutes: number; wish: string | null; theme: string; twist: string; host: boolean; seats: number; ordersPerRound: number;
  members: { id: string; name: string; preset: string; colorVariant: number; builds: boolean; host: boolean; me: boolean; points: number; instinct: boolean; state: '' | 'watching' | 'working' | 'thinking' | 'done' }[];
  mine: { id: string; title: string; version: number; orders: string[]; busy: boolean; note: string | null; done: boolean } | null;
  entries: ShowdownEntry[]; at: number; total: number; ballot: { best: string | null; funny: string | null } | null; result: { best: string[]; funny: string[] } | null;
  /** Added here on arrival: when the phase ends, by our own clock */
  ends: number | null;
}
export interface BuildMessage { id: string; role: 'you' | 'builder'; text: string; tokensIn: number; tokensOut: number; createdAt: string }
export interface Estimate { tokensIn: number; tokensOut: [number, number]; dollars: [number, number] | null }
export interface CrewView { agents: { id: string; role: string; state: 'waiting' | 'working' | 'done' | 'failed'; parts: string[] }[]; calls: number; most: number; score: number | null; picture: string | null }
export interface CrewRun {
  id: string; request: string; title: string | null; ended: string | null; first: number | null; score: number | null; verdict: string | null; calls: number; tokensIn: number; tokensOut: number; createdAt: string;
  steps?: { id: string; n: number; agent: string; role: string; tool: string; text: string; ok: boolean; score: number | null; tokensIn: number; tokensOut: number; ms: number }[];
}
export interface BuildView {
  plot: PlotInfo; busy: boolean; canUndo: boolean; parts: string[]; messages: BuildMessage[]; assets: AssetInfo[]; added?: string; estimates: Estimate[] | null; crewEstimate: Estimate | null; crew: CrewView | null;
}
