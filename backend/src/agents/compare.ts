/* eslint-disable no-console */
/**
 * Is a crew really better than one builder? Makes the same ten requests both ways with a real model
 * and writes a page where a person picks the better one without knowing which is which.
 *
 *   CREW_API_KEY=... npm run crew:compare -- anthropic claude-opus-5-6 --yes [--only 3]
 */
import { ConfigService } from '@nestjs/config';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { applyChange, askFor, askReview, BUILD_SYSTEM, estimate, estimateCrew, parseDesign } from '../build/design';
import type { Tri } from '../build/glb';
import { render } from '../build/picture';
import { build, Parts } from '../build/shapes';
import { LlmService, Provider, PROVIDERS } from '../llm/llm.service';
import { runCrew } from './crew';
import type { Model } from './harness';

const REQUESTS = [
  'A lighthouse on a rocky island, with a tiny house for a keeper who hates visitors', 'A dragon with a desk job', 'A treehouse village connected by rope bridges', 'A food truck shaped like the food it sells',
  'A steam locomotive crossing a stone viaduct', 'The throne of a very small king', 'A Japanese garden with a tea house and a koi pond', 'A greenhouse on the moon', 'An octopus playing the drums', 'A crooked bookshop that keeps growing upwards',
];
const see = (parts: Parts) => {
  const tris: Tri[] = build(parts).parts.flatMap((p) => p.meshes.map((m) => ({ pos: new Float32Array(m.pos), index: new Uint32Array(m.index), color: [(m.surface.color >> 16) & 255, (m.surface.color >> 8) & 255, m.surface.color & 255] as [number, number, number], alpha: m.surface.alpha ?? 1, glow: m.surface.glow ?? 0 })));
  return [render(tris, 'front'), render(tris, 'back')];
};

/** What the game does today on "Careful": design, look, improve once. */
async function solo(request: string, model: Model): Promise<Parts> {
  const first = parseDesign((await model({ system: BUILD_SYSTEM, text: askFor({ request, title: '', parts: {}, place: {}, assets: [], earlier: [] }), looks: [], most: 32_000 })).reply);
  const parts = applyChange({}, first.change);
  const better = parseDesign((await model({ system: BUILD_SYSTEM, text: askReview({ request, parts, place: {}, assets: [], notes: build(parts).notes }), looks: see(parts), most: 32_000 })).reply);
  return applyChange(parts, better.change);
}

async function main() {
  const args = process.argv.slice(2);
  const [provider, model] = args.filter((a) => !a.startsWith('--'));
  const key = process.env.CREW_API_KEY;
  const count = args.includes('--only') ? Number(args[args.indexOf('--only') + 1]) : REQUESTS.length;
  if (!PROVIDERS.includes(provider as Provider) || !model || !key || !(count >= 1)) return void console.log('Usage: CREW_API_KEY=... npm run crew:compare -- <anthropic|openai|google|xai> <model> --yes [--only 3]');
  const [one, many] = [estimate(model, 0, 1), estimateCrew(model, 0)];
  if (one.dollars && many.dollars) console.log(`This costs roughly $${(count * (one.dollars[0]! + many.dollars[0]!)).toFixed(2)} to $${(count * (one.dollars[1]! + many.dollars[1]!)).toFixed(2)} on your key.`);
  if (!args.includes('--yes')) return void console.log('Add --yes to go ahead.');

  const llm = new LlmService(new ConfigService({ encryptionKey: 'compare' }));
  const sealed = llm.seal(key);
  const meter = () => {
    const m = { calls: 0, tokens: 0, ms: Date.now() };
    const ask: Model = async (q) => { const r = await llm.design(provider as Provider, model, sealed, q.system, q.text, q.looks, q.most); m.calls++; m.tokens += r.tokensIn + r.tokensOut; return r; };
    return { m, ask };
  };
  const rows: object[] = [];
  const url = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
  for (const request of REQUESTS.slice(0, count)) {
    const attempt = async (work: (ask: Model) => Promise<Parts>) => {
      const { m, ask } = meter();
      try { const parts = await work(ask); return { looks: see(parts).map(url), calls: m.calls, tokens: m.tokens, seconds: Math.round((Date.now() - m.ms) / 1000) }; } catch (e) { console.log(`  failed: ${llm.explain(e)}`); return null; }
    };
    console.log(request);
    const [s, c] = await Promise.all([attempt((ask) => solo(request, ask)), attempt(async (ask) => (await runCrew({ request, title: '', parts: {}, assets: [], earlier: [], model: ask, eyes: { look: async (p) => see(p) } })).parts)]);
    if (s) console.log(`  one builder: ${s.calls} calls, ${s.tokens} tokens, ${s.seconds} s`);
    if (c) console.log(`  crew:        ${c.calls} calls, ${c.tokens} tokens, ${c.seconds} s`);
    if (s && c) rows.push({ request, sides: Math.random() < 0.5 ? [{ who: 'one', ...s }, { who: 'crew', ...c }] : [{ who: 'crew', ...c }, { who: 'one', ...s }] });
  }
  if (!rows.length) return void console.log('Nothing to compare.');
  mkdirSync('compare', { recursive: true });
  const file = join('compare', `${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.html`);
  writeFileSync(file, PAGE.replace('/*ROWS*/', () => JSON.stringify(rows).replace(/</g, '\\u003c')));
  console.log(`\nOpen backend/${file} and pick the better one each time.`);
}

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Which is better?</title>
<style>body{font:17px/1.45 system-ui;margin:0 auto;max-width:1160px;padding:24px 16px 60px;color:#1f2b4d;background:#f6f3e9}h1,h2{line-height:1.15}.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}button{font:600 17px system-ui;padding:12px 22px;border:0;border-radius:12px;background:#1f2b4d;color:#fff;cursor:pointer}figure{margin:0;background:#fff;border-radius:16px;padding:10px;text-align:center}img{width:100%;border-radius:10px;display:block;margin-bottom:8px}#same{background:#dcd5c2;color:#1f2b4d;margin-top:16px}td,th{padding:7px 14px 7px 0;text-align:left}</style>
<main id="m"></main><script>
const rows=/*ROWS*/;let i=0;const picks=[];const m=document.getElementById('m');
const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
function show(){m.replaceChildren();if(i>=rows.length)return end();const r=rows[i];
const pick=w=>{picks.push(w);i++;show();scrollTo(0,0)};
m.append(el('p',{textContent:(i+1)+' of '+rows.length}),el('h1',{textContent:r.request}),el('div',{className:'pair'},...r.sides.map((s,k)=>el('figure',{},...s.looks.map(u=>el('img',{src:u,alt:''})),el('button',{textContent:k?'Right is better':'Left is better',onclick:()=>pick(s.who)})))),el('button',{id:'same',textContent:'No difference',onclick:()=>pick('same')}))}
function end(){const n=w=>picks.filter(p=>p===w).length;const sum=(w,k)=>rows.reduce((a,r)=>a+r.sides.find(s=>s.who===w)[k],0);
m.append(el('h1',{textContent:'Crew '+n('crew')+', one builder '+n('one')+', no difference '+n('same')}),el('p',{textContent:n('crew')>=n('one')*2&&n('crew')>=rows.length*.6?'A clear win for the crew.':'Not a clear win for the crew, so its extra cost is hard to defend.'}));
const t=el('table',{},el('tr',{},...['','Calls','Tokens','Seconds'].map(x=>el('th',{textContent:x}))));for(const[w,l]of[['one','One builder'],['crew','Crew']])t.append(el('tr',{},...[l,sum(w,'calls'),sum(w,'tokens').toLocaleString(),sum(w,'seconds')].map(x=>el('td',{textContent:x}))));m.append(t);
rows.forEach((r,k)=>m.append(el('p',{textContent:r.request+': '+({crew:'crew',one:'one builder',same:'no difference'})[picks[k]]})))}
show();</script></html>`;

void main();
