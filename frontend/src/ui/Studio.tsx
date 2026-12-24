import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../net/api';
import { go, heart, leave, openStudio, remix, share, visitSlug, toast, useGame, view } from '../state';
import type { BuildView, Contest, Estimate, Placement } from '../types';
import { ACCEPT } from '../world/formats';
import type { Tool } from '../world/view';
import { CrewAtWork, CrewLog } from './Crew';
import { countdown, Icon, Medals, Note, Portrait, useNow } from './bits';

const LEVELS = [
  { name: 'Sketch', text: 'One go' },
  { name: 'Careful', text: 'Checks its work once' },
  { name: 'Masterpiece', text: 'Checks its work twice' },
  { name: 'Crew', text: 'A director, helpers and a judge. Best for something big' },
];
const STARTERS = ['A castle with a moat', 'A lighthouse on an island', 'A treehouse in a giant oak', 'A pirate ship in full sail', 'A temple garden with cherry trees', 'A friendly dragon'];

const money = (v: number) => (v < 0.01 ? 'under 1 cent' : v < 1 ? `${Math.round(v * 100)} cents` : `$${v.toFixed(2)}`);
const forecast = (e: Estimate) => {
  const tokens = `about ${Math.round((e.tokensIn + e.tokensOut[0]) / 1000)} to ${Math.round((e.tokensIn + e.tokensOut[1]) / 1000)} thousand tokens`;
  return e.dollars ? `Roughly ${money(e.dollars[0])} to ${money(e.dollars[1])} on your key` : `Roughly ${tokens} on your key`;
};
const word = (name: string) => name.replace(/_/g, ' ');

function Ask() {
  const { site, stage, me } = useGame();
  const [text, setText] = useState('');
  const [level, setLevel] = useState(1);
  const [error, setError] = useState('');
  const [log, setLog] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const count = site!.messages.length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [count, stage]);
  const real = !!site!.estimates;

  const send = async (e?: FormEvent, wish = text) => {
    e?.preventDefault();
    if (wish.trim().length < 3) return;
    setError('');
    try {
      const next = await api.build(wish.trim(), real && level < 3 ? level : 0, real && level === 3);
      useGame.setState({ site: next, stage: 'designing' });
      setText('');
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const busy = site!.busy;
  if (log) return <CrewLog close={() => setLog(false)} />;
  return (
    <>
      <div className="talk">
        {count === 0 && (
          <div className="hello">
            <Portrait preset={me!.preset} variant={me!.colorVariant} size={92} blink />
            <p>This spot is yours. What shall we make? It can be anything you can describe.</p>
            <div className="chips">{STARTERS.map((s) => <button key={s} onClick={() => void send(undefined, s)} disabled={busy}>{s}</button>)}</div>
          </div>
        )}
        {site!.messages.map((m) => (
          <div key={m.id} className="msg" data-role={m.role}>
            <p>{m.text}</p>
            {m.tokensOut > 0 && <small>{(m.tokensIn + m.tokensOut).toLocaleString('en')} tokens used</small>}
          </div>
        ))}
        {busy && site!.crew ? <CrewAtWork crew={site!.crew} /> : busy && (
          <p className="thinking">
            {stage.startsWith('reviewing') ? `Walking around it, ${stage.replace('reviewing', 'look')}` : 'Drawing up a plan'}<i /><i /><i />
          </p>
        )}
        {!busy && real && count > 0 && <button className="link small" onClick={() => setLog(true)}>See what your crews did</button>}
        <div ref={end} />
      </div>
      <form className="compose" onSubmit={send}>
        {error && <Note>{error}</Note>}
        {!(busy && site!.crew) && <textarea rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} aria-label="What to build or change"
          placeholder={count ? 'Make the roof blue, add a pond…' : 'Describe what you want to see here'}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />}
        {busy && site!.crew ? null : real ? (
          <>
            <div className="levels four" role="radiogroup" aria-label="How much care">
              {LEVELS.map((l, i) => <button type="button" key={l.name} role="radio" aria-checked={level === i} title={l.text} onClick={() => setLevel(i)}>{l.name}</button>)}
            </div>
            <small className="dim">{LEVELS[level].text}. {forecast(level === 3 ? site!.crewEstimate! : site!.estimates![level])}.</small>
          </>
        ) : <small className="dim">Instinct knows eight designs by heart and always starts over. Connect a real model in Settings to build anything you can describe, and change it step by step.</small>}
        {busy
          ? <button type="button" className="btn ghost" onClick={() => { void api.stopBuild(); toast('It will stop after this step'); }}><Icon name="stop" size={18} /> Stop after this step</button>
          : <button className="btn" disabled={text.trim().length < 3}>Build it</button>}
      </form>
    </>
  );
}

const SHELF_NAMES: Record<string, string> = { oak: 'Oak', pine: 'Pine', cherry: 'Cherry tree', palm: 'Palm' };
const COLOURS = ['#f8f6f1', '#24242f', '#84868f', '#d8433f', '#f28b30', '#f9cc3d', '#57b36b', '#25a097', '#3e6fd0', '#8450c4', '#f490b8', '#8a5a3c'];
const TOOLS: [Tool, string, string][] = [['translate', 'Move', 'move'], ['rotate', 'Turn', 'turn'], ['scale', 'Resize', 'resize']];

/** Everything you can do without the AI: add things, and adjust the part you clicked. */
function Hands({ run }: { run: (work: () => Promise<BuildView>) => Promise<BuildView | null> }) {
  const site = useGame((s) => s.site)!;
  const [part, setPart] = useState<string | null>(null);
  const [tool, setTool] = useState<Tool>('translate');
  const [shelf, setShelf] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState('');
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => { api.shelf().then(setShelf).catch(() => {}); }, []);

  const arrange = useCallback((name: string, h: Placement) => run(() => api.arrange(name, h)).finally(() => {
    const v = view?.plots.get(site.plot.id);
    if (v) v.hold = false;
  }), [run, site.plot.id]);
  useEffect(() => {
    if (!view) return;
    view.onPart = setPart;
    view.onArrange = (p) => void arrange(p.name, p.placement);
    return () => { if (view) { view.onPart = () => {}; view.onArrange = () => {}; } };
  }, [arrange]);
  useEffect(() => { view?.setTool(tool); }, [tool]);

  /** Select what was just added, as soon as it has arrived. */
  const add = async (work: () => Promise<BuildView>) => {
    setOpen(false);
    const next = await run(work);
    if (!next?.added) return;
    for (let i = 0; i < 150; i++) {
      if (view?.plots.get(next.plot.id)?.parts.has(next.added)) return view.choose(next.added);
      await new Promise((r) => setTimeout(r, 100));
    }
  };
  const bring = useCallback(async (list: File[]) => {
    if (!list.length) return;
    try {
      const { convert } = await import('../world/importer');
      const made = await convert(list, setProgress);
      setProgress('Adding it to your site');
      const file = await api.upload(made.name, made.glb);
      await add(() => api.addPart({ asset: file.id }));
    } catch (e) {
      toast((e as Error).message, 'bad');
    } finally {
      setProgress('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  useEffect(() => {
    const drag = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => { e.preventDefault(); setOver(false); void bring([...(e.dataTransfer?.files ?? [])]); };
    addEventListener('dragover', drag); addEventListener('dragleave', leave); addEventListener('drop', drop);
    return () => { removeEventListener('dragover', drag); removeEventListener('dragleave', leave); removeEventListener('drop', drop); };
  }, [bring]);
  const remove = () => { if (part) { const p = part; view?.choose(null); void run(() => api.removePart(p)); } };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea, select')) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && part) { e.preventDefault(); remove(); }
      if (e.key === 'Escape') view?.choose(null);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  const paint = (c?: string) => {
    const p = view?.part;
    if (!p) return;
    p.paint(c);
    void arrange(p.name, p.placement);
  };

  return (
    <>
      <section className="hands" aria-label="Adjust by hand">
        {progress ? <p className="thinking">{progress}<i /><i /><i /></p> : part ? (
          <>
            <div className="tools">
              <strong>{word(part)}</strong>
              {TOOLS.map(([id, name, icon]) => <button key={id} aria-pressed={tool === id} onClick={() => setTool(id)}><Icon name={icon} /><span>{name}</span></button>)}
              <span className="gap" />
              <button onClick={() => void add(() => api.copyPart(part))}><Icon name="copy" /><span>Copy</span></button>
              <button onClick={remove}><Icon name="bin" /><span>Remove</span></button>
              <button aria-label="Done" onClick={() => view?.choose(null)}><Icon name="check" /><span>Done</span></button>
            </div>
            <div className="colours">
              <button className="btn ghost small" onClick={() => paint()}>Original colours</button>
              {COLOURS.map((c) => <button key={c} className="dot" aria-label={`Colour ${c}`} style={{ background: c }} onClick={() => paint(c)} />)}
              <label className="dot any" title="Any colour"><input type="color" aria-label="Any colour" onChange={(e) => paint(e.target.value)} /></label>
            </div>
          </>
        ) : (
          <div className="tools idle">
            <button className="btn" onClick={() => picker.current?.click()}><Icon name="upload" size={19} /> Add a 3D file</button>
            <button className="btn ghost" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="cube" size={19} /> Add a shape</button>
            <p className="dim">{site.parts.length ? 'Click any part of your creation to move, turn, resize or recolour it.' : 'GLB, OBJ, FBX, STL, STEP and more. You can also drop files right here.'}</p>
          </div>
        )}
        {open && !part && (
          <div className="shelf">
            {shelf.map((s) => <button key={s} onClick={() => void add(() => api.addPart({ shelf: s }))}>{SHELF_NAMES[s] ?? s[0].toUpperCase() + s.slice(1)}</button>)}
            {site.assets.map((a) => (
              <span key={a.id} className="file"><button onClick={() => void add(() => api.addPart({ asset: a.id }))}>{a.name}</button><button aria-label={`Delete the file ${a.name}`} onClick={() => void run(() => api.removeFile(a.id))}><Icon name="close" size={15} /></button></span>
            ))}
          </div>
        )}
      </section>
      <input ref={picker} type="file" hidden multiple accept={ACCEPT} onChange={(e) => { void bring([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {over && <div className="drop"><p>Drop it, and it lands on your site</p></div>}
    </>
  );
}

export function Studio() {
  const site = useGame((s) => s.site);
  return site ? <Workshop /> : null;
}

function Workshop() {
  const site = useGame((s) => s.site)!;
  const [tab, setTab] = useState<'ask' | 'hands'>('ask');
  const [menu, setMenu] = useState(false);
  const run = useCallback(async (work: () => Promise<BuildView>) => {
    try {
      const next = await work();
      useGame.setState({ site: next });
      return next;
    } catch (e) {
      toast((e as Error).message, 'bad');
      return null;
    }
  }, []);
  const undo = () => { view?.choose(null); void run(api.undoBuild); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !(e.target as HTMLElement).closest('input, textarea')) { e.preventDefault(); undo(); }
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  return (
    <div className="hud workshop" data-tab={tab}>
      <section className="bench">
        <header>
          <button className="icon" aria-label="Leave the studio" onClick={leave}><Icon name="left" /></button>
          <input key={site.plot.title} defaultValue={site.plot.title} maxLength={40} aria-label="Name of your creation"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v && v !== site.plot.title) void run(() => api.renameBuild(v)); }} />
        </header>
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'ask'} onClick={() => setTab('ask')}>Ask</button>
          <button role="tab" aria-selected={tab === 'hands'} onClick={() => setTab('hands')}>By hand</button>
        </div>
        <Status run={run} />
        <Ask />
      </section>
      <Hands run={run} />
      <div className="actions">
        <button className="btn ghost" disabled={site.busy || !site.canUndo} onClick={undo}><Icon name="undo" size={19} /> Undo</button>
        <button className="btn ghost" onClick={() => share(site.plot)}><Icon name="share" size={19} /> Share</button>
        {menu
          ? <button className="btn" onClick={() => { setMenu(false); void run(api.clearBuild); }}>Clear everything</button>
          : <button className="btn ghost" disabled={site.busy} onClick={() => { setMenu(true); setTimeout(() => setMenu(false), 4000); }}>Clear</button>}
      </div>
    </div>
  );
}

/** Where this creation came from, whether others may use it, and the running contest. */
function Status({ run }: { run: (work: () => Promise<BuildView>) => Promise<BuildView | null> }) {
  const { site, contest } = useGame();
  const [busy, setBusy] = useState(false);
  const now = useNow(30_000);
  const p = site!.plot;
  const enter = async (work: () => Promise<Contest>, done: string) => {
    setBusy(true);
    try { useGame.setState({ contest: await work() }); toast(done, 'good'); } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); }
  };
  const open = contest?.stage === 'building' ? contest : null;
  return (
    <div className="status">
      {p.credit && <p>Started from <button className="link" onClick={() => void visitSlug(p.credit!.slug)}>{p.credit.title}</button> by {p.credit.owner}</p>}
      {open && !p.credit && (
        <div className="theme">
          <div><small>Contest, {countdown(open.buildUntil, now) ?? 'closing'} left</small><b>{open.theme}</b></div>
          {open.mine
            ? <button className="btn small ghost" disabled={busy} onClick={() => void enter(api.enterContest, 'Your entry is up to date')}>Update entry</button>
            : <button className="btn small" disabled={busy || site!.busy || !site!.parts.length} onClick={() => void enter(api.enterContest, 'You are in! You can update your entry until the voting starts')}>Enter</button>}
        </div>
      )}
      <label className="check"><input type="checkbox" checked={p.remixable} onChange={(e) => { const on = e.target.checked; void run(() => api.remixable(on)); }} />Others may remix this</label>
    </div>
  );
}

export function Visit() {
  const { visiting: p, me, likes } = useGame();
  const [sure, setSure] = useState(false);
  const [report, setReport] = useState(false);
  const id = p?.id;
  useEffect(() => { setSure(false); setReport(false); }, [id]);
  if (!p) return null;
  const mine = p.creatureId === me?.id;
  const loved = likes.has(p.id);
  return (
    <div className="hud">
      <section className="plaque">
        <h2>{p.title}</h2>
        <p>Made by {p.owner} <Medals won={p.medals} /></p>
        {p.credit && <p className="from">Started from <button className="link" onClick={() => void visitSlug(p.credit!.slug)}>{p.credit.title}</button> by {p.credit.owner}</p>}
        {sure ? (
          <>
            <p className="from">This puts a copy on your own site, in place of what is there now. Undo brings that back.</p>
            <div className="row">
              <button className="btn" onClick={() => void remix(p)}>Remix it</button>
              <button className="btn ghost" onClick={() => setSure(false)}>Never mind</button>
            </div>
          </>
        ) : (
          <div className="row">
            {!mine && <button className="btn ghost heart" aria-pressed={loved} aria-label={loved ? 'Take back your heart' : 'Give a heart'} onClick={() => void heart(p)}><Icon name="heart" size={21} /> {p.likes}</button>}
            {mine ? <button className="btn" onClick={openStudio}>Keep building</button>
              : !me ? <button className="btn" onClick={() => go('auth')}>Build your own</button>
                : p.remixable && p.triangles > 0 ? <button className="btn" onClick={() => setSure(true)}><Icon name="remix" size={19} /> Remix{p.remixes ? ` (${p.remixes})` : ''}</button>
                  : <button className="btn" onClick={openStudio}>Build my own</button>}
            <button className="btn ghost" onClick={() => share(p)}><Icon name="share" size={19} /> Share</button>
            <button className="btn ghost" onClick={leave}>{me ? 'Back' : 'Look around'}</button>
          </div>
        )}
        {me && !mine && !p.wild && (report
          ? <button className="link small" onClick={() => api.report(p.creatureId, `Creation ${p.slug}: inappropriate`).then(() => { toast('Thanks, reported'); setReport(false); }, (e) => toast(e.message, 'bad'))}>Yes, report this as inappropriate or stolen</button>
          : <button className="link small" onClick={() => setReport(true)}>Report</button>)}
      </section>
    </div>
  );
}
