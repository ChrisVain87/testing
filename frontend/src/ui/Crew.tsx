import { useEffect, useState } from 'react';
import { api } from '../net/api';
import type { CrewRun, CrewView } from '../types';
import { ago, Icon, Note, useNow } from './bits';

const words = (parts: string[]) => parts.map((p) => p.replace(/_/g, ' ')).join(', ');
const picture = (id: string) => `/api/plots/steps/${id}/picture.png`;
const DOING: Record<string, string> = { Director: 'dividing the work', Judge: 'walking around it' };

/** The helpers, live. */
export function CrewAtWork({ crew }: { crew: CrewView }) {
  return (
    <section className="crew" aria-label="Your crew at work" aria-live="polite">
      <header><b>{crew.score === null ? 'Your crew is at work' : `Now at ${crew.score} out of 10`}</b><small>{crew.calls} of at most {crew.most} calls</small></header>
      {crew.picture && <img src={picture(crew.picture)} alt="What the judge saw last" />}
      <ul>
        {crew.agents.map((a) => (
          <li key={a.id} data-state={a.state}>
            <i /><span><b>{a.role}</b><small>{a.state === 'working' ? DOING[a.role] ?? `working on ${words(a.parts)}` : a.state === 'failed' ? 'did not manage' : a.state === 'waiting' ? 'waiting' : a.parts.length ? words(a.parts) : 'done'}</small></span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const ENDED: Record<string, string> = { good: 'Good enough to stop', rounds: 'Stopped improving', stopped: 'Stopped by you', budget: 'Budget used up', unjudged: 'Not judged', failed: 'Failed' };
/** Every run that is still kept, step by step. */
export function CrewLog({ close }: { close: () => void }) {
  const [runs, setRuns] = useState<CrewRun[] | null>(null);
  const [run, setRun] = useState<CrewRun | null>(null);
  const now = useNow(30_000);
  const [error, setError] = useState('');
  useEffect(() => { api.crewRuns().then(setRuns).catch((e) => setError(e.message)); }, []);
  const open = (id: string) => api.crewRun(id).then(setRun).catch((e) => setError(e.message));
  return (
    <div className="talk crew-log">
      <button className="link" onClick={() => (run ? setRun(null) : close())}><Icon name="left" size={16} /> {run ? 'All runs' : 'Back to building'}</button>
      {error && <Note>{error}</Note>}
      {!run && runs?.length === 0 && <p className="dim">No crew has worked here yet. Choose Crew below the text box to hire one.</p>}
      {!run && runs?.map((r) => (
        <button key={r.id} className="run" onClick={() => void open(r.id)}>
          <b>{r.title ?? r.request}</b><small>{r.score !== null ? `${r.score} out of 10, ` : ''}{r.calls} calls, {ago(r.createdAt, now)}</small>
        </button>
      ))}
      {run && (
        <>
          <h3>{run.title ?? 'Unfinished'}</h3>
          <p className="dim">{run.request}</p>
          <p><b>{ENDED[run.ended ?? ''] ?? 'Finished'}.</b> {run.verdict}</p>
          <ol className="steps">
            {run.steps!.map((s) => (
              <li key={s.id} data-ok={s.ok}>
                <b>{s.role}</b> <span>{s.text}</span>
                <small>{Math.round(s.ms / 1000)} s, {(s.tokensIn + s.tokensOut).toLocaleString('en')} tokens</small>
                {s.score !== null && <figure><img src={picture(s.id)} alt="What the judge saw" loading="lazy" /><figcaption>{s.score}</figcaption></figure>}
              </li>
            ))}
          </ol>
          <small className="dim">{(run.tokensIn + run.tokensOut).toLocaleString('en')} tokens in total</small>
        </>
      )}
    </div>
  );
}
