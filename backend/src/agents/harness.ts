import { label } from '../common/text';

/**
 * Runs agents. An agent is data, never code: a role, instructions, the tools it may use, the parts it
 * owns and a budget. Everything it does goes through `use`, which is where the rules live.
 */
export const TOOLS = ['plan', 'design', 'judge', 'hire'] as const;
export type Tool = (typeof TOOLS)[number];
export interface Budget { calls: number; tokens: number }
export interface Spec { role: string; instructions: string; tools: Tool[]; parts: string[]; budget: Budget }
export type AgentState = 'waiting' | 'working' | 'done' | 'failed';
export interface Agent extends Spec { id: string; parent: string | null; depth: number; children: string[]; spent: Budget; state: AgentState }
export interface Step { n: number; agent: string; role: string; parent: string | null; tool: Tool; text: string; ok: boolean; tokensIn: number; tokensOut: number; ms: number }
export interface Reply { reply: string; tokensIn: number; tokensOut: number }
export type Model = (q: { system: string; text: string; looks: Buffer[]; most: number }) => Promise<Reply>;

export const MAX_DEPTH = 2, MAX_CHILDREN = 5;
/** The most one answer may be, and the least that is worth starting for */
const ANSWER = 24_000, LEAST = 4_000;

export class Stopped extends Error { constructor() { super('Stopped on request'); } }
export class OutOfBudget extends Error { constructor(who: string) { super(`${who} has used up the budget`); } }
export class NotAllowed extends Error {}

export class Harness {
  readonly agents = new Map<string, Agent>();
  readonly used = { calls: 0, tokensIn: 0, tokensOut: 0 };
  private n = 0;
  private ids = 0;

  constructor(private readonly o: { model: Model; stop?: () => boolean; onStep?: (s: Step) => unknown; onChange?: () => void }) {}

  /** The first agent, or one that works for nobody, like the judge. */
  start(spec: Spec): Agent { return this.add(spec, null); }

  /** An agent proposes a helper; what it asks for is cut down to what it may give away. */
  hire(boss: Agent, wish: Partial<Record<keyof Spec, unknown>>): Agent {
    if (!boss.tools.includes('hire')) throw new NotAllowed(`${boss.role} may not hire`);
    if (boss.depth + 1 > MAX_DEPTH) throw new NotAllowed('Helpers of helpers cannot hire');
    if (boss.children.length >= MAX_CHILDREN) throw new NotAllowed(`${MAX_CHILDREN} helpers is the limit`);
    const b = (wish.budget ?? {}) as Partial<Budget>;
    const left = this.left(boss);
    const within = (v: unknown, max: number) => (typeof v === 'number' && v > 0 ? Math.min(Math.floor(v), max) : max);
    const taken = new Set([...this.agents.values()].flatMap((a) => (a.parent === boss.id ? a.parts : [])));
    const parts = (Array.isArray(wish.parts) ? wish.parts : []).map((p) => slug(p)).filter((p, i, all) => p && !taken.has(p) && all.indexOf(p) === i).slice(0, 12);
    if (!parts.length) throw new NotAllowed('A helper needs at least one part of its own');
    const agent = this.add({
      role: label(wish.role, 40, 'Helper'), instructions: label(wish.instructions, 1200, ''), parts,
      // Never a tool the boss does not have itself, and never the right to judge
      tools: (Array.isArray(wish.tools) ? wish.tools : ['design']).filter((t): t is Tool => boss.tools.includes(t as Tool) && t !== 'judge' && t !== 'plan'),
      budget: { calls: within(b.calls, left.calls), tokens: within(b.tokens, left.tokens) },
    }, boss);
    if (!agent.tools.length) agent.tools.push('design');
    return agent;
  }

  private add(spec: Spec, boss: Agent | null): Agent {
    const a: Agent = { ...spec, id: `a${++this.ids}`, parent: boss?.id ?? null, depth: boss ? boss.depth + 1 : 0, children: [], spent: { calls: 0, tokens: 0 }, state: 'waiting' };
    this.agents.set(a.id, a);
    boss?.children.push(a.id);
    this.o.onChange?.();
    return a;
  }

  /** What an agent spends also counts for everyone above it. */
  private line(a: Agent): Agent[] { const up = a.parent ? this.agents.get(a.parent) : undefined; return up ? [a, ...this.line(up)] : [a]; }
  left(a: Agent): Budget {
    return this.line(a).reduce((l, x) => ({ calls: Math.min(l.calls, x.budget.calls - x.spent.calls), tokens: Math.min(l.tokens, x.budget.tokens - x.spent.tokens) }), { calls: Infinity, tokens: Infinity });
  }

  /**
   * One call to the model. What it can cost at most is set aside before it starts, so helpers working
   * side by side cannot overspend together. An unreadable answer gets one second chance.
   */
  async use<T>(a: Agent, tool: Tool, q: { system: string; text: string; looks?: Buffer[]; about: string }, read: (reply: string) => T): Promise<T> {
    if (!a.tools.includes(tool)) throw new NotAllowed(`${a.role} may not use ${tool}`);
    a.state = 'working';
    this.o.onChange?.();
    try {
      let text = q.text;
      for (let attempt = 0; ; attempt++) {
        const reply = await this.call(a, tool, { ...q, text });
        try {
          const out = read(reply);
          a.state = 'done';
          return out;
        } catch (e) {
          if (attempt) throw e;
          text = `${q.text}\n\nYour last answer could not be read: ${(e as Error).message.slice(0, 200)}. Answer again with only the JSON.`;
        }
      }
    } catch (e) {
      a.state = 'failed';
      throw e;
    } finally {
      this.o.onChange?.();
    }
  }

  private async call(a: Agent, tool: Tool, q: { system: string; text: string; looks?: Buffer[]; about: string }): Promise<string> {
    if (this.o.stop?.()) throw new Stopped();
    const left = this.left(a);
    // Designs are full of digits and brackets, which take more tokens than prose
    const asks = Math.ceil((q.system.length + q.text.length) / 2.5) + (q.looks?.length ?? 0) * 1600 + 200;
    const most = Math.min(ANSWER, left.tokens - asks);
    if (left.calls < 1 || most < LEAST) throw new OutOfBudget(a.role);
    const line = this.line(a);
    const book = (calls: number, tokens: number) => { for (const x of line) { x.spent.calls += calls; x.spent.tokens += tokens; } };
    book(1, asks + most);
    const t = Date.now();
    const log = (ok: boolean, tokensIn: number, tokensOut: number, text: string) => this.o.onStep?.({ n: ++this.n, agent: a.id, role: a.role, parent: a.parent, tool, text, ok, tokensIn, tokensOut, ms: Date.now() - t });
    try {
      const r = await this.o.model({ system: q.system, text: q.text, looks: q.looks ?? [], most });
      book(0, r.tokensIn + r.tokensOut - asks - most);
      this.used.calls++;
      this.used.tokensIn += r.tokensIn;
      this.used.tokensOut += r.tokensOut;
      log(true, r.tokensIn, r.tokensOut, q.about);
      return r.reply;
    } catch (e) {
      // Keep the reservation: a call that broke off may still be charged
      this.used.calls++;
      log(false, 0, 0, `${q.about}: failed`);
      throw e;
    }
  }
}

export const slug = (v: unknown) => (typeof v === 'string' ? v.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) : '');
/** The JSON object in an answer, whatever is written around it. */
export function jsonIn(reply: string): Record<string, unknown> {
  const [a, b] = [reply.indexOf('{'), reply.lastIndexOf('}')];
  if (a < 0 || b < a) throw new Error('There is no JSON in it');
  const o = JSON.parse(reply.slice(a, b + 1));
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('It is not an object');
  return o;
}
