import { api } from '../net/api';
import { socket } from '../net/socket';
import type { BiomeInfo, ChunkPayload, OwnerInfo, PlotInfo, StructureInfo, TileBatch, TileOverride } from '../types';
import { CHUNK, SEA, TERRAIN, chunkOf, mod } from './terrain';

export interface Chunk {
  cx: number; cy: number;
  types: Uint8Array; heights: Uint8Array;
  overrides: Map<number, TileOverride>;
  structures: StructureInfo[];
  plot: PlotInfo | null;
}
interface Box { x0: number; y0: number; x1: number; y1: number }

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const keyOf = (cx: number, cy: number) => `${cx},${cy}`;

/** The part of the world this browser knows about, kept current while it is on screen. */
export class ChunkStore {
  readonly chunks = new Map<string, Chunk>();
  readonly owners = new Map<string, OwnerInfo>();
  readonly biomes = new Map<string, BiomeInfo>();
  private readonly stale = new Set<string>();
  private readonly loading = new Set<string>();
  private box: Box | null = null;
  private retryAt = 0;

  onChunk: (c: Chunk) => void = () => {};
  onTiles: (c: Chunk, changed: TileOverride[]) => void = () => {};
  onStructure: (c: Chunk, s: StructureInfo) => void = () => {};
  onPlot: (c: Chunk) => void = () => {};

  constructor() {
    socket.on('tiles', this.applyTiles);
    socket.on('structure', this.applyStructure);
    socket.on('plot', this.applyPlot);
    socket.on('connect', this.resync);
  }

  destroy() {
    socket.off('tiles', this.applyTiles);
    socket.off('structure', this.applyStructure);
    socket.off('plot', this.applyPlot);
    socket.off('connect', this.resync);
  }

  private resync = () => {
    for (const k of this.chunks.keys()) this.stale.add(k);
    if (this.box) socket.emit('view', this.box);
  };

  /** Call every frame with the visible chunk range. */
  look(box: Box) {
    const b = this.box;
    if (!b || b.x0 !== box.x0 || b.y0 !== box.y0 || b.x1 !== box.x1 || b.y1 !== box.y1) {
      this.box = box;
      // We stop hearing about chunks that leave the view, so refetch them on return
      for (const [k, c] of this.chunks) {
        if (c.cx < box.x0 || c.cx > box.x1 || c.cy < box.y0 || c.cy > box.y1) this.stale.add(k);
      }
      if (socket.connected) socket.emit('view', box);
    }
    if (performance.now() < this.retryAt) return;
    const want: { cx: number; cy: number; d: number }[] = [];
    for (let cy = box.y0; cy <= box.y1; cy++) {
      for (let cx = box.x0; cx <= box.x1; cx++) {
        const k = keyOf(cx, cy);
        if ((this.chunks.has(k) && !this.stale.has(k)) || this.loading.has(k)) continue;
        want.push({ cx, cy, d: Math.hypot(cx - (box.x0 + box.x1) / 2, cy - (box.y0 + box.y1) / 2) });
      }
    }
    want.sort((p, q) => p.d - q.d);
    for (let i = 0; i < want.length && this.loading.size < 36; i += 9) void this.fetch(want.slice(i, i + 9));
  }

  private async fetch(list: { cx: number; cy: number }[]) {
    const keys = list.map((c) => keyOf(c.cx, c.cy));
    for (const k of keys) {
      this.loading.add(k);
      this.stale.delete(k); // an update that arrives while loading marks it stale again
    }
    try {
      for (const p of await api.chunks(list.flatMap((c) => [c.cx, c.cy]))) this.accept(p);
    } catch {
      this.retryAt = performance.now() + 2500;
      for (const k of keys) this.stale.add(k);
    } finally {
      for (const k of keys) this.loading.delete(k);
    }
  }

  private learn(p: Pick<TileBatch, 'owners' | 'biomes'>) {
    for (const o of Object.values(p.owners)) this.owners.set(o.id, o);
    for (const b of Object.values(p.biomes)) this.biomes.set(b.id, b);
  }

  private accept(p: ChunkPayload) {
    this.learn(p);
    const chunk: Chunk = {
      cx: p.cx, cy: p.cy, types: bytes(p.types), heights: bytes(p.heights),
      overrides: new Map(p.tiles.map((t) => [t.i, t])), structures: p.structures, plot: p.plot,
    };
    const k = keyOf(p.cx, p.cy);
    this.chunks.delete(k);
    this.chunks.set(k, chunk);
    while (this.chunks.size > 400) this.chunks.delete(this.chunks.keys().next().value as string);
    this.onChunk(chunk);
  }

  private applyTiles = (p: TileBatch) => {
    this.learn(p);
    const k = keyOf(p.cx, p.cy);
    if (this.loading.has(k)) this.stale.add(k);
    const c = this.chunks.get(k);
    if (!c) return;
    for (const t of p.tiles) c.overrides.set(t.i, t);
    this.onTiles(c, p.tiles);
  };

  private applyStructure = (p: { cx: number; cy: number; structure: StructureInfo; owner?: OwnerInfo }) => {
    if (p.owner) this.owners.set(p.owner.id, p.owner);
    const k = keyOf(p.cx, p.cy);
    if (this.loading.has(k)) this.stale.add(k);
    const c = this.chunks.get(k);
    if (!c || c.structures.some((s) => s.id === p.structure.id)) return;
    c.structures.push(p.structure);
    this.onStructure(c, p.structure);
  };

  private applyPlot = (p: { plot: PlotInfo; opened: boolean }) => {
    const k = keyOf(p.plot.cx, p.plot.cy);
    // Opening a plot clears and levels the ground, so the whole chunk has to come again
    if (p.opened || this.loading.has(k)) this.stale.add(k);
    const c = this.chunks.get(k);
    if (!c || p.opened) return;
    c.plot = p.plot;
    this.onPlot(c);
  };

  ownerAt(x: number, y: number): string | null {
    return this.chunks.get(keyOf(chunkOf(x), chunkOf(y)))?.overrides.get(mod(y, CHUNK) * CHUNK + mod(x, CHUNK))?.o ?? null;
  }

  tile(x: number, y: number): { chunk: Chunk; i: number } | null {
    const chunk = this.chunks.get(keyOf(chunkOf(x), chunkOf(y)));
    return chunk ? { chunk, i: mod(y, CHUNK) * CHUNK + mod(x, CHUNK) } : null;
  }

  static typeOf = (c: Chunk, i: number) => c.overrides.get(i)?.t ?? c.types[i];

  /** Reclaimed land rises above the sea and dug-out water sinks below it. */
  static heightOf(c: Chunk, i: number): number {
    const h = c.heights[i];
    const t = c.overrides.get(i)?.t;
    if (t === undefined || t === null) return h;
    return t === 0 ? Math.min(h, SEA - 14) : Math.max(h, SEA + 7);
  }

  colorOf(c: Chunk, i: number): number {
    const b = c.overrides.get(i)?.b;
    return (b && this.biomes.get(b)?.color) || TERRAIN[ChunkStore.typeOf(c, i)].color;
  }

  describe(x: number, y: number) {
    const c = this.chunks.get(keyOf(chunkOf(x), chunkOf(y)));
    if (!c) return null;
    const i = mod(y, CHUNK) * CHUNK + mod(x, CHUNK);
    const o = c.overrides.get(i);
    const biome = o?.b ? this.biomes.get(o.b) : undefined;
    const structure = c.structures.find((s) => Math.abs(s.x - x) <= 1 && y <= s.y + 0.5 && y >= s.y - 1);
    return {
      name: biome?.name ?? TERRAIN[ChunkStore.typeOf(c, i)].name,
      color: this.colorOf(c, i),
      invented: !!biome,
      owner: o?.o ? this.owners.get(o.o) : undefined,
      structure,
    };
  }
}
