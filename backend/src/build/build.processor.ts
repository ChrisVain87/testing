import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Job } from 'bullmq';
import { PrismaService } from '../database/prisma.service';
import { LlmService, Provider } from '../llm/llm.service';
import { SimulationService } from '../simulation/simulation.service';
import { BuildService } from './build.service';
import { applyChange, askFor, askReview, BUILD_SYSTEM, parseDesign, Place } from './design';
import { randomUUID } from 'crypto';
import { CREW_BUDGET, runCrew } from '../agents/crew';
import type { Step } from '../agents/harness';
import type { Parts } from './shapes';
import { instinctBuild } from './templates';

@Processor('builds', { concurrency: 6 })
export class BuildProcessor extends WorkerHost {
  private readonly logger = new Logger(BuildProcessor.name);

  constructor(
    private readonly builds: BuildService,
    private readonly llm: LlmService,
    private readonly sim: SimulationService,
    private readonly prisma: PrismaService,
    private readonly events: EventEmitter2,
  ) {
    super();
  }

  private row = (runId: string, s: Step & { id: string; picture?: Buffer; score?: number | null }) =>
    ({ id: s.id, runId, n: s.n, agent: s.agent, role: s.role, tool: s.tool, text: s.text, ok: s.ok, score: s.score ?? null, tokensIn: s.tokensIn, tokensOut: s.tokensOut, ms: s.ms, picture: s.picture ?? null });

  async process(job: Job<{ plotId: string; text: string; reviews: number; crew?: boolean }>) {
    const { plotId, text, reviews, crew } = job.data;
    const plot = await this.prisma.plot.findUnique({ where: { id: plotId }, include: { creature: true } });
    if (!plot) return void this.builds.busy.delete(plotId);
    const c = plot.creature;
    const used = { tokensIn: 0, tokensOut: 0 };
    const tell = (stage: string, more: object = {}) => this.events.emit('build.progress', { creatureId: c.id, stage, ...more });
    const report = async (line: string) => {
      const message = await this.prisma.buildMessage.create({ data: { plotId, role: 'builder', text: line, ...used } });
      used.tokensIn = used.tokensOut = 0;
      tell('message', { message });
    };
    const stopped = () => this.builds.busy.get(plotId)?.stop ?? false;
    let built = false;

    /** Merge into the latest state, because the owner can move things by hand meanwhile. */
    const put = (change: Parameters<typeof applyChange>[1], title: string | null) => this.builds.exclusive(plotId, async () => {
      const now = await this.prisma.plot.findUniqueOrThrow({ where: { id: plotId } });
      const parts = applyChange(now.parts as unknown as Parts, change);
      if (!built) await this.builds.snapshot(now);
      built = true;
      return { parts, ...(await this.builds.write(now, { parts, title: title ?? undefined })) };
    });

    try {
      if (c.llmProvider === 'instinct') {
        tell('designing');
        const d = instinctBuild(text);
        const now = await this.prisma.plot.findUniqueOrThrow({ where: { id: plotId } });
        // Instinct cannot adjust a design, it starts over
        const wipe = Object.fromEntries(Object.keys(now.parts as object).map((k) => [k, null]));
        await put({ ...wipe, ...d.parts }, d.title);
        await report(d.say);
        return;
      }

      const ask = async (question: string, looks: Buffer[]) => {
        const r = await this.llm.design(c.llmProvider as Provider, c.llmModel!, c.encryptedApiKey!, BUILD_SYSTEM, question, looks);
        used.tokensIn += r.tokensIn;
        used.tokensOut += r.tokensOut;
        return parseDesign(r.reply);
      };

      tell('designing');
      const earlier = await this.prisma.buildMessage.findMany({ where: { plotId, role: 'you' }, orderBy: { createdAt: 'desc' }, take: 7 });
      const parts = plot.parts as unknown as Parts;
      const assets = await this.builds.assets(c.id);
      const look = (p: { parts: unknown; place: unknown }) => this.builds.pictures(p, ['front', 'back']);

      if (crew) {
        const run = await this.prisma.agentRun.create({ data: { plotId, request: text } });
        const steps: (Step & { id: string; picture?: Buffer; score?: number | null })[] = [];
        let score: number | null = null, picture: string | null = null;
        const live = (agents: { id: string; role: string; state: string; parts: string[] }[]) => {
          const b = this.builds.busy.get(plotId);
          if (!b) return;
          b.crew = { agents, calls: steps.length, most: CREW_BUDGET.calls + 4, score, picture };
          tell('crew', { crew: b.crew });
        };
        let agents: Parameters<typeof live>[0] = [];
        try {
          const r = await runCrew({
            request: text, title: plot.title, parts, assets, earlier: earlier.slice(1).reverse().map((m) => m.text.slice(0, 300)), stop: stopped, explain: (e) => this.llm.explain(e),
            model: async (q) => this.llm.design(c.llmProvider as Provider, c.llmModel!, c.encryptedApiKey!, q.system, q.text, q.looks, q.most),
            // Hand adjustments made meanwhile are in the picture too
            eyes: { look: async (p) => look({ parts: p, place: (await this.prisma.plot.findUniqueOrThrow({ where: { id: plotId }, select: { place: true } })).place }) },
            onStep: (s) => { steps.push({ ...s, id: randomUUID() }); used.tokensIn += s.tokensIn; used.tokensOut += s.tokensOut; },
            onCrew: (h) => live(agents = [...h.agents.values()].map(({ id, role, state, parts }) => ({ id, role, state, parts }))),
            onLook: async (png, mark) => {
              const s = steps.filter((x) => x.tool === 'judge').at(-1);
              if (!s) return;
              Object.assign(s, { picture: png, score: mark });
              // Stored right away, so the owner can look over the judge's shoulder
              await this.prisma.agentStep.create({ data: this.row(run.id, s) });
              score = Math.max(score ?? 0, mark ?? 0);
              picture = s.id;
              live(agents);
            },
            onBetter: async (change, title, say) => { await put(change, title); if (say) await report(say); },
          });
          await this.prisma.agentStep.createMany({ data: steps.filter((s) => !s.picture).map((s) => this.row(run.id, s)) });
          await this.prisma.agentRun.update({ where: { id: run.id }, data: { title: r.title, ended: r.ended, first: r.first, score: r.score, verdict: r.verdict, calls: steps.length, tokensIn: steps.reduce((n, s) => n + s.tokensIn, 0), tokensOut: steps.reduce((n, s) => n + s.tokensOut, 0), finishedAt: new Date() } });
          await report(r.score === null
            ? (r.ended === 'stopped' ? 'Stopped, with the first version standing.' : `It stands, but nobody could judge it. ${r.verdict}`)
            : `${r.first !== null && r.score > r.first ? `The judge went from ${r.first} to ${r.score} out of 10.` : `The judge gives it ${r.score} out of 10.`} ${r.verdict}`);
        } catch (e) {
          await this.prisma.agentStep.createMany({ data: steps.filter((s) => !s.picture).map((s) => this.row(run.id, s)) });
          await this.prisma.agentRun.update({ where: { id: run.id }, data: { ended: 'failed', verdict: this.llm.explain(e), calls: steps.length, tokensIn: steps.reduce((n, s) => n + s.tokensIn, 0), tokensOut: steps.reduce((n, s) => n + s.tokensOut, 0), finishedAt: new Date() } });
          throw e;
        } finally {
          await this.builds.forgetRuns(plotId);
        }
        return;
      }
      const first = await ask(
        askFor({ request: text, title: plot.title, parts, place: plot.place as unknown as Place, assets, earlier: earlier.slice(1).reverse().map((m) => m.text.slice(0, 300)) }),
        Object.keys(parts).length ? await look(plot) : [],
      );
      if (!Object.keys(first.change).length) return await report(first.say);
      let state = await put(first.change, first.title);
      await report(first.say);

      for (let round = 1; round <= reviews && !stopped(); round++) {
        tell('reviewing', { round, of: reviews });
        const better = await ask(askReview({ request: text, parts: state.parts, place: state.plot.place as unknown as Place, assets, notes: state.notes }), await look(state.plot));
        if (!Object.keys(better.change).length) break;
        state = await put(better.change, better.title);
        await report(better.say);
        if (better.done && round > 1) break;
      }
      if (used.tokensIn) await report('I had another look and I would not change a thing.');
    } catch (e) {
      const reason = this.llm.explain(e);
      this.logger.warn(`Build on ${plotId} stopped: ${reason}`);
      await report(built ? `I got the first version up, but then something went wrong. ${reason}.` : `That did not work. ${reason}.`).catch(() => {});
    } finally {
      this.builds.busy.delete(plotId);
      this.sim.release(c.id);
      tell('done');
    }
  }
}
