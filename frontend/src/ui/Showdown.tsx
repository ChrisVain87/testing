import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../net/api';
import { socket } from '../net/socket';
import { leaveShowdown, lookAt, move, openShowdown, joinShowdown, toast, useGame } from '../state';
import type { Showdown, ShowdownEntry } from '../types';
import { Icon, Portrait, useNow } from './bits';

const FACES: Record<string, string> = { laugh: '😂', wow: '😮', fire: '🔥', heart: '❤️', skull: '💀' };
const link = (g: Showdown) => `${location.origin}/?showdown=${g.code}`;

function Clock({ g }: { g: Showdown }) {
  const now = useNow(250);
  if (!g.ends) return null;
  const s = Math.max(0, Math.ceil((g.ends - now) / 1000));
  return <time className="clock" data-hurry={s <= 20}>{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</time>;
}

export function ShowdownScreen() {
  const g = useGame((s) => s.game);
  const [sure, setSure] = useState(false);
  if (!g) return null;
  const on = g.phase !== 'lobby';
  return (
    <div className="hud showdown" data-stage={g.phase}>
      <header className="billboard">
        <small>{on ? `Round ${g.round}` : 'Showdown'}</small>
        <h2>{on ? g.theme : 'Waiting for the others'}</h2>
        {on && g.twist && <p>{g.twist}</p>}
        <Clock g={g} />
      </header>
      <div className="exit">{sure
        ? <><button className="btn small" onClick={() => void leaveShowdown()}>Leave the game</button><button className="btn small ghost" onClick={() => setSure(false)}>Stay</button></>
        : <button className="icon" aria-label="Leave the showdown" onClick={() => setSure(true)}><Icon name="left" /></button>}</div>
      {g.phase !== 'lobby' && g.phase !== 'result' && <Players g={g} />}
      {g.phase === 'lobby' && <Lobby g={g} />}
      {(g.phase === 'build' || g.phase === 'finish') && <Orders g={g} />}
      {g.phase === 'reveal' && <Reveal g={g} />}
      {g.phase === 'vote' && <Vote key={g.round} g={g} />}
      {g.phase === 'result' && <Result g={g} />}
      {(g.phase === 'reveal' || g.phase === 'result') && <Reactions />}
    </div>
  );
}

const STATE = { '': '', watching: 'watching', working: 'building', thinking: 'thinking', done: 'done' };
const Players = ({ g }: { g: Showdown }) => (
  <ul className="players">
    {g.members.filter((m) => m.builds || m.me).map((m) => (
      <li key={m.id} data-state={m.state} title={`${m.name}: ${STATE[m.state]}`}><Portrait preset={m.preset} variant={m.colorVariant} size={34} /><span>{m.name}<small>{STATE[m.state]}</small></span></li>
    ))}
  </ul>
);

function Lobby({ g }: { g: Showdown }) {
  const [theme, setTheme] = useState(g.wish ?? '');
  const me = g.members.find((m) => m.me)!;
  const builders = g.members.filter((m) => m.builds).length;
  const copy = async () => { try { await navigator.clipboard.writeText(link(g)); toast('Link copied', 'good'); } catch { toast(link(g)); } };
  return (
    <section className="table">
      <div className="invite">
        <div><small>Game code</small><strong>{g.code}</strong></div>
        <button className="btn" onClick={() => void copy()}><Icon name="share" size={19} /> Copy invite link</button>
      </div>
      <ul className="seats">
        {g.members.map((m) => (
          <li key={m.id} data-builds={m.builds}>
            <Portrait preset={m.preset} variant={m.colorVariant} size={58} />
            <b>{m.name}</b><small>{!m.builds ? 'audience' : m.instinct ? 'on instinct' : m.host ? 'host' : 'ready'}</small>
          </li>
        ))}
      </ul>
      {me.instinct && me.builds && <p className="hint">Your creature runs on instinct and only knows eight designs. Connect your own AI in Settings to build whatever you say.</p>}
      <Rules g={g} theme={theme} setTheme={setTheme} />
      <div className="row">
        <button className="btn big" disabled={builders < 2} onClick={() => void move(api.showdown.start())}>{builders < 2 ? 'You need one more builder' : 'Start the round'}</button>
        <label className="check"><input type="checkbox" checked={me.builds} onChange={(e) => void move(api.showdown.settings({ builds: e.target.checked }))} />I build along</label>
      </div>
    </section>
  );
}
function Rules({ g, theme, setTheme }: { g: Showdown; theme: string; setTheme: (t: string) => void }) {
  if (!g.host) return <p className="dim">{g.minutes} minutes to build. {g.wish ? `Theme: ${g.wish}` : 'The theme is a surprise.'}</p>;
  return (
    <div className="rules">
      <div className="levels" role="radiogroup" aria-label="Building time">
        {[3, 5, 8].map((m) => <button key={m} role="radio" aria-checked={g.minutes === m} onClick={() => void move(api.showdown.settings({ minutes: m }))}>{m} minutes</button>)}
      </div>
      <input aria-label="Your own theme" placeholder="Own theme, or leave empty for a surprise" maxLength={90} value={theme} onChange={(e) => setTheme(e.target.value)}
        onBlur={() => { if (theme.trim() !== (g.wish ?? '')) void move(api.showdown.settings({ theme })); }} />
    </div>
  );
}

function Orders({ g }: { g: Showdown }) {
  const [text, setText] = useState('');
  const m = g.mine;
  if (!m) return <section className="table small"><p>You are watching this round. The creations appear when the time is up.</p></section>;
  const left = g.ordersPerRound - m.orders.length;
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (await move(api.showdown.order(text))) setText('');
  };
  return (
    <section className="table small">
      <ol className="pips" aria-label={`${left} of ${g.ordersPerRound} orders left`}>
        {Array.from({ length: g.ordersPerRound }, (_, i) => <li key={i} data-used={i < m.orders.length}><span>{m.orders[i] ?? (i === m.orders.length ? 'Your next order' : '')}</span></li>)}
      </ol>
      {m.busy ? <p className="thinking">Your creature is building<i /><i /><i /></p> : m.note && <p className="note plain">{m.note}</p>}
      {g.phase === 'finish' ? <p>Time is up. The last builds are being finished.</p>
        : m.done ? <p>All done. The reveal starts when everyone is ready.</p>
          : (
            <form onSubmit={send}>
              <textarea rows={2} maxLength={400} value={text} disabled={m.busy} onChange={(e) => setText(e.target.value)} placeholder={m.orders.length ? 'What would make it better, or funnier?' : 'What should your creature build?'}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} />
              <div className="row">
                <button className="btn" disabled={m.busy || text.trim().length < 3}>Give order ({left} left)</button>
                {m.version > 0 && <button type="button" className="btn ghost" disabled={m.busy} onClick={() => void move(api.showdown.ready())}>I am done</button>}
              </div>
            </form>
          )}
    </section>
  );
}

const Said = ({ e }: { e: ShowdownEntry }) => <ul className="said">{e.orders.map((o, i) => <li key={i}>{o}</li>)}</ul>;
function Reveal({ g }: { g: Showdown }) {
  const e = g.entries[g.at];
  if (!e) return null;
  return (
    <section className="plaque">
      <h2>{e.title}</h2>
      <p>{e.mine ? 'This one is yours. Keep a straight face.' : `Creation ${g.at + 1} of ${g.total}. Who made this?`}</p>
      <Said e={e} />
    </section>
  );
}

function Vote({ g }: { g: Showdown }) {
  const [best, setBest] = useState<string | null>(g.ballot?.best ?? null);
  const [funny, setFunny] = useState<string | null>(g.ballot?.funny ?? null);
  const others = g.entries.filter((e) => !e.mine);
  return (
    <section className="table wide">
      {!others.length ? <p>Nothing to choose from this time.</p> : (
        <>
          <ul className="gallery ballot">
            {others.map((e) => (
              <li key={e.id}>
                <button className="look" onClick={() => lookAt(e.id)} aria-label={`Look at ${e.title}`}><img src={`/api/showdown/entries/${e.id}/picture.png`} alt="" width={150} height={150} /><b>{e.title}</b></button>
                <div>
                  <button aria-pressed={best === e.id} disabled={!!g.ballot} onClick={() => setBest(best === e.id ? null : e.id)}><Icon name="crown" size={18} /> Best</button>
                  <button aria-pressed={funny === e.id} disabled={!!g.ballot} onClick={() => setFunny(funny === e.id ? null : e.id)}><Icon name="laugh" size={18} /> Funniest</button>
                </div>
              </li>
            ))}
          </ul>
          {g.ballot ? <p className="dim">Your vote is in. Waiting for {g.members.filter((m) => m.state === 'thinking').map((m) => m.name).join(', ') || 'the count'}.</p>
            : <button className="btn big" disabled={!best && !funny} onClick={() => void move(api.showdown.vote({ best, funny }))}>Vote</button>}
        </>
      )}
    </section>
  );
}

function Result({ g }: { g: Showdown }) {
  const [kept, setKept] = useState(false);
  const [theme, setTheme] = useState('');
  useEffect(() => { setKept(false); setTheme(''); }, [g.round]);
  const r = g.result!;
  const names = (ids: string[]) => ids.map((id) => g.entries.find((e) => e.id === id)).filter(Boolean).map((e) => `${e!.title} by ${e!.maker}`).join(' and ');
  const board = [...g.members].filter((m) => m.builds || m.points).sort((a, b) => b.points - a.points);
  const keep = () => api.showdown.keep().then(() => { setKept(true); toast('It now stands on your own site', 'good'); }, (e) => toast(e.message, 'bad'));
  return (
    <section className="table result">
      {!g.entries.length ? <p>Nobody finished anything. That is also a result.</p> : (
        <div className="crowns">
          <p><Icon name="crown" size={26} /><span><small>Best</small><b>{names(r.best) || 'Nobody convinced anyone'}</b></span></p>
          <p><Icon name="laugh" size={26} /><span><small>Funniest</small><b>{names(r.funny) || 'Tough crowd'}</b></span></p>
        </div>
      )}
      <ul className="look-back">{g.entries.map((e) => <li key={e.id}><button onClick={() => lookAt(e.id)}><img src={`/api/showdown/entries/${e.id}/picture.png`} alt="" width={64} height={64} /><span><b>{e.title}</b><small>{e.maker}, {e.points} {e.points === 1 ? 'point' : 'points'}</small></span></button></li>)}</ul>
      <ol className="board">{board.map((m) => <li key={m.id} data-me={m.me}><Portrait preset={m.preset} variant={m.colorVariant} size={30} /><span>{m.name}</span><b>{m.points}</b></li>)}</ol>
      {g.host && <Rules g={g} theme={theme} setTheme={setTheme} />}
      <div className="row">
        <button className="btn big" onClick={() => void move(api.showdown.start())}>Another round</button>
        {g.mine && g.mine.version > 0 && <button className="btn ghost" disabled={kept} onClick={() => void keep()}>{kept ? 'It is on your site' : 'Keep mine on my site'}</button>}
      </div>
    </section>
  );
}

function Reactions() {
  const [flying, setFlying] = useState<{ id: number; kind: string; name: string; x: number }[]>([]);
  useEffect(() => {
    let n = 0;
    const on = (r: { kind: string; name: string }) => {
      const id = ++n;
      setFlying((f) => [...f.slice(-20), { ...r, id, x: 10 + Math.random() * 80 }]);
      setTimeout(() => setFlying((f) => f.filter((x) => x.id !== id)), 2600);
    };
    socket.on('react', on);
    return () => void socket.off('react', on);
  }, []);
  return (
    <>
      <div className="flying" aria-hidden>{flying.map((f) => <span key={f.id} style={{ left: `${f.x}%` }}>{FACES[f.kind]}<small>{f.name}</small></span>)}</div>
      <div className="reactions">{Object.entries(FACES).map(([k, face]) => <button key={k} aria-label={`React with ${k}`} onClick={() => void api.showdown.react(k).catch(() => {})}>{face}</button>)}</div>
    </>
  );
}

/** In the menu of the world: start one, or join with a code. */
export function ShowdownPanel() {
  const [code, setCode] = useState('');
  return (
    <>
      <section className="contest">
        <h3>You think, it builds, they judge</h3>
        <p>Everyone gets the same theme and three orders for their creature. When the time is up, all creations go on stage and you vote for the best and the funniest.</p>
        <button className="btn" onClick={() => void openShowdown()}>Start a showdown</button>
      </section>
      <h3>Got a code?</h3>
      <form className="join" onSubmit={(e) => { e.preventDefault(); void joinShowdown(code); }}>
        <input aria-label="Game code" value={code} maxLength={5} placeholder="ABCDE" autoCapitalize="characters" autoComplete="off" onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <button className="btn" disabled={code.trim().length !== 5}>Join</button>
      </form>
    </>
  );
}
