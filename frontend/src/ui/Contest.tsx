import { useEffect, useState } from 'react';
import { api } from '../net/api';
import { leave, loadContest, openShow, openStudio, rate, step, toast, useGame, visitSlug } from '../state';
import type { Contest, Entry, PastContest } from '../types';
import { countdown, Icon, Note, Portrait, useNow } from './bits';

const PLACE = ['', 'Gold', 'Silver', 'Bronze'];
const Stars = ({ value, onPick }: { value: number | null; onPick?: (n: number) => void }) => (
  <div className="stars" role="radiogroup" aria-label="Your rating">
    {[1, 2, 3, 4, 5].map((n) => (
      <button key={n} role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} data-on={n <= (value ?? 0)} disabled={!onPick} onClick={() => onPick?.(n)}>
        <svg viewBox="0 0 24 24" aria-hidden><path d="M12 2.6l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5-5.8-3.1-5.8 3.1 1.1-6.5L2.6 9.4l6.5-.9z" /></svg>
      </button>
    ))}
  </div>
);

export function ContestPanel() {
  const { contest: c } = useGame();
  const now = useNow();
  const [past, setPast] = useState<PastContest[]>([]);
  const [error, setError] = useState('');
  useEffect(() => { void loadContest(); api.pastContests().then(setPast).catch((e) => setError(e.message)); }, [c?.number]);
  return (
    <>
      {c && <Current c={c} now={now} />}
      {error && <Note>{error}</Note>}
      {past.length > 0 && <h3>Earlier winners</h3>}
      <ul className="past">
        {past.map((p) => (
          <li key={p.id}>
            <button onClick={() => void openShow(p.id)}>
              <b>{p.theme}</b>
              {p.winners.length ? p.winners.map((w) => <span key={w.id}><i className="medal" data-place={w.rank} />{w.title}, by {w.owner}</span>) : <span>Nobody voted this time</span>}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Current({ c, now }: { c: Contest; now: number }) {
  const [busy, setBusy] = useState(false);
  const withdraw = async () => {
    setBusy(true);
    try { useGame.setState({ contest: await api.leaveContest() }); toast('Your entry is withdrawn'); } catch (e) { toast((e as Error).message, 'bad'); } finally { setBusy(false); }
  };
  const left = countdown(c.stage === 'building' ? c.buildUntil : c.voteUntil, now);
  const judged = c.entries.filter((e) => e.stars).length;
  const others = c.entries.filter((e) => !e.mine).length;
  return (
    <section className="contest">
      <small>{c.stage === 'building' ? `Building, ${left ?? '0:00'} left` : `Voting, ${left ?? '0:00'} left`}</small>
      <h3>{c.theme}</h3>
      <p>{c.brief}</p>
      {c.stage === 'building' ? (
        <>
          <p className="dim">{c.count === 0 ? 'Nobody has entered yet.' : c.count === 1 ? 'One entry so far.' : `${c.count} entries so far.`} They stay secret until the voting starts.</p>
          <div className="row">
            <button className="btn" onClick={() => void openStudio()}>{c.mine ? 'Improve my entry' : 'Build for this'}</button>
            {c.mine && <button className="link" disabled={busy} onClick={() => void withdraw()}>Withdraw “{c.mine.title}”</button>}
          </div>
        </>
      ) : (
        <>
          <p className="dim">You gave stars to {judged} of {others}. Makers and scores stay hidden until the end, and everyone sees a different order.</p>
          <button className="btn" onClick={() => void openShow(c, Math.max(0, c.entries.findIndex((e) => !e.stars && !e.mine)))}>{judged ? 'Continue judging' : 'Start judging'}</button>
          <Thumbs c={c} />
        </>
      )}
    </section>
  );
}
const Thumbs = ({ c }: { c: Contest }) => (
  <ul className="gallery">
    {c.entries.map((e, i) => (
      <li key={e.id}><button onClick={() => void openShow(c, i)}>
        <img src={`/api/contests/entries/${e.id}/picture.png`} alt="" width={150} height={150} loading="lazy" />
        <b>{e.title}</b><small>{e.mine ? 'Yours' : e.stars ? `You gave ${e.stars} of 5` : 'Not judged yet'}</small>
      </button></li>
    ))}
  </ul>
);

/** One entry on stage, with the others a step away. */
export function Show() {
  const { show, me } = useGame();
  const [report, setReport] = useState(false);
  const entry: Entry | undefined = show?.contest.entries[show.at];
  useEffect(() => setReport(false), [entry?.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'Escape') leave();
      if (/^[1-5]$/.test(e.key)) { const s = useGame.getState().show; if (s?.contest.stage === 'voting' && !s.contest.entries[s.at].mine) void rate(Number(e.key)); }
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, []);
  if (!show || !entry) return null;
  const { contest: c, at } = show;
  const many = c.entries.length > 1;
  return (
    <div className="hud">
      <header className="billboard"><small>{c.stage === 'finished' ? 'The results of' : 'Judging'}</small><h2>{c.theme}</h2></header>
      <section className="plaque">
        {entry.rank && entry.rank <= 3 ? <i className="medal big" data-place={entry.rank} title={PLACE[entry.rank]} /> : null}
        <h2>{entry.title}</h2>
        {c.stage === 'finished' ? (
          <>
            <p className="maker"><Portrait preset={entry.preset!} variant={entry.colorVariant!} size={30} />{entry.owner}</p>
            <p>{entry.score == null ? 'Nobody judged this one' : `${entry.rank! > 3 ? `Place ${entry.rank}, ` : `${PLACE[entry.rank!]}, `}${entry.score.toFixed(1)} stars from ${entry.votes} ${entry.votes === 1 ? 'vote' : 'votes'}`}</p>
          </>
        ) : entry.mine ? <p>This one is yours, so others decide</p>
          : me ? <Stars value={entry.stars} onPick={(n) => void rate(n)} /> : <p>Hatch a creature to judge in the next contest</p>}
        <div className="row">
          {many && <button className="btn ghost" aria-label="Previous entry" onClick={() => step(-1)}><Icon name="left" size={19} /></button>}
          {many && <span className="count">{at + 1} of {c.entries.length}</span>}
          {many && <button className="btn ghost" aria-label="Next entry" onClick={() => step(1)}><Icon name="right" size={19} /></button>}
          {entry.plot && <button className="btn" onClick={() => void visitSlug(entry.plot!)}>Visit {entry.owner}</button>}
          <button className="btn ghost" onClick={leave}>Done</button>
        </div>
        {me && !entry.mine && (report
          ? <button className="link small" onClick={() => api.reportEntry(entry.id, 'Inappropriate or stolen').then(() => { toast('Thanks, reported'); setReport(false); }, (e) => toast(e.message, 'bad'))}>Yes, report this as inappropriate or stolen</button>
          : <button className="link small" onClick={() => setReport(true)}>Report</button>)}
      </section>
    </div>
  );
}
