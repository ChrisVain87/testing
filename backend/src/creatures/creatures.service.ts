import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { isClean, label } from '../common/text';
import { PrismaService } from '../database/prisma.service';
import { LlmService } from '../llm/llm.service';
import { Body, SimulationService } from '../simulation/simulation.service';
import { WorldService } from '../world/world.service';
import { BrainDto, CreateCreatureDto } from './creatures.dto';
import { PRESETS, TERRITORY } from './presets';

/** What everybody may know about a creature. Never the prompt, the plan or the key. */
export const publicView = (b: Body) => ({
  id: b.id, name: b.name, preset: b.preset, colorVariant: b.colorVariant, color: b.color,
  level: b.level, isWild: b.isWild, x: b.x, y: b.y, activity: b.activity,
  tilesOwned: b.tilesOwned, structuresBuilt: b.structuresBuilt, biomesInvented: b.biomesInvented,
  allies: b.allies.size,
});

@Injectable()
export class CreaturesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly world: WorldService,
    private readonly sim: SimulationService,
    private readonly llm: LlmService,
    @InjectQueue('plans') private readonly plans: Queue,
  ) {}

  private cooldownEnd = () => new Date(Date.now() + this.config.getOrThrow<number>('promptCooldownMinutes') * 60_000);

  private think(creatureId: string) {
    return this.plans.add('think', { creatureId }, {
      attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: true, removeOnFail: 200,
    });
  }

  private brain(dto: BrainDto) {
    if (dto.provider === 'instinct') return { llmProvider: 'instinct', llmModel: null, encryptedApiKey: null };
    if (!dto.apiKey || !dto.model) throw new BadRequestException('Pick a model and enter an API key');
    return { llmProvider: dto.provider, llmModel: dto.model, encryptedApiKey: this.llm.seal(dto.apiKey) };
  }

  async create(ownerId: string, dto: CreateCreatureDto) {
    const name = label(dto.name, 20, '');
    if (!name) throw new BadRequestException('Please choose another name');
    if (!isClean(dto.systemPrompt)) throw new BadRequestException('Please keep the prompt friendly');
    const stats = PRESETS[dto.preset];
    const angle = Math.random() * Math.PI * 2;
    const reach = 25 + Math.random() * 70;
    const at = await this.world.findLand(Math.round(Math.cos(angle) * reach), Math.round(Math.sin(angle) * reach));
    try {
      const row = await this.prisma.creature.create({
        data: {
          name, ownerId, preset: dto.preset, colorVariant: dto.colorVariant, systemPrompt: dto.systemPrompt,
          color: TERRITORY[Math.floor(Math.random() * TERRITORY.length)],
          ...stats, ...this.brain(dto), health: stats.maxHealth ?? 100, energy: stats.maxEnergy ?? 100,
          posX: at.x, posY: at.y, homeX: at.x, homeY: at.y, promptCooldownEndsAt: this.cooldownEnd(),
        },
      });
      this.sim.add(row);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('You already have a creature');
      }
      throw e;
    }
    const mine = await this.mine(ownerId);
    await this.think(mine.id);
    return mine;
  }

  async mine(ownerId: string) {
    const c = await this.prisma.creature.findUnique({ where: { ownerId } });
    const b = c && this.sim.bodies.get(c.id);
    if (!c || !b) throw new NotFoundException('You have no creature yet');
    return {
      ...publicView(b), ...this.vitals(b),
      systemPrompt: c.systemPrompt, provider: c.llmProvider, model: c.llmModel, planError: c.planError,
      promptCooldownEndsAt: c.promptCooldownEndsAt?.toISOString() ?? null,
    };
  }

  /** The part of the owner's view that changes all the time; pushed every second. */
  vitals = (b: Body) => ({
    x: b.x, y: b.y, level: b.level, activity: b.activity,
    health: b.health, energy: b.energy, food: b.food, materials: b.materials,
    maxHealth: b.maxHealth, maxEnergy: b.maxEnergy, maxFood: b.maxFood, maxMaterials: b.maxMaterials,
    experience: b.experience, experienceToNext: b.level * 100,
    tilesOwned: b.tilesOwned, structuresBuilt: b.structuresBuilt, biomesInvented: b.biomesInvented,
    allies: b.allies.size,
    plan: b.plan, step: b.cursor, improvising: b.improvising,
  });

  async updatePrompt(ownerId: string, systemPrompt: string) {
    if (!isClean(systemPrompt)) throw new BadRequestException('Please keep the prompt friendly');
    const promptCooldownEndsAt = this.cooldownEnd();
    // The condition is part of the write, so two quick clicks can't both get through
    const { count } = await this.prisma.creature.updateMany({
      where: { ownerId, OR: [{ promptCooldownEndsAt: null }, { promptCooldownEndsAt: { lte: new Date() } }] },
      data: { systemPrompt, promptCooldownEndsAt, planError: null },
    });
    if (!count) throw new ForbiddenException('Your creature is still busy with your last prompt');
    const c = await this.prisma.creature.findUniqueOrThrow({ where: { ownerId } });
    this.sim.setPrompt(c.id, systemPrompt, c.llmProvider);
    await this.think(c.id);
    return { promptCooldownEndsAt: promptCooldownEndsAt.toISOString() };
  }

  /** Swap provider, model or key. Takes effect with the next prompt and does not cost a turn. */
  async updateBrain(ownerId: string, dto: BrainDto) {
    const c = await this.prisma.creature.update({ where: { ownerId }, data: { ...this.brain(dto), planError: null } })
      .catch(() => { throw new NotFoundException('You have no creature yet'); });
    const b = this.sim.bodies.get(c.id);
    if (b) b.provider = c.llmProvider;
    return { provider: c.llmProvider, model: c.llmModel };
  }

  leaderboard(limit = 30) {
    return [...this.sim.bodies.values()]
      .sort((a, b) => b.tilesOwned - a.tilesOwned || b.level - a.level)
      .slice(0, limit)
      .map(publicView);
  }

  memories(ownerId: string) {
    return this.prisma.memory.findMany({
      where: { creature: { ownerId } }, orderBy: { createdAt: 'desc' }, take: 60,
      select: { id: true, content: true, category: true, importance: true, createdAt: true },
    });
  }
}
