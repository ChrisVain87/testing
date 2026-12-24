import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Plot } from '@prisma/client';
import { Queue } from 'bullmq';
import { randomBytes } from 'crypto';
import * as THREE from 'three';
import { gzipSync } from 'zlib';
import { isClean, label } from '../common/text';
import { PrismaService } from '../database/prisma.service';
import { SimulationService } from '../simulation/simulation.service';
import { Credit, plotInfo, PlotInfo, WorldService } from '../world/world.service';
import { AssetInfo, estimate, estimateCrew, Place, Placement } from './design';
import { BadFile, readGlb, Tri, writeGlb } from './glb';
import { toColor } from './materials';
import { SHELF } from './models';
import { render, Side } from './picture';
import { build, mapModels, Part, Parts } from './shapes';
import { PALETTES, TEMPLATES } from './templates';

/** The crew at work, as the owner sees it */
export interface CrewView { agents: { id: string; role: string; state: string; parts: string[] }[]; calls: number; most: number; score: number | null; picture: string | null }

const KEEP_VERSIONS = 40;
const KEEP_RUNS = 12;
const MAX_PARTS = 120;
export const MAX_ASSETS = 30;
export const MAX_FILE = 16 * 1024 * 1024;

const pivotOf = (p: Part) => {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const m of p.meshes) for (let i = 0; i < m.pos.length; i += 3) box.expandByPoint(v.set(m.pos[i], m.pos[i + 1], m.pos[i + 2]));
  for (const m of p.models) box.expandByPoint(v.setFromMatrixPosition(m.matrix));
  return box.isEmpty() ? new THREE.Vector3() : new THREE.Vector3((box.min.x + box.max.x) / 2, box.min.y, (box.min.z + box.max.z) / 2);
};
/** Same order as in the browser: scale, turn and move around the middle of the part's base. */
const handMatrix = (pivot: THREE.Vector3, h: Placement = {}) => {
  const [p, r, s] = [h.p ?? [0, 0, 0], h.r ?? [0, 0, 0], h.s ?? [1, 1, 1]];
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(r.map(THREE.MathUtils.degToRad) as [number, number, number]), 'YXZ'));
  return new THREE.Matrix4().compose(new THREE.Vector3(...(p as [number, number, number])).add(pivot), q, new THREE.Vector3(...(s as [number, number, number]))).multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
};

@Injectable()
export class BuildService implements OnApplicationBootstrap {
  /** Plots with a running job, and whether the owner asked it to stop */
  readonly busy = new Map<string, { stop: boolean; crew?: CrewView }>();
  private readonly thumbs = new Map<string, { version: number; png: Buffer }>();
  /** Writes to one plot happen one after another */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly world: WorldService,
    private readonly sim: SimulationService,
    @InjectQueue('builds') private readonly jobs: Queue,
  ) {}

  /** Some wild creatures get a finished creation, so there is something to visit on day one. */
  async onApplicationBootstrap() {
    // Jobs do not survive a restart: they would run twice against the player's key
    await this.jobs.obliterate({ force: true });
    if (await this.prisma.plot.count({ where: { creature: { isWild: true } } })) return;
    const wild = await this.prisma.creature.findMany({ where: { isWild: true }, take: TEMPLATES.length, orderBy: { createdAt: 'asc' } });
    const palettes = Object.values(PALETTES);
    for (const [i, c] of wild.entries()) {
      const plot = await this.open(c.id, { x: c.homeX, y: c.homeY }, TEMPLATES[i].title);
      await this.write(plot, { parts: TEMPLATES[i].make(palettes[i % palettes.length]) });
    }
  }

  exclusive<T>(plotId: string, work: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(plotId) ?? Promise.resolve()).catch(() => {}).then(work);
    this.queues.set(plotId, next);
    void next.catch(() => {}).finally(() => { if (this.queues.get(plotId) === next) this.queues.delete(plotId); });
    return next;
  }

  private infoOf = (p: { chunkX: number; chunkY: number }): PlotInfo => this.world.plots.get(`${p.chunkX},${p.chunkY}`)!;

  private async open(creatureId: string, near: { x: number; y: number }, title: string): Promise<Plot> {
    for (let tries = 0; ; tries++) {
      const site = await this.world.findPlotSite(near.x, near.y).catch((e) => { throw new ConflictException(e.message); });
      try {
        const plot = await this.prisma.plot.create({
          data: { creatureId, title, slug: randomBytes(6).toString('base64url'), chunkX: site.cx, chunkY: site.cy, ground: site.ground, shape: gzipSync(writeGlb([])) },
          include: { creature: true },
        });
        await this.world.openPlot(plotInfo(plot));
        return plot;
      } catch (e) {
        // Two players can pick the same spot at the same moment, or one can click twice
        if ((e as Prisma.PrismaClientKnownRequestError).code !== 'P2002' || tries > 4) throw e;
        const mine = await this.prisma.plot.findUnique({ where: { creatureId } });
        if (mine) return mine;
      }
    }
  }

  async mine(ownerId: string): Promise<Plot> {
    const c = await this.prisma.creature.findUnique({ where: { ownerId }, include: { plot: true } });
    if (!c) throw new NotFoundException('Hatch a creature first');
    return c.plot ?? this.open(c.id, { x: c.posX, y: c.posY }, `${c.name}'s place`);
  }

  assets = (creatureId: string): Promise<(AssetInfo & { triangles: number })[]> =>
    this.prisma.asset.findMany({ where: { creatureId }, select: { id: true, name: true, size: true, triangles: true }, orderBy: { createdAt: 'desc' } });

  async view(ownerId: string) {
    const p = await this.mine(ownerId);
    const [messages, versions, creature, assets] = await Promise.all([
      this.prisma.buildMessage.findMany({ where: { plotId: p.id }, orderBy: { createdAt: 'desc' }, take: 40 }),
      this.prisma.plotVersion.count({ where: { plotId: p.id } }),
      this.prisma.creature.findUniqueOrThrow({ where: { id: p.creatureId } }),
      this.assets(p.creatureId),
    ]);
    const chars = JSON.stringify(p.parts).length;
    return {
      plot: this.infoOf(p), busy: this.busy.has(p.id), crew: this.busy.get(p.id)?.crew ?? null, canUndo: versions > 0, parts: Object.keys(p.parts as object), messages: messages.reverse(), assets,
      estimates: creature.llmProvider === 'instinct' ? null : [0, 1, 2].map((r) => estimate(creature.llmModel, chars, r)),
      crewEstimate: creature.llmProvider === 'instinct' ? null : estimateCrew(creature.llmModel, chars),
    };
  }

  /** Save new content, model it, and tell everyone who can see the plot. */
  async write(p: Plot, next: { parts?: Parts; place?: Place; title?: string; credit?: Credit | null }) {
    const parts = next.parts ?? (p.parts as unknown as Parts);
    const place = Object.fromEntries(Object.entries(next.place ?? (p.place as unknown as Place)).filter(([k]) => Object.hasOwn(parts, k)));
    const made = next.parts ? build(parts) : null;
    const saved = await this.prisma.plot.update({
      where: { id: p.id },
      data: {
        place: place as unknown as Prisma.InputJsonObject, title: next.title ?? p.title, version: { increment: 1 },
        ...(next.credit !== undefined && { credit: (next.credit as unknown as Prisma.InputJsonObject) ?? Prisma.DbNull }),
        ...(made && { parts: parts as unknown as Prisma.InputJsonObject, shape: gzipSync(writeGlb(made.parts)), // Uploaded files count too, so a site with only those is not taken for empty
          triangles: made.triangles + made.parts.reduce((n, q) => n + q.models.length, 0), shapeVersion: { increment: 1 } }),
      },
    });
    this.world.updatePlot(this.infoOf(saved), { title: saved.title, version: saved.version, triangles: saved.triangles, credit: saved.credit as unknown as Credit | null, updated: Date.now() });
    return { plot: saved, notes: made?.notes ?? [] };
  }

  async snapshot(p: Plot) {
    await this.prisma.plotVersion.create({ data: { plotId: p.id, title: p.title, parts: p.parts as object, place: p.place as object, credit: (p.credit as object) ?? Prisma.DbNull } });
    const old = await this.prisma.plotVersion.findMany({ where: { plotId: p.id }, orderBy: { createdAt: 'desc' }, skip: KEEP_VERSIONS, select: { id: true } });
    if (old.length) await this.prisma.plotVersion.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  }

  /** Change the current state by hand. Every step can be undone. */
  private async change(ownerId: string, edit: (parts: Parts, place: Place) => { parts?: Parts; place?: Place; credit?: null }) {
    const { id } = await this.mine(ownerId);
    await this.exclusive(id, async () => {
      const p = await this.prisma.plot.findUniqueOrThrow({ where: { id } });
      const next = edit({ ...(p.parts as unknown as Parts) }, { ...(p.place as unknown as Place) });
      await this.snapshot(p);
      await this.write(p, next);
    });
    return this.view(ownerId);
  }

  async request(ownerId: string, text: string, reviews: number, crew = false) {
    if (!isClean(text)) throw new BadRequestException('Please keep it friendly');
    const p = await this.mine(ownerId);
    if (this.busy.has(p.id)) throw new ConflictException('Your builder is still working on the last request');
    if (crew && !(await this.prisma.creature.count({ where: { id: p.creatureId, llmProvider: { not: 'instinct' } } }))) throw new BadRequestException('A crew needs a real AI model. Connect one in Settings');
    if (this.busy.has(p.id)) throw new ConflictException('Your builder is still working on the last request');
    this.busy.set(p.id, { stop: false });
    try {
      await this.prisma.buildMessage.create({ data: { plotId: p.id, role: 'you', text } });
      await this.jobs.add('build', { plotId: p.id, text, reviews, crew }, { attempts: 1, removeOnComplete: true, removeOnFail: true });
    } catch (e) {
      this.busy.delete(p.id);
      throw e;
    }
    this.sim.work(p.creatureId, { cx: p.chunkX, cy: p.chunkY }, p.title);
    return this.view(ownerId);
  }

  async stop(ownerId: string) {
    const job = this.busy.get((await this.mine(ownerId)).id);
    if (job) job.stop = true;
  }

  // ── The crew's log ────────────────────────────────────────

  async runs(ownerId: string) {
    const p = await this.mine(ownerId);
    return this.prisma.agentRun.findMany({ where: { plotId: p.id, finishedAt: { not: null } }, orderBy: { createdAt: 'desc' }, take: KEEP_RUNS });
  }
  async run(ownerId: string, id: string) {
    const p = await this.mine(ownerId);
    const run = await this.prisma.agentRun.findFirst({ where: { id, plotId: p.id }, include: { steps: { orderBy: { n: 'asc' }, select: { id: true, n: true, agent: true, role: true, tool: true, text: true, ok: true, score: true, tokensIn: true, tokensOut: true, ms: true } } } });
    if (!run) throw new NotFoundException('That run is no longer kept');
    return run;
  }
  async stepPicture(id: string) {
    const s = await this.prisma.agentStep.findUnique({ where: { id }, select: { picture: true } });
    if (!s?.picture) throw new NotFoundException('There is no picture here');
    return s.picture;
  }
  async forgetRuns(plotId: string) {
    const old = await this.prisma.agentRun.findMany({ where: { plotId }, orderBy: { createdAt: 'desc' }, skip: KEEP_RUNS, select: { id: true } });
    if (old.length) await this.prisma.agentRun.deleteMany({ where: { id: { in: old.map((r) => r.id) } } });
  }

  // ── By hand ───────────────────────────────────────────────

  arrange(ownerId: string, part: string, h: Placement) {
    const trio = (v: unknown, d: number, max: number) => (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? v.map((n) => Math.round(Math.max(-max, Math.min(max, n)) * 1000) / 1000) : [d, d, d]);
    const s = trio(h.s, 1, 40).map((n) => (Math.abs(n) < 0.02 ? 0.02 : n));
    const c = h.c === undefined ? null : toColor(h.c);
    const clean: Placement = { p: trio(h.p, 0, 100), r: trio(h.r, 0, 100_000).map((n) => n % 360), s, ...(c !== null && { c: `#${c.toString(16).padStart(6, '0')}` }) };
    return this.change(ownerId, (parts, place) => {
      if (!Object.hasOwn(parts, part)) throw new NotFoundException('That part is gone');
      return { place: { ...place, [part]: clean } };
    });
  }

  private free(parts: Parts, wish: string) {
    if (Object.keys(parts).length >= MAX_PARTS) throw new BadRequestException('This creation has as many parts as it can hold');
    const base = wish.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/_\d+$/, '').slice(0, 26) || 'part';
    let name = base;
    for (let n = 2; Object.hasOwn(parts, name); n++) name = `${base}_${n}`;
    return name;
  }

  async add(ownerId: string, what: { shelf?: string; asset?: string }) {
    let ops: Parts[string];
    let wish: string;
    if (what.asset) {
      const { creatureId } = await this.mine(ownerId);
      const a = await this.prisma.asset.findFirst({ where: { id: what.asset, creatureId }, select: { id: true, name: true } });
      if (!a) throw new NotFoundException('That file is gone');
      [ops, wish] = [[{ op: 'model', id: a.id }], a.name];
    } else if (what.shelf && Object.hasOwn(SHELF, what.shelf)) [ops, wish] = [SHELF[what.shelf], what.shelf];
    else throw new BadRequestException('Choose something to add');
    let name = '';
    const view = await this.change(ownerId, (parts) => ({ parts: { ...parts, [(name = this.free(parts, wish))]: ops } }));
    return { ...view, added: name };
  }

  async duplicate(ownerId: string, part: string) {
    let name = '';
    const view = await this.change(ownerId, (parts, place) => {
      if (!Object.hasOwn(parts, part)) throw new NotFoundException('That part is gone');
      name = this.free(parts, part);
      const h = place[part] ?? {};
      const p = h.p ?? [0, 0, 0];
      return { parts: { ...parts, [name]: parts[part] }, place: { ...place, [name]: { ...h, p: [p[0] + 4, p[1], p[2] + 4] } } };
    });
    return { ...view, added: name };
  }

  remove = (ownerId: string, part: string) => this.change(ownerId, (parts, place) => { delete parts[part]; delete place[part]; return { parts, place }; });
  clear = async (ownerId: string) => {
    if (this.busy.has((await this.mine(ownerId)).id)) throw new ConflictException('Wait until your builder is finished');
    return this.change(ownerId, () => ({ parts: {}, place: {}, credit: null }));
  };

  async undo(ownerId: string) {
    const { id } = await this.mine(ownerId);
    if (this.busy.has(id)) throw new ConflictException('Wait until your builder is finished');
    await this.exclusive(id, async () => {
      const last = await this.prisma.plotVersion.findFirst({ where: { plotId: id }, orderBy: { createdAt: 'desc' } });
      if (!last) throw new BadRequestException('There is nothing to undo');
      const p = await this.prisma.plot.findUniqueOrThrow({ where: { id } });
      // Moving a part back does not need new geometry
      const same = JSON.stringify(last.parts) === JSON.stringify(p.parts);
      await this.write(p, { ...(!same && { parts: last.parts as unknown as Parts }), place: last.place as unknown as Place, title: last.title, credit: last.credit as unknown as Credit | null });
      await this.prisma.plotVersion.delete({ where: { id: last.id } });
    });
    return this.view(ownerId);
  }

  async rename(ownerId: string, value: string) {
    const title = label(value, 40, '');
    if (!title) throw new BadRequestException('Please choose another name');
    const p = await this.mine(ownerId);
    await this.prisma.plot.update({ where: { id: p.id }, data: { title } });
    this.world.updatePlot(this.infoOf(p), { title });
    return this.view(ownerId);
  }

  // ── Hearts and remixes ────────────────────────────────────

  async like(userId: string, plotId: string, on: boolean) {
    const info = this.world.plotById(plotId);
    if (!info) throw new NotFoundException('This creation no longer exists');
    const own = await this.prisma.plot.count({ where: { id: plotId, creature: { ownerId: userId } } });
    if (own) throw new BadRequestException('Lovely, but you cannot give your own work a heart');
    if (on) await this.prisma.plotLike.createMany({ data: { userId, plotId }, skipDuplicates: true });
    else await this.prisma.plotLike.deleteMany({ where: { userId, plotId } });
    this.world.updatePlot(info, { likes: await this.prisma.plotLike.count({ where: { plotId } }) });
    return { likes: info.likes, liked: on };
  }
  likedBy = async (userId: string) => (await this.prisma.plotLike.findMany({ where: { userId }, select: { plotId: true } })).map((l) => l.plotId);

  /** Copy somebody's creation to your own site, with credit. What stood there can be brought back with undo. */
  async remix(ownerId: string, sourceId: string) {
    const mine = await this.mine(ownerId);
    const from = this.world.plotById(sourceId);
    const source = await this.prisma.plot.findUnique({ where: { id: sourceId } });
    if (!from || !source) throw new NotFoundException('This creation no longer exists');
    if (source.id === mine.id) throw new BadRequestException('This is already yours');
    if (!source.remixable) throw new ForbiddenException('The maker prefers to keep this one to themselves');
    if (!Object.keys(source.parts as object).length) throw new BadRequestException('There is nothing here to remix yet');
    if (this.busy.has(mine.id)) throw new ConflictException('Wait until your builder is finished');

    // Files come along as your own copies, so they keep working whatever the maker does later
    const wanted = new Set<string>();
    mapModels(source.parts as unknown as Parts, (id) => { wanted.add(id); return id; });
    const files = await this.prisma.asset.findMany({ where: { id: { in: [...wanted] } } });
    const have = await this.prisma.asset.findMany({ where: { creatureId: mine.creatureId }, select: { id: true, name: true, bytes: true, triangles: true } });
    const ids = new Map<string, string>();
    const missing = files.filter((f) => {
      const same = have.find((h) => h.name === f.name && h.bytes === f.bytes && h.triangles === f.triangles);
      if (same) ids.set(f.id, same.id);
      return !same;
    });
    if (have.length + missing.length > MAX_ASSETS) throw new BadRequestException(`This uses ${missing.length} files and you can keep ${MAX_ASSETS}. Remove some of yours first`);
    for (const f of missing) {
      const { id } = await this.prisma.asset.create({ data: { creatureId: mine.creatureId, name: f.name, data: f.data, bytes: f.bytes, triangles: f.triangles, size: f.size }, select: { id: true } });
      ids.set(f.id, id);
    }

    await this.exclusive(mine.id, async () => {
      const now = await this.prisma.plot.findUniqueOrThrow({ where: { id: mine.id } });
      await this.snapshot(now);
      await this.write(now, {
        parts: mapModels(source.parts as unknown as Parts, (id) => ids.get(id) ?? id), place: source.place as unknown as Place, title: `${source.title.slice(0, 33)} remix`.replace(/( remix)+$/, ' remix'),
        credit: { plotId: source.id, slug: source.slug, title: source.title, owner: from.owner },
      });
    });
    const { count } = await this.prisma.remix.createMany({ data: { plotId: source.id, creatureId: mine.creatureId }, skipDuplicates: true });
    if (count) {
      this.world.updatePlot(from, { remixes: await this.prisma.remix.count({ where: { plotId: source.id } }) });
      this.sim.celebrate(mine.creatureId, 'remix', `started a remix of ${source.title} by ${from.owner}`);
    }
    return this.view(ownerId);
  }

  /** Put something made elsewhere on your own site. Undo brings back what stood there. */
  async adopt(ownerId: string, parts: Parts, title: string) {
    const mine = await this.mine(ownerId);
    if (this.busy.has(mine.id)) throw new ConflictException('Wait until your builder is finished');
    await this.exclusive(mine.id, async () => {
      const now = await this.prisma.plot.findUniqueOrThrow({ where: { id: mine.id } });
      await this.snapshot(now);
      await this.write(now, { parts, place: {}, title: title || undefined, credit: null });
    });
  }

  async setRemixable(ownerId: string, remixable: boolean) {
    const p = await this.mine(ownerId);
    await this.prisma.plot.update({ where: { id: p.id }, data: { remixable } });
    this.world.updatePlot(this.infoOf(p), { remixable });
    return this.view(ownerId);
  }

  // ── Files ─────────────────────────────────────────────────

  async upload(ownerId: string, file: Buffer, rawName: string) {
    const { creatureId } = await this.mine(ownerId);
    if ((await this.prisma.asset.count({ where: { creatureId } })) >= MAX_ASSETS) throw new BadRequestException(`You can keep ${MAX_ASSETS} files. Remove one first`);
    let read;
    try { read = readGlb(file); } catch (e) {
      if (e instanceof BadFile) throw new BadRequestException(e.message);
      throw new BadRequestException("This file can't be used: it is damaged");
    }
    return this.prisma.asset.create({
      data: { creatureId, name: label(rawName.replace(/\.[^.]+$/, ''), 40, 'model'), data: file, bytes: file.length, triangles: read.triangles, size: read.size },
      select: { id: true, name: true, size: true, triangles: true },
    });
  }

  async dropAsset(ownerId: string, id: string) {
    const p = await this.mine(ownerId);
    if (JSON.stringify(p.parts).includes(id)) throw new ConflictException('This file is part of your creation. Remove it there first');
    const entries = await this.prisma.entry.findMany({ where: { creatureId: p.creatureId }, select: { parts: true } });
    if (entries.some((e) => JSON.stringify(e.parts).includes(id))) throw new ConflictException('This file is part of something you entered in a contest');
    await this.prisma.asset.deleteMany({ where: { id, creatureId: p.creatureId } });
    return this.view(ownerId);
  }

  async asset(id: string) {
    const a = await this.prisma.asset.findUnique({ where: { id }, select: { data: true } });
    if (!a) throw new NotFoundException('This file is gone');
    return a.data;
  }

  // ── Public ────────────────────────────────────────────────

  async scene(id: string) {
    const p = await this.prisma.plot.findUnique({ where: { id }, select: { version: true, shapeVersion: true, place: true } });
    if (!p) throw new NotFoundException('This creation no longer exists');
    return { version: p.version, shape: p.shapeVersion, place: p.place };
  }
  async shape(id: string) {
    const p = await this.prisma.plot.findUnique({ where: { id }, select: { shape: true } });
    if (!p) throw new NotFoundException('This creation no longer exists');
    return p.shape;
  }

  async bySlug(slug: string) {
    const p = await this.prisma.plot.findUnique({ where: { slug }, select: { id: true } });
    const info = p && this.world.plotById(p.id);
    if (!info) throw new NotFoundException('This creation no longer exists');
    return info;
  }

  /** Everything on the site as plain triangles, with files and hand adjustments in place. */
  private async triangles(p: { parts: unknown; place: unknown }): Promise<Tri[]> {
    const { parts } = build(p.parts as Parts);
    const place = p.place as Place;
    const files = new Map<string, Tri[]>();
    const out: Tri[] = [];
    let budget = 1_500_000;
    const moved = (t: Tri, m: THREE.Matrix4, color?: [number, number, number]) => {
      if ((budget -= (t.index?.length ?? t.pos.length / 3) / 3) < 0) return;
      const pos = new Float32Array(t.pos.length);
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.length; i += 3) { v.set(t.pos[i], t.pos[i + 1], t.pos[i + 2]).applyMatrix4(m); pos.set([v.x, v.y, v.z], i); }
      out.push({ ...t, pos, color: color ?? t.color });
    };
    for (const part of parts) {
      const m = handMatrix(pivotOf(part), place[part.name]);
      const c = toColor(place[part.name]?.c);
      const tint = c === null ? undefined : ([(c >> 16) & 255, (c >> 8) & 255, c & 255] as [number, number, number]);
      for (const mesh of part.meshes) {
        const { color, alpha, glow } = mesh.surface;
        moved({ pos: new Float32Array(mesh.pos), index: new Uint32Array(mesh.index), color: [(color >> 16) & 255, (color >> 8) & 255, color & 255], alpha: alpha ?? 1, glow: glow ?? 0 }, m, alpha ? undefined : tint);
      }
      for (const model of part.models) {
        if (!files.has(model.asset)) {
          const a = await this.prisma.asset.findUnique({ where: { id: model.asset }, select: { data: true } });
          files.set(model.asset, a ? readGlb(Buffer.from(a.data)).tris : []);
        }
        for (const t of files.get(model.asset)!) moved(t, m.clone().multiply(model.matrix), tint);
      }
    }
    return out;
  }
  async pictures(p: { parts: unknown; place: unknown }, sides: Side[]) {
    const tris = await this.triangles(p);
    return sides.map((s) => render(tris, s));
  }

  async picture(slug: string) {
    const p = await this.prisma.plot.findUnique({ where: { slug }, select: { parts: true, place: true, version: true } });
    if (!p) throw new NotFoundException('This creation no longer exists');
    const hit = this.thumbs.get(slug);
    if (hit?.version === p.version) return hit.png;
    const [png] = await this.pictures(p, ['front']);
    this.thumbs.set(slug, { version: p.version, png });
    if (this.thumbs.size > 200) this.thumbs.delete(this.thumbs.keys().next().value as string);
    return png;
  }

  gallery(sort: 'loved' | 'new') {
    const rank = sort === 'new' ? (p: PlotInfo) => p.updated : (p: PlotInfo) => p.likes * 1e14 + p.remixes * 1e13 + (p.wild ? 0 : p.updated);
    return [...this.world.plots.values()].filter((p) => p.triangles > 0).sort((a, b) => rank(b) - rank(a)).slice(0, 60);
  }
}
