import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { speciesOf } from '../creatures/species';
import { api, type Brain } from '../net/api';
import { goHome, openPanel, openStudio, signOut, toast, useGame, view, visit, type Panel } from '../state';
import type { Action, CreatureView, Memory, PlotInfo, TopBiome } from '../types';
import { ChunkStore } from '../world/chunks';
import { CHUNK, css, timeOfDay } from '../world/terrain';
import { ago, Bar, countdown, Icon, Medals, Note, Portrait, useNow } from './bits';
import { ContestPanel } from './Contest';
import { ShowdownPanel } from './Showdown';
import { BrainPicker, BRAINS, brainReady } from './Brain';
import { IDEAS } from './Welcome';

const verb = (a: Action) => ({
  move_to: 'Travel', explore: `Explore${a.direction && a.direction !== 'random' ? ` ${a.direction}` : ''}`, claim_land: 'Claim land',
  build_structure: `Build ${a.name ?? `a ${a.structure}`}`, terraform: `Grow ${a.terrain}`, invent_biome: `Invent ${a.name}`,
  interact: { ally: 'Make a friend', trade: 'Trade', fight: 'Pick a fight' }[a.intent ?? 'trade'],
  gather: `Gather ${a.resource}`, rest: 'Rest',
}[a.type] ?? a.type);

function Card() {
  const me = useGame((s) => s.me)!;
  const following = useGame((s) => s.following);
  const plan = me.plan;
  const from = plan ? Math.max(0, Math.min(me.step - 1, plan.actions.length - 4)) : 0;
  return (
    <section className="card" aria-label={me.name}>
      <header>
        <button className="face" onClick={goHome} aria-label={`Go to ${me.name}`} data-on={following === me.id}
          style={{ '--xp': `${(me.experience / me.experienceToNext) * 360}deg` } as React.CSSProperties}>
          <Portrait preset={me.preset} variant={me.colorVariant} size={58} blink />
          <b title={`${Math.floor(me.experience)} of ${me.experienceToNext} experience`}>{me.level}</b>
        </button>
        <div>
          <h2>{me.name}</h2>
          <p>{me.activity}</p>
        </div>
      </header>
      <div className="bars">
        <Bar label="Health" value={me.health} max={me.maxHealth} tone="coral" />
        <Bar label="Energy" value={me.energy} max={me.maxEnergy} tone="sun" />
        <Bar label="Food" value={me.food} max={me.maxFood} tone="leaf" />
        <Bar label="Materials" value={me.materials} max={me.maxMaterials} tone="clay" />
      </div>
      <div className="plan">
        {me.planError && <Note>{me.planError}. Fix it in settings, then send a new prompt.</Note>}
        {plan ? (
          <>
            <blockquote>{plan.summary}</blockquote>
            <ol>
              {plan.actions.slice(from, from + 4).map((a, i) => {
                const at = from + i;
                return <li key={at} data-state={at < me.step ? 'done' : at === me.step ? 'now' : 'next'}>{verb(a)}</li>;
              })}
            </ol>
            <small>{me.improvising ? 'Plan finished, now improvising on it' : `Step ${Math.min(me.step + 1, plan.actions.length)} of ${plan.actions.length}, feeling ${plan.mood}`}</small>
          </>
        ) : !me.planError && <p className="thinking">Thinking about your prompt<i /><i /><i /></p>}
      </div>
    </section>
  );
}

function MiniMap() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [night, setNight] = useState(false);
  useEffect(() => {
    const N = 152;
    const tile = new Map<string, { of: unknown; n: number; img: HTMLCanvasElement }>();
    const draw = () => {
      const c = ref.current?.getContext('2d');
      if (!c || !view) return;
      const { x, y, store, actors } = view;
      c.setTransform(2, 0, 0, 2, 0, 0);
      c.fillStyle = '#cfe9ea';
      c.fillRect(0, 0, N, N);
      const S = 0.62; // pixels per tile
      for (const chunk of store.chunks.values()) {
        const px = (chunk.cx * CHUNK - x) * S + N / 2;
        const py = (chunk.cy * CHUNK - y) * S + N / 2;
        if (px > N || py > N || px < -CHUNK * S || py < -CHUNK * S) continue;
        const key = `${chunk.cx},${chunk.cy}`;
        let t = tile.get(key);
        if (!t || t.of !== chunk || t.n !== chunk.overrides.size) {
          const img = t?.img ?? document.createElement('canvas');
          img.width = img.height = CHUNK;
          const data = new ImageData(CHUNK, CHUNK);
          for (let i = 0; i < CHUNK * CHUNK; i++) {
            const owner = store.owners.get(chunk.overrides.get(i)?.o ?? '');
            const col = owner ? owner.color : store.colorOf(chunk, i);
            const shade = owner ? 1 : 0.72 + (ChunkStore.heightOf(chunk, i) / 255) * 0.42;
            data.data.set([Math.min(255, (col >> 16) * shade), Math.min(255, ((col >> 8) & 255) * shade), Math.min(255, (col & 255) * shade), 255], i * 4);
          }
          img.getContext('2d')!.putImageData(data, 0, 0);
          tile.set(key, (t = { of: chunk, n: chunk.overrides.size, img }));
          if (tile.size > 60) tile.delete(tile.keys().next().value as string);
        }
        c.imageSmoothingEnabled = false;
        c.drawImage(t.img, px, py, CHUNK * S + 0.5, CHUNK * S + 0.5);
      }
      const me = useGame.getState().me;
      const dot = (tx: number, ty: number, r: number, fill: string) => {
        c.beginPath();
        c.arc((tx - x) * S + N / 2, (ty - y) * S + N / 2, r, 0, 7);
        c.fillStyle = fill; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke();
      };
      for (const a of actors.values()) if (a.view.id !== me?.id) dot(a.x, a.y, 2.6, css(a.view.color));
      if (me) {
        // Pin your creature to the rim when it is off the map
        const d = Math.hypot(me.x - x, me.y - y) * S;
        const k = Math.min(1, (N / 2 - 8) / Math.max(d, 1));
        dot(x + (me.x - x) * k, y + (me.y - y) * k, 4.5, '#ff5d6c');
      }
      const t = timeOfDay();
      setNight(t < 0.15 || t > 0.88);
    };
    draw();
    const t = setInterval(draw, 400);
    return () => clearInterval(t);
  }, []);
  return (
    <aside className="mini">
      <canvas ref={ref} width={304} height={304} aria-label="Map of the area" />
      <span>{night ? 'Night' : 'Day'}</span>
      <div>
        <button className="icon" aria-label="Zoom in" onClick={() => view?.zoomBy(1.4)}><Icon name="plus" size={18} /></button>
        <button className="icon" aria-label="Zoom out" onClick={() => view?.zoomBy(0.7)}><Icon name="minus" size={18} /></button>
        <button className="icon" aria-label="Back to my creature" onClick={goHome}><Icon name="home" size={18} /></button>
      </div>
    </aside>
  );
}

function Dock() {
  const { me, panel } = useGame();
  const now = useNow();
  const wait = countdown(me?.promptCooldownEndsAt, now);
  const items: [Exclude<Panel, null | 'prompt'>, string][] = [
    ['showdown', 'Showdown'], ['gallery', 'Creations'], ['contest', 'Contest'], ['journal', 'Journal'], ['news', 'News'], ['ranking', 'Ranking'], ['settings', 'Settings'],
  ];
  return (
    <nav className="dock">
      <button className="studio" onClick={openStudio}><Icon name="cube" /><span>Build</span></button>
      <button className="speak" data-ready={!wait} aria-expanded={panel === 'prompt'} onClick={() => openPanel('prompt')}>
        <Icon name="prompt" /><span>{wait ? <><i>Next prompt in </i><b>{wait}</b></> : `Talk to ${me!.name}`}</span>
      </button>
      {items.map(([id, name]) => (
        <button key={id} className={id === 'showdown' ? 'duel' : undefined} aria-expanded={panel === id} onClick={() => openPanel(id)}><Icon name={id} /><span>{name}</span></button>
      ))}
    </nav>
  );
}

function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    const run = () => load().then((d) => { if (live) { setData(d); setError(''); } }, (e) => live && setError(e.message));
    run();
    const t = setInterval(run, 10_000);
    return () => { live = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [data, error] as const;
}
const Wait = ({ error }: { error: string }) => (error ? <Note>{error}</Note> : <p className="dim">Loading…</p>);

function PromptPanel() {
  const me = useGame((s) => s.me)!;
  const now = useNow();
  const [text, setText] = useState(me.systemPrompt);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const wait = countdown(me.promptCooldownEndsAt, now);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.prompt(text.trim());
      useGame.setState((s) => ({ me: s.me && { ...s.me, systemPrompt: text.trim(), planError: null, ...r } }));
      openPanel(null);
      toast(`${me.name} is thinking about it`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="stack" onSubmit={send}>
      <div className="chips">{IDEAS.map((i) => <button type="button" key={i.title} aria-pressed={text === i.text} onClick={() => setText(i.text)}>{i.title}</button>)}</div>
      <label>Character and orders
        <textarea rows={9} minLength={10} maxLength={2000} required value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <p className="dim">{wait ? `${me.name} is still busy with your last prompt. You can already write the next one here.` : 'After you send this, you can speak again in four hours.'}</p>
      {error && <Note>{error}</Note>}
      <button className="btn big" disabled={busy || !!wait || text.trim().length < 10}>{wait ? `Ready in ${wait}` : 'Send'}</button>
    </form>
  );
}

function JournalPanel() {
  const me = useGame((s) => s.me)!;
  const now = useNow(20_000);
  const [rows, error] = useLoad<Memory[]>(api.memories);
  return (
    <>
      <dl className="tally">
        <div><dt>Land</dt><dd>{me.tilesOwned}</dd></div><div><dt>Built</dt><dd>{me.structuresBuilt}</dd></div>
        <div><dt>Biomes</dt><dd>{me.biomesInvented}</dd></div><div><dt>Allies</dt><dd>{me.allies}</dd></div>
      </dl>
      {!rows ? <Wait error={error} /> : rows.length === 0 ? <p className="dim">{me.name} has not done anything worth remembering yet. Give it a minute.</p> : (
        <ul className="lines">{rows.map((m) => <li key={m.id} data-kind={m.category}><p>{m.content}</p><small>{ago(m.createdAt, now)}</small></li>)}</ul>
      )}
    </>
  );
}

function NewsPanel() {
  const feed = useGame((s) => s.feed);
  const now = useNow(20_000);
  if (!feed.length) return <p className="dim">All quiet. News appears here when somebody builds, invents, befriends or brawls.</p>;
  return (
    <ul className="lines">
      {feed.map((e) => (
        <li key={e.createdAt + e.creatureId} data-kind={e.type}>
          <button onClick={() => view?.flyTo(e.x, e.y)}><p>{e.text}</p><small>{ago(e.createdAt, now)}</small></button>
        </li>
      ))}
    </ul>
  );
}

function RankingPanel() {
  const [tab, setTab] = useState<'land' | 'biomes'>('land');
  return (
    <>
      <div className="levels two" role="radiogroup" aria-label="Ranking of">
        {(['land', 'biomes'] as const).map((v) => <button key={v} role="radio" aria-checked={tab === v} onClick={() => setTab(v)}>{v === 'land' ? 'Territories' : 'Invented biomes'}</button>)}
      </div>
      {tab === 'land' ? <LandRanking /> : <BiomesPanel />}
    </>
  );
}
function LandRanking() {
  const me = useGame((s) => s.me);
  const [rows, error] = useLoad<CreatureView[]>(api.leaderboard);
  if (!rows) return <Wait error={error} />;
  const top = Math.max(1, rows[0]?.tilesOwned ?? 1);
  return (
    <ol className="rank">
      {rows.map((c) => (
        <li key={c.id} data-me={c.id === me?.id}>
          <button onClick={() => view?.follow(c.id, c)}>
            <Portrait preset={c.preset} variant={c.colorVariant} size={42} />
            <span><b>{c.name}</b><small>level {c.level}{c.isWild ? ', wild' : ''}</small><i style={{ width: `${(c.tilesOwned / top) * 100}%`, background: css(c.color) }} /></span>
            <em>{c.tilesOwned}<small> tiles</small></em>
          </button>
        </li>
      ))}
    </ol>
  );
}

function BiomesPanel() {
  const [rows, error] = useLoad<TopBiome[]>(api.biomes);
  if (!rows) return <Wait error={error} />;
  if (!rows.length) return <p className="dim">Nobody has invented a biome yet. Yours could be the first.</p>;
  return (
    <ul className="biomes">
      {rows.map((b) => (
        <li key={b.id}>
          <button style={{ '--c': css(b.color) } as React.CSSProperties} onClick={() => view?.flyTo(b.creature.posX, b.creature.posY)}>
            <b>{b.name}</b><p>{b.description}</p><small>by {b.creature.name}, {b.tileCount} tiles</small>
          </button>
        </li>
      ))}
    </ul>
  );
}

function GalleryPanel() {
  const [sort, setSort] = useState<'loved' | 'new'>('loved');
  return (
    <>
      <div className="levels two" role="radiogroup" aria-label="Order">
        {(['loved', 'new'] as const).map((v) => <button key={v} role="radio" aria-checked={sort === v} onClick={() => setSort(v)}>{v === 'loved' ? 'Most loved' : 'Newest'}</button>)}
      </div>
      <GalleryList key={sort} sort={sort} />
    </>
  );
}
function GalleryList({ sort }: { sort: 'loved' | 'new' }) {
  const [rows, error] = useLoad<PlotInfo[]>(() => api.plots(sort));
  const likes = useGame((s) => s.likes);
  if (!rows) return <Wait error={error} />;
  return (
    <ul className="gallery">
      {rows.map((p) => (
        <li key={p.id}>
          <button onClick={() => visit(p)}>
            <img src={`/api/plots/s/${p.slug}/picture.png?v=${p.version}`} alt="" width={150} height={150} loading="lazy" />
            <b>{p.title}</b><small>{p.owner} <Medals won={p.medals} /></small>
            <span className="counts"><i data-on={likes.has(p.id)}><Icon name="heart" size={16} />{p.likes}</i>{p.remixes > 0 && <i><Icon name="remix" size={16} />{p.remixes}</i>}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function SettingsPanel() {
  const { me, user } = useGame();
  const [brain, setBrain] = useState<Brain>({ provider: me!.provider });
  const [error, setError] = useState('');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.brain(brain);
      useGame.setState((s) => ({ me: s.me && { ...s.me, ...r } }));
      toast('Saved. It takes effect with your next prompt.', 'good');
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <>
      <form className="stack" onSubmit={save}>
        <h3>Who thinks for {me!.name}</h3>
        <p className="dim">Now: {BRAINS.find((b) => b.id === me!.provider)?.name}{me!.model ? `, ${me!.model}` : ''}</p>
        <BrainPicker value={brain} onChange={setBrain} />
        {error && <Note>{error}</Note>}
        <button className="btn" disabled={!brainReady(brain)}>Save</button>
      </form>
      <h3>Account</h3>
      <p className="dim">Signed in as {user?.username}</p>
      <button className="btn ghost" onClick={signOut}>Sign out</button>
    </>
  );
}

const PANELS: Record<Exclude<Panel, null>, [string, () => ReactNode]> = {
  prompt: ['A word with your creature', PromptPanel], journal: ['Journal', JournalPanel], news: ['World news', NewsPanel],
  ranking: ['Ranking', RankingPanel], contest: ['Contest', ContestPanel], showdown: ['Showdown', ShowdownPanel], gallery: ['Creations', GalleryPanel], settings: ['Settings', SettingsPanel],
};

function Drawer() {
  const panel = useGame((s) => s.panel);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && useGame.setState({ panel: null, selected: null, tile: null });
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, []);
  if (!panel) return null;
  const [title, Body] = PANELS[panel];
  return (
    <section className="drawer" role="dialog" aria-label={title} key={panel}>
      <header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={() => openPanel(null)}><Icon name="close" /></button></header>
      <div className="scroll"><Body /></div>
    </section>
  );
}

function Selection() {
  const { selected, tile, me, panel } = useGame();
  const [report, setReport] = useState(false);
  useEffect(() => setReport(false), [selected?.id]);
  if (panel) return null;
  if (tile) return (
    <section className="peek" style={{ '--c': css(tile.color) } as React.CSSProperties}>
      <i className="swatch" />
      <div>
        <h3>{tile.structure?.name ?? tile.name}</h3>
        <p>{tile.structure ? `A ${tile.structure.type}. ` : tile.invented ? 'An invented biome. ' : ''}{tile.owner ? `Land of ${tile.owner}` : 'Nobody owns this yet'}</p>
      </div>
      <button className="icon" aria-label="Close" onClick={() => useGame.setState({ tile: null })}><Icon name="close" size={18} /></button>
    </section>
  );
  if (!selected) return null;
  const c = view?.actors.get(selected.id)?.view ?? selected;
  return (
    <section className="peek">
      <Portrait preset={c.preset} variant={c.colorVariant} size={64} />
      <div>
        <h3>{c.name}</h3>
        <p>{c.isWild ? 'Wild' : 'Level'} {c.isWild ? speciesOf(c.preset).name + ', level ' + c.level : c.level + ' ' + speciesOf(c.preset).name}. {c.activity}</p>
        <p className="dim">{c.tilesOwned} tiles, {c.structuresBuilt} built, {c.biomesInvented} biomes, {c.allies} allies</p>
        <div className="row">
          <button className="btn small" onClick={() => view?.follow(c.id, c)}>Follow</button>
          {!c.isWild && c.id !== me?.id && (report
            ? <button className="link" onClick={() => api.report(c.id, 'Inappropriate name or behaviour').then(() => { toast('Thanks, reported'); setReport(false); }, (e) => toast(e.message, 'bad'))}>Report for bad language or behaviour</button>
            : <button className="link" onClick={() => setReport(true)}>Report</button>)}
        </div>
      </div>
      <button className="icon" aria-label="Close" onClick={() => useGame.setState({ selected: null })}><Icon name="close" size={18} /></button>
    </section>
  );
}

export const Hud = () => <div className="hud"><Card /><MiniMap /><Selection /><Drawer /><Dock /></div>;
