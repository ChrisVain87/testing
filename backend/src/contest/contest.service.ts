import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Interval } from '@nestjs/schedule';
import type { Contest } from '@prisma/client';
import { BuildService } from '../build/build.service';
import { PrismaService } from '../database/prisma.service';
import { SimulationService } from '../simulation/simulation.service';
import { WorldService } from '../world/world.service';
import { judge, shuffled } from './scoring';
import { THEMES } from './themes';

type Stage = 'building' | 'voting' | 'finished';
const PRIZES = [{ word: 'gold', xp: 300 }, { word: 'silver', xp: 200 }, { word: 'bronze', xp: 100 }];

@Injectable()
export class ContestService {
  private readonly logger = new Logger(ContestService.name);
  private ticking = false;
  private readonly pictures = new Map<string, Buffer>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly builds: BuildService,
    private readonly world: WorldService,
    private readonly sim: SimulationService,
    private readonly events: EventEmitter2,
  ) {}

  private stage = (c: Contest): Stage => (c.finishedAt ? 'finished' : Date.now() < c.buildUntil.getTime() ? 'building' : 'voting');
  private running = () => this.prisma.contest.findFirst({ where: { finishedAt: null }, orderBy: { number: 'desc' } });

  // ── The clock ─────────────────────────────────────────────

  @Interval(5000)
  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const c = await this.running();
      const now = Date.now();
      const { buildMinutes, voteMinutes } = this.config.getOrThrow<{ buildMinutes: number; voteMinutes: number }>('contest');
      if (!c) await this.begin(buildMinutes, voteMinutes);
      else if (now >= c.voteUntil.getTime()) await this.finish(c);
      else if (now >= c.buildUntil.getTime() && !(await this.prisma.entry.count({ where: { contestId: c.id } }))) {
        // Nothing to vote on: keep the theme open rather than holding an empty election
        await this.prisma.contest.update({ where: { id: c.id }, data: { buildUntil: new Date(now + buildMinutes * 60_000), voteUntil: new Date(now + (buildMinutes + voteMinutes) * 60_000) } });
        this.events.emit('contest.changed');
      }
    } catch (e) {
      this.logger.error('The contest clock stumbled', e as Error);
    } finally {
      this.ticking = false;
    }
  }

  private async begin(buildMinutes: number, voteMinutes: number) {
    const last = await this.prisma.contest.aggregate({ _max: { number: true } });
    const number = (last._max.number ?? 0) + 1;
    const now = Date.now();
    await this.prisma.contest.create({
      data: { number, ...THEMES[(number - 1) % THEMES.length], buildUntil: new Date(now + buildMinutes * 60_000), voteUntil: new Date(now + (buildMinutes + voteMinutes) * 60_000) },
    });
    this.events.emit('contest.changed');
  }

  private async finish(c: Contest) {
    const entries = await this.prisma.entry.findMany({ where: { contestId: c.id }, select: { id: true, title: true, creatureId: true, createdAt: true, ratings: { select: { stars: true } } } });
    const results = judge(entries.map((e) => ({ id: e.id, createdAt: e.createdAt, stars: e.ratings.map((r) => r.stars) })));
    // Results and the finish line are written together, so a crash halfway cannot hand out prizes twice
    await this.prisma.$transaction([
      ...results.map((r) => this.prisma.entry.update({ where: { id: r.id }, data: { score: r.score, votes: r.votes, rank: r.rank } })),
      this.prisma.contest.update({ where: { id: c.id, finishedAt: null }, data: { finishedAt: new Date() } }),
    ]);
    for (const r of results) {
      if (!r.rank || r.rank > 3) continue;
      const e = entries.find((x) => x.id === r.id)!;
      const prize = PRIZES[r.rank - 1];
      const plot = this.world.plotOf(e.creatureId);
      if (plot) this.world.updatePlot(plot, { medals: plot.medals.map((n, i) => n + +(i === r.rank! - 1)) as [number, number, number] });
      this.sim.celebrate(e.creatureId, 'contest', `won ${prize.word} with ${e.title} in “${c.theme}”`, prize.xp);
    }
    this.events.emit('contest.changed');
  }

  // ── What people see ───────────────────────────────────────

  async current(userId: string | null) {
    const c = await this.running();
    return c && this.show(c, userId);
  }
  async one(id: string, userId: string | null) {
    const c = await this.prisma.contest.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('There was no such contest');
    return this.show(c, userId);
  }

  private async show(c: Contest, userId: string | null) {
    const stage = this.stage(c);
    const all = await this.prisma.entry.findMany({
      where: { contestId: c.id }, orderBy: { createdAt: 'asc' },
      select: { id: true, title: true, score: true, votes: true, rank: true, creatureId: true, creature: { select: { name: true, preset: true, colorVariant: true, ownerId: true } }, ratings: { where: { userId: userId ?? '' }, select: { stars: true } } },
    });
    const own = userId ? all.find((e) => e.creature.ownerId === userId) : undefined;
    // Nobody sees the entries before the voting, and nobody sees whose they are before the end
    const entries = stage === 'building' ? [] : (stage === 'voting' ? shuffled(all, userId ?? c.id) : [...all].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9))).map((e) => ({
      id: e.id, title: e.title, mine: e === own, stars: e.ratings[0]?.stars ?? null,
      ...(stage === 'finished' && { score: e.score, votes: e.votes, rank: e.rank, owner: e.creature.name, preset: e.creature.preset, colorVariant: e.creature.colorVariant, plot: this.world.plotOf(e.creatureId)?.slug ?? null }),
    }));
    return {
      id: c.id, number: c.number, theme: c.theme, brief: c.brief, stage, buildUntil: c.buildUntil.toISOString(), voteUntil: c.voteUntil.toISOString(),
      count: all.length, mine: own ? { id: own.id, title: own.title } : null, entries,
    };
  }

  async past() {
    const list = await this.prisma.contest.findMany({
      where: { finishedAt: { not: null } }, orderBy: { number: 'desc' }, take: 20,
      include: { entries: { where: { rank: { in: [1, 2, 3] } }, orderBy: { rank: 'asc' }, select: { id: true, title: true, rank: true, creature: { select: { name: true } } } } },
    });
    return list.map((c) => ({ id: c.id, number: c.number, theme: c.theme, finishedAt: c.finishedAt, winners: c.entries.map((e) => ({ id: e.id, title: e.title, rank: e.rank, owner: e.creature.name })) }));
  }

  // ── Taking part ───────────────────────────────────────────

  /** Freeze the creation as it is now. Entering again replaces the earlier copy. */
  async enter(userId: string) {
    const c = await this.running();
    if (!c || this.stage(c) !== 'building') throw new ConflictException('Entering is closed for this theme');
    const p = await this.builds.mine(userId);
    if (this.builds.busy.has(p.id)) throw new ConflictException('Wait until your builder is finished');
    if (!p.triangles) throw new BadRequestException('There is nothing on your site yet');
    if (p.credit) throw new BadRequestException('A remix cannot be entered. Clear your site and start something of your own');
    const data = { title: p.title, parts: p.parts as object, place: p.place as object, shape: p.shape };
    const e = await this.prisma.entry.upsert({ where: { contestId_creatureId: { contestId: c.id, creatureId: p.creatureId } }, create: { ...data, contestId: c.id, creatureId: p.creatureId }, update: data });
    this.pictures.delete(e.id);
    this.events.emit('contest.changed');
    return this.current(userId);
  }
  async withdraw(userId: string) {
    const c = await this.running();
    if (!c || this.stage(c) !== 'building') throw new ConflictException('The voting has started, so entries stay in');
    await this.prisma.entry.deleteMany({ where: { contestId: c.id, creature: { ownerId: userId } } });
    this.events.emit('contest.changed');
    return this.current(userId);
  }

  async rate(userId: string, entryId: string, stars: number) {
    const [e, voter] = await Promise.all([
      this.prisma.entry.findUnique({ where: { id: entryId }, select: { contest: true, creature: { select: { ownerId: true } } } }),
      this.prisma.creature.findUnique({ where: { ownerId: userId }, select: { createdAt: true } }),
    ]);
    if (!e) throw new NotFoundException('This entry is gone');
    if (this.stage(e.contest) !== 'voting') throw new ConflictException('The voting is not open');
    if (e.creature.ownerId === userId) throw new ForbiddenException('You cannot judge your own work');
    // Makes it pointless to create accounts during the voting
    if (!voter || voter.createdAt > e.contest.buildUntil) throw new ForbiddenException('Only creatures that hatched before the voting began can judge. You can join in next time');
    await this.prisma.rating.upsert({ where: { entryId_userId: { entryId, userId } }, create: { entryId, userId, stars }, update: { stars } });
    return { stars };
  }

  async report(userId: string, entryId: string, reason: string) {
    const e = await this.prisma.entry.findUnique({ where: { id: entryId }, select: { creatureId: true } });
    if (!e) throw new NotFoundException('This entry is gone');
    const key = { reporterId: userId, creatureId: e.creatureId };
    const text = `Contest entry ${entryId}: ${reason}`;
    await this.prisma.moderationReport.upsert({ where: { reporterId_creatureId: key }, update: { reason: text }, create: { ...key, reason: text } });
  }

  // ── The entries themselves ────────────────────────────────

  private async open(id: string) {
    const e = await this.prisma.entry.findUnique({ where: { id }, include: { contest: true } });
    if (!e || this.stage(e.contest) === 'building') throw new NotFoundException('This entry is not on show');
    return e;
  }
  scene = async (id: string) => ({ version: 1, shape: 1, place: (await this.open(id)).place });
  shape = async (id: string) => (await this.open(id)).shape;
  async picture(id: string) {
    const hit = this.pictures.get(id);
    if (hit) return hit;
    const [png] = await this.builds.pictures(await this.open(id), ['front']);
    this.pictures.set(id, png);
    if (this.pictures.size > 200) this.pictures.delete(this.pictures.keys().next().value as string);
    return png;
  }
}
