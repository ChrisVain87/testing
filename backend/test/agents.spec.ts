import { runCrew, scoreOf, CrewJob } from '../src/agents/crew';
import { Harness, NotAllowed, OutOfBudget, Spec, Step } from '../src/agents/harness';
import { inspect } from '../src/agents/inspect';
import { build, Parts } from '../src/build/shapes';

const boss: Spec = { role: 'Boss', instructions: '', tools: ['plan', 'design', 'hire'], parts: [], budget: { calls: 6, tokens: 100_000 } };
const q = { system: 's', text: 't', about: 'x' };
const say = (reply: string, tokens = 100) => async () => ({ reply, tokensIn: tokens, tokensOut: tokens });

describe('harness', () => {
  it('cuts a helper down to what its boss may give away', () => {
    const h = new Harness({ model: say('{}') });
    const b = h.start(boss);
    const a = h.hire(b, { role: 'Greedy', parts: ['Tower Roof', 'tower_roof'], tools: ['judge', 'plan', 'shell', 'design'], budget: { calls: 999, tokens: 1e9 } });
    expect(a).toMatchObject({ tools: ['design'], parts: ['tower_roof'], budget: { calls: 6, tokens: 100_000 }, depth: 1 });
    expect(() => h.hire(b, { role: 'Thief', parts: ['tower_roof'] })).toThrow(NotAllowed);
    expect(() => h.hire(a, { role: 'Grandchild', parts: ['x'] })).toThrow('may not hire');
  });
  it('limits how many helpers and how deep', () => {
    const h = new Harness({ model: say('{}') });
    const b = h.start(boss);
    const kids = [1, 2, 3, 4, 5].map((i) => h.hire(b, { parts: [`p${i}`], tools: ['hire', 'design'] }));
    expect(() => h.hire(b, { parts: ['p6'] })).toThrow('5 helpers');
    const deep = h.hire(kids[0], { parts: ['q'], tools: ['hire'] });
    expect(() => h.hire(deep, { parts: ['r'] })).toThrow(NotAllowed);
  });
  it('never spends more than the boss has, even with everyone at once', async () => {
    let running = 0, most = 0;
    const h = new Harness({ model: async (m) => { running++; most = Math.max(most, running); await new Promise((r) => setTimeout(r, 5)); running--; return { reply: '{}', tokensIn: 10, tokensOut: m.most }; } });
    const b = h.start({ ...boss, budget: { calls: 9, tokens: 60_000 } });
    const kids = [1, 2, 3, 4, 5].map((i) => h.hire(b, { parts: [`p${i}`] }));
    const r = await Promise.allSettled(kids.map((k) => h.use(k, 'design', q, () => 1)));
    expect(r.filter((x) => x.status === 'rejected').every((x) => (x as PromiseRejectedResult).reason instanceof OutOfBudget)).toBe(true);
    expect(h.used.tokensIn + h.used.tokensOut).toBeLessThanOrEqual(60_000);
    expect(most).toBeGreaterThan(1);
  });
  it('gives an unreadable answer one second chance, and refuses tools an agent does not have', async () => {
    const seen: string[] = [];
    const steps: Step[] = [];
    const h = new Harness({ model: async (m) => { seen.push(m.text); return { reply: seen.length === 1 ? 'oops' : '{"a":1}', tokensIn: 1, tokensOut: 1 }; }, onStep: (s) => steps.push(s) });
    const b = h.start(boss);
    expect(await h.use(b, 'plan', q, (r) => JSON.parse(r).a)).toBe(1);
    expect(seen[1]).toContain('could not be read');
    expect(steps).toHaveLength(2);
    await expect(h.use(b, 'judge', q, () => 1)).rejects.toThrow('may not use judge');
  });
});

const box = (y: number, x = 0): Parts[string] => [{ op: 'box', pos: [x, y, 0], size: [6, 6, 6], mat: 'oak' }];
const look = (p: Parts, may = false) => { const b = build(p); return inspect(b.parts, b.triangles, b.notes, may).findings.map((f) => `${f.part}: ${f.problem.split(/[:,]/)[0]}`); };
describe('inspector', () => {
  it('sees what floats, what is empty and what sticks out', () => {
    expect(look({ a: box(0), b: box(6), c: box(12) })).toEqual([]);
    expect(look({ a: box(0), b: box(15), c: [] })).toEqual(['c: is empty', 'b: hangs in the air']);
    expect(look({ a: box(0), b: box(15) }, true)).toEqual([]);
    expect(look({ a: box(0, 34) })[0]).toMatch('sticks out');
  });
  it('lets facts weigh against a flattering judge', () => { expect(scoreOf(9, [{ part: 'a', problem: 'x' }, { part: 'b', problem: 'y' }])).toBe(7.5); });
});

/** A crew with scripted answers. */
function crew(o: { marks: number[]; weak?: string; helper?: (text: string, n: number) => string; stop?: () => boolean; parts?: Parts }) {
  const log: string[] = [];
  const better: string[][] = [];
  let judged = 0, helped = 0;
  const job: CrewJob = {
    request: 'a tower', title: 'x', parts: o.parts ?? {}, assets: [], earlier: [], stop: o.stop, eyes: { look: async () => [Buffer.from('p'), Buffer.from('q')] },
    onBetter: async (c) => better.push(Object.keys(c)),
    model: async (m) => {
      const r = (x: object | string) => ({ reply: typeof x === 'string' ? x : JSON.stringify(x), tokensIn: 3000, tokensOut: 2000 });
      if (m.system.startsWith('You are the director')) { log.push('plan'); return r({ say: 'On it', title: 'Tower', style: 'warm', helpers: [{ role: 'Mason', instructions: 'a tower', parts: ['tower'] }, { role: 'Roofer', instructions: 'a roof', parts: ['roof'] }], remove: ['old'] }); }
      if (m.system.startsWith('You are the judge')) { log.push('judge'); const k = o.marks[Math.min(judged++, o.marks.length - 1)]; return r({ likeness: k, craft: k, beauty: k, idea: k, verdict: `a ${k}`, weak: o.weak ? [{ part: o.weak, problem: 'dull', fix: 'spice it up' }] : [] }); }
      const who = m.text.includes('Your role: Mason') ? 'tower' : 'roof';
      log.push(`${m.text.includes('independent judge') ? 'mend' : 'make'} ${who}`);
      if (o.helper) return r(o.helper(who, helped++));
      return r({ say: 'ok', title: null, parts: { [who]: who === 'tower' ? box(0) : box(6), intruder: box(0, 10) } });
    },
  };
  return runCrew(job).then((result) => ({ result, log, better }));
}
describe('crew', () => {
  it('merges what helpers own and throws away the rest', async () => {
    const { result, log } = await crew({ marks: [9], parts: { old: box(0, 20), keep: box(0, -20) } });
    expect(Object.keys(result.parts)).toEqual(['keep', 'tower', 'roof']);
    expect(log).toEqual(['plan', 'make tower', 'make roof', 'judge']);
    expect(result).toMatchObject({ score: 9, ended: 'good', rounds: 0 });
  });
  it('mends only the weak part, and keeps what is better', async () => {
    const { result, log, better } = await crew({ marks: [5, 9], weak: 'roof' });
    expect(log.slice(4)).toEqual(['mend roof', 'judge']);
    expect(better).toEqual([['tower', 'roof'], ['roof']]);
    expect(result).toMatchObject({ first: 5, score: 9, rounds: 1 });
  });
  it('drops attempts that make it worse and stops after two rounds', async () => {
    const { result, better, log } = await crew({ marks: [6, 4, 5], weak: 'tower', helper: (w, n) => JSON.stringify({ parts: { [w]: n < 2 ? box(w === 'roof' ? 6 : 0) : box(0, 3) } }) });
    expect(better).toHaveLength(1);
    expect(result).toMatchObject({ score: 6, rounds: 2, ended: 'rounds' });
    expect(result.parts.tower).toEqual(box(0));
    expect(log.filter((l) => l === 'judge')).toHaveLength(3);
  });
  it('carries on without a helper that keeps failing', async () => {
    const { result } = await crew({ marks: [9], helper: (w) => (w === 'roof' ? 'sorry, no' : JSON.stringify({ parts: { tower: box(0) } })) });
    expect(Object.keys(result.parts)).toEqual(['tower']);
    await expect(crew({ marks: [9], helper: () => 'nope' })).rejects.toThrow('did not answer with a design');
  });
  it('stops when asked and keeps the first version', async () => {
    let calls = 0;
    const { result, better } = await crew({ marks: [5], weak: 'roof', stop: () => ++calls > 4 });
    expect(result).toMatchObject({ ended: 'stopped', score: 5 });
    expect(better).toHaveLength(1);
  });
});
