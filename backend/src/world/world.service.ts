import { Injectable, OnModuleInit } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrismaService } from '../database/prisma.service';
import { CHUNK, COST, SEA, TERRAIN, Terrain, TerrainGenerator, chunkOf, mod } from './terrain';

export interface TileOverride {
  /** Index inside the chunk: y * 64 + x */
  i: number;
  t: number | null;
  /** Invented biome id */
  b: string | null;
  o: string | null;
}
export interface OwnerInfo { id: string; name: string; color: number }
export interface BiomeInfo { id: string; name: string; base: Terrain; color: number }
export interface StructureInfo { id: string; type: string; name: string | null; x: number; y: number; ownerId: string }

interface Chunk {
  cx: number;
  cy: number;
  types: Uint8Array;
  heights: Uint8Array;
  overrides: Map<number, TileOverride>;
  structures: StructureInfo[];
}

export interface PaintTile { x: number; y: number }

const MAX_CACHED = 1500;

/**
 * Owns the map. The procedural base is deterministic; only differences live in Postgres.
 * Loaded chunks stay in memory and are written through, so reads never touch the database twice.
 */
@Injectable()
export class WorldService implements OnModuleInit {
  private generator!: TerrainGenerator;
  private readonly chunks = new Map<string, Promise<Chunk>>();
  private readonly ready = new Map<string, Chunk>();
  readonly owners = new Map<string, OwnerInfo>();
  readonly biomes = new Map<string, BiomeInfo>();

  constructor(private readonly prisma: PrismaService, private readonly events: EventEmitter2) {}

  async onModuleInit() {
    const world = await this.prisma.world.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1, seed: Math.floor(Math.random() * 2 ** 31) },
    });
    this.generator = new TerrainGenerator(world.seed);
    for (const b of await this.prisma.biome.findMany()) {
      this.biomes.set(b.id, { id: b.id, name: b.name, base: b.base as Terrain, color: b.color });
    }
  }

  private load(cx: number, cy: number): Promise<Chunk> {
    const key = `${cx},${cy}`;
    const hit = this.chunks.get(key);
    if (hit) {
      // Refresh recency for the LRU
      this.chunks.delete(key);
      this.chunks.set(key, hit);
      return hit;
    }
    const pending = this.generate(cx, cy);
    this.chunks.set(key, pending);
    pending.then((c) => this.chunks.get(key) === pending && this.ready.set(key, c), () => this.chunks.delete(key));
    while (this.chunks.size > MAX_CACHED) {
      const oldest = this.chunks.keys().next().value as string;
      this.chunks.delete(oldest);
      this.ready.delete(oldest);
    }
    return pending;
  }

  private async generate(cx: number, cy: number): Promise<Chunk> {
    const [tiles, structures] = await Promise.all([
      this.prisma.tile.findMany({ where: { chunkX: cx, chunkY: cy } }),
      this.prisma.structure.findMany({ where: { chunkX: cx, chunkY: cy } }),
    ]);
    const types = new Uint8Array(CHUNK * CHUNK);
    const heights = new Uint8Array(CHUNK * CHUNK);
    for (let y = 0; y < CHUNK; y++) {
      for (let x = 0; x < CHUNK; x++) {
        const s = this.generator.sample(cx * CHUNK + x, cy * CHUNK + y);
        types[y * CHUNK + x] = TERRAIN.indexOf(s.type);
        heights[y * CHUNK + x] = s.height;
      }
    }
    const overrides = new Map<number, TileOverride>();
    for (const t of tiles) {
      const i = mod(t.y, CHUNK) * CHUNK + mod(t.x, CHUNK);
      overrides.set(i, { i, t: t.type ? TERRAIN.indexOf(t.type as Terrain) : null, b: t.biomeId, o: t.ownerId });
    }
    return {
      cx, cy, types, heights, overrides,
      structures: structures.map(({ id, type, name, x, y, ownerId }) => ({ id, type, name, x, y, ownerId })),
    };
  }

  /** Compact wire format: two base64 byte planes plus the sparse overrides. */
  async getChunk(cx: number, cy: number) {
    const c = await this.load(cx, cy);
    return {
      cx, cy,
      types: Buffer.from(c.types).toString('base64'),
      heights: Buffer.from(c.heights).toString('base64'),
      ...this.describe([...c.overrides.values()], c.structures),
      structures: c.structures,
    };
  }

  private describe(tiles: TileOverride[], structures: StructureInfo[] = []) {
    const owners: Record<string, OwnerInfo> = {};
    const biomes: Record<string, BiomeInfo> = {};
    for (const id of [...tiles.map((t) => t.o), ...structures.map((s) => s.ownerId)]) {
      const o = id && this.owners.get(id);
      if (o) owners[o.id] = o;
    }
    for (const t of tiles) {
      const b = t.b && this.biomes.get(t.b);
      if (b) biomes[b.id] = b;
    }
    return { tiles, owners, biomes };
  }

  async terrainAt(x: number, y: number): Promise<Terrain> {
    const c = await this.load(chunkOf(x), chunkOf(y));
    return this.typeIn(c, x, y);
  }

  private typeIn(c: Chunk, x: number, y: number): Terrain {
    const i = mod(y, CHUNK) * CHUNK + mod(x, CHUNK);
    return TERRAIN[c.overrides.get(i)?.t ?? c.types[i]];
  }

  async ownerAt(x: number, y: number): Promise<string | null> {
    const c = await this.load(chunkOf(x), chunkOf(y));
    return c.overrides.get(mod(y, CHUNK) * CHUNK + mod(x, CHUNK))?.o ?? null;
  }

  async structureAt(x: number, y: number) {
    const c = await this.load(chunkOf(x), chunkOf(y));
    return c.structures.find((s) => s.x === x && s.y === y);
  }

  /** Make sure an area is in memory, then return a synchronous movement-cost lookup for it. */
  async costField(x0: number, y0: number, x1: number, y1: number) {
    const jobs: Promise<Chunk>[] = [];
    for (let cy = chunkOf(y0); cy <= chunkOf(y1); cy++)
      for (let cx = chunkOf(x0); cx <= chunkOf(x1); cx++) jobs.push(this.load(cx, cy));
    const map = new Map((await Promise.all(jobs)).map((c) => [`${c.cx},${c.cy}`, c]));
    return (x: number, y: number) => {
      const c = map.get(`${chunkOf(x)},${chunkOf(y)}`);
      if (!c) return Infinity;
      if (c.structures.some((s) => s.x === x && s.y === y && s.type === 'bridge')) return 1;
      return COST[this.typeIn(c, x, y)];
    };
  }

  /** Cached-only lookup for the hot tick path. */
  peek(x: number, y: number): Terrain | null {
    const c = this.ready.get(`${chunkOf(x)},${chunkOf(y)}`);
    return c ? this.typeIn(c, x, y) : null;
  }

  /**
   * Claim and optionally repaint tiles. Tiles that belong to someone else are skipped.
   * Returns how many tiles are newly owned and how many were repainted.
   */
  async paint(creatureId: string, tiles: PaintTile[], look?: { type: Terrain; biomeId?: string }) {
    const byChunk = new Map<string, PaintTile[]>();
    for (const t of tiles) {
      const key = `${chunkOf(t.x)},${chunkOf(t.y)}`;
      if (!byChunk.has(key)) byChunk.set(key, []);
      byChunk.get(key)!.push(t);
    }
    let claimed = 0;
    let painted = 0;
    for (const group of byChunk.values()) {
      const cx = chunkOf(group[0].x);
      const cy = chunkOf(group[0].y);
      const c = await this.load(cx, cy);
      const changed: TileOverride[] = [];
      const rows: { x: number; y: number; type: string | null; biomeId: string | null }[] = [];
      for (const { x, y } of group) {
        const i = mod(y, CHUNK) * CHUNK + mod(x, CHUNK);
        const old = c.overrides.get(i);
        if (old?.o && old.o !== creatureId) continue;
        // Open sea can't be owned, only turned into something else
        if (!look && TERRAIN[old?.t ?? c.types[i]] === 'water') continue;
        if (!look && old?.o === creatureId) continue;
        const next: TileOverride = {
          i, o: creatureId,
          t: look ? TERRAIN.indexOf(look.type) : old?.t ?? null,
          b: look ? look.biomeId ?? null : old?.b ?? null,
        };
        if (old?.o !== creatureId) claimed++;
        if (look) painted++;
        c.overrides.set(i, next);
        changed.push(next);
        rows.push({ x, y, type: next.t === null ? null : TERRAIN[next.t], biomeId: next.b });
      }
      if (!changed.length) continue;
      await this.prisma.$executeRaw`
        INSERT INTO "Tile" ("x","y","chunkX","chunkY","type","biomeId","ownerId")
        SELECT u.x, u.y, ${cx}::int, ${cy}::int, u.type, u.biome, ${creatureId}
        FROM unnest(${rows.map((r) => r.x)}::int[], ${rows.map((r) => r.y)}::int[],
                    ${rows.map((r) => r.type)}::text[], ${rows.map((r) => r.biomeId)}::text[]) AS u(x, y, type, biome)
        ON CONFLICT ("x","y") DO UPDATE
          SET "type" = EXCLUDED."type", "biomeId" = EXCLUDED."biomeId", "ownerId" = EXCLUDED."ownerId"`;
      this.events.emit('world.tiles', { cx, cy, ...this.describe(changed) });
    }
    return { claimed, painted };
  }

  async build(ownerId: string, type: string, name: string | null, x: number, y: number) {
    const c = await this.load(chunkOf(x), chunkOf(y));
    const row = await this.prisma.structure.create({
      data: { type, name, x, y, chunkX: c.cx, chunkY: c.cy, ownerId },
    });
    const info: StructureInfo = { id: row.id, type, name, x, y, ownerId };
    c.structures.push(info);
    this.events.emit('world.structure', { cx: c.cx, cy: c.cy, structure: info, owner: this.owners.get(ownerId) });
    return info;
  }

  /** Every invention gets a name of its own: "Fog", then "Fog 2". */
  async inventBiome(creatureId: string, idea: { name: string; base: Terrain; color: number; description: string }) {
    const taken = new Set([...this.biomes.values()].map((b) => b.name.toLowerCase()));
    let name = idea.name;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${idea.name} ${n}`;
    const data = { ...idea, name };
    const row = await this.prisma.biome.create({ data: { ...data, creatureId } });
    const info: BiomeInfo = { id: row.id, name: data.name, base: data.base, color: data.color };
    this.biomes.set(row.id, info);
    return info;
  }

  /** Nearest dry tile, searched outwards in rings. */
  async findLand(x: number, y: number, reach = 80) {
    for (let r = 0; r <= reach; r += 2) {
      for (let k = 0; k < Math.max(1, r * 2); k++) {
        const a = (k / Math.max(1, r * 2)) * Math.PI * 2;
        const px = Math.round(x + Math.cos(a) * r);
        const py = Math.round(y + Math.sin(a) * r);
        const { height, type } = this.generator.sample(px, py);
        if (height > SEA + 5 && type !== 'lava' && !(await this.ownerAt(px, py))) return { x: px, y: py };
      }
    }
    return { x, y };
  }

  topBiomes(limit: number) {
    return this.prisma.biome.findMany({
      orderBy: [{ tileCount: 'desc' }, { createdAt: 'desc' }],
      take: limit,
      include: { creature: { select: { name: true, preset: true, colorVariant: true, posX: true, posY: true } } },
    });
  }
}
