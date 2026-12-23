import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Job, UnrecoverableError } from 'bullmq';
import { PrismaService } from '../database/prisma.service';
import { WorldService } from '../world/world.service';
import { LlmService, Provider } from './llm.service';
import { instinctPlan } from './instinct';
import { recall } from './memory';
import { parsePlan } from './plan';
import { describeSituation, SYSTEM_PROMPT } from './prompt';

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
const bearing = (dx: number, dy: number) => COMPASS[(Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8];

@Processor('plans', { concurrency: 8 })
export class LlmProcessor extends WorkerHost {
  private readonly logger = new Logger(LlmProcessor.name);

  constructor(
    private readonly llm: LlmService,
    private readonly prisma: PrismaService,
    private readonly world: WorldService,
    private readonly events: EventEmitter2,
  ) {
    super();
  }

  async process(job: Job<{ creatureId: string }>) {
    const { creatureId } = job.data;
    const c = await this.prisma.creature.findUnique({ where: { id: creatureId }, include: { allies: true } });
    if (!c) return;

    const R = 90;
    const near = (await this.prisma.creature.findMany({
      where: { id: { not: c.id }, posX: { gte: c.posX - R, lte: c.posX + R }, posY: { gte: c.posY - R, lte: c.posY + R } },
      take: 30,
    }))
      .map((n) => ({ n, d: Math.hypot(n.posX - c.posX, n.posY - c.posY) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 8);

    try {
      let plan;
      if (c.llmProvider === 'instinct') {
        plan = instinctPlan(c.systemPrompt, near.map((x) => x.n.id));
      } else {
        const memories = await this.prisma.memory.findMany({
          where: { creatureId }, orderBy: { createdAt: 'desc' }, take: 300,
        });
        const allies = new Set(c.allies.map((a) => a.toId));
        const user = describeSituation({
          creature: { ...c, x: c.posX, y: c.posY },
          surroundings: await this.look(c.posX, c.posY),
          nearby: near.map(({ n, d }) => ({
            id: n.id, name: n.name, preset: n.preset, level: n.level, distance: Math.round(d),
            direction: bearing(n.posX - c.posX, n.posY - c.posY), ally: allies.has(n.id),
          })),
          memories: recall(memories, c.systemPrompt),
          recentActions: (c.recentActions as string[]).slice(-20),
        });
        const reply = await this.llm.ask(c.llmProvider as Provider, c.llmModel!, c.encryptedApiKey!, SYSTEM_PROMPT, user);
        plan = parsePlan(reply, c.llmModel!);
      }
      await this.prisma.creature.update({ where: { id: c.id }, data: { plan: plan as object, planError: null } });
      this.events.emit('plan.ready', { creatureId, plan });
    } catch (e) {
      const reason = this.llm.explain(e);
      const status = (e as { status?: number })?.status;
      const hopeless = !!status && status >= 400 && status < 500 && status !== 429 && status !== 408;
      const last = hopeless || job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
      this.logger.warn(`No plan for ${creatureId}: ${reason}`);
      if (last) {
        // Nobody should lose four hours to a typo in a key: reopen the prompt right away
        await this.prisma.creature.update({
          where: { id: c.id }, data: { planError: reason, promptCooldownEndsAt: null },
        });
        this.events.emit('plan.failed', { creatureId, reason });
      }
      // Rethrow without the original error: BullMQ stores messages in Redis
      throw hopeless ? new UnrecoverableError(reason) : new Error(reason);
    }
  }

  /** What the creature sees in eight directions. */
  private async look(x: number, y: number): Promise<string[]> {
    const lines: string[] = [`here: ${await this.world.terrainAt(x, y)}`];
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      const seen: string[] = [];
      for (const d of [12, 30, 60]) {
        const px = Math.round(x + Math.cos(a) * d);
        const py = Math.round(y + Math.sin(a) * d);
        const owner = await this.world.ownerAt(px, py);
        const who = owner && this.world.owners.get(owner);
        seen.push(`${await this.world.terrainAt(px, py)}${who ? ` (land of ${JSON.stringify(who.name)})` : ''}`);
      }
      lines.push(`${COMPASS[k]}: ${seen.join(', then ')}`);
    }
    return lines;
  }
}
