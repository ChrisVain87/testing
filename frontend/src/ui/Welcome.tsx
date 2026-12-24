import { useEffect, useState, type FormEvent } from 'react';
import { SPECIES, speciesOf } from '../creatures/species';
import { api, type Brain } from '../net/api';
import { enter, go, invited, openShow, play, signIn, signOut, useGame } from '../state';
import { BrainPicker, BRAINS, brainReady } from './Brain';
import { Icon, Note, Portrait } from './bits';

export function Landing() {
  const { user, online, contest } = useGame();
  const [stats, setStats] = useState<{ creatures: number; tiles: number; biomes: number } | null>(null);
  useEffect(() => {
    const load = () => api.stats().then(setStats).catch(() => {});
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, []);
  return (
    <main className="landing">
      <h1>Creature<br />World</h1>
      <p className="lead">{invited() ? 'You are invited to a showdown. Same theme, three orders, a few minutes. Your creature builds it, your friends judge it.' : 'You think it up, your creature builds it in 3D, your friends judge it. Challenge them to a showdown, or build something lasting in a world everyone can visit.'}</p>
      <div className="row">
        <button className="btn big" onClick={() => (user ? go('create') : go('auth'))}>{invited() ? 'Join the showdown' : 'Hatch a creature'}</button>
        {!user && <button className="btn ghost big" onClick={() => go('auth')}>Sign in</button>}
      </div>
      <p className="live">
        {stats && online
          ? <><b>{stats.creatures}</b> creatures out there right now, on <b>{stats.tiles.toLocaleString('en')}</b> tiles of claimed land, with <b>{stats.biomes}</b> invented biomes.</>
          : 'Looking for the world server…'}
      </p>
      {contest && (
        <p className="live">Contest: <b>{contest.theme}</b>. {contest.stage === 'voting' && contest.entries.length > 0
          ? <button className="link" onClick={() => void openShow(contest)}>See the entries</button> : 'Join in with your own creature.'}</p>
      )}
      <p className="live">For ages 18 and up.</p>
    </main>
  );
}

export function Auth() {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError('');
    try {
      await signIn(await (mode === 'login'
        ? api.login({ email: f.email, password: f.password })
        : api.register({ email: f.email, username: f.username, password: f.password, adult: f.adult === 'on' })));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <main className="sheet narrow">
      <button className="icon back" aria-label="Back" onClick={() => go('landing')}><Icon name="left" /></button>
      <h2>{mode === 'login' ? 'Welcome back' : 'First, a name for you'}</h2>
      <form className="stack" onSubmit={submit}>
        {mode === 'register' && (
          <label>Username<input name="username" autoComplete="username" required minLength={3} maxLength={20} pattern="[a-zA-Z0-9_]+" title="Letters, numbers and underscores" /></label>
        )}
        <label>Email<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" required minLength={mode === 'register' ? 8 : 1} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        {mode === 'register' && <label className="check"><input name="adult" type="checkbox" required />I am 18 or older</label>}
        {error && <Note>{error}</Note>}
        <button className="btn big" disabled={busy}>{mode === 'login' ? 'Sign in' : 'Create account'}</button>
      </form>
      <p className="dim">
        {mode === 'login' ? 'New here? ' : 'Been here before? '}
        <button className="link" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}>{mode === 'login' ? 'Create an account' : 'Sign in'}</button>
      </p>
    </main>
  );
}

/** For accounts from before we asked. */
export function Adult() {
  const [error, setError] = useState('');
  return (
    <main className="sheet narrow">
      <h2>One question first</h2>
      <p>Creature World is now made for adults. Are you 18 or older?</p>
      {error && <Note>{error}</Note>}
      <div className="row">
        <button className="btn big" onClick={() => api.confirmAdult().then(enter).catch((e) => setError(e.message))}>Yes, I am</button>
        <button className="btn ghost big" onClick={signOut}>No</button>
      </div>
    </main>
  );
}

export const IDEAS = [
  { title: 'The architect', text: 'You are a proud little architect. Build a cosy village with a market, a library and one tower that is far too tall. Be welcoming to visitors, but fussy about where they put their feet.' },
  { title: 'The dreamer', text: 'You are a dreamy inventor who finds ordinary grass a missed opportunity. Travel somewhere empty and invent strange, gentle biomes with odd names. Explain them badly.' },
  { title: 'The diplomat', text: 'You want everyone to be friends, whether they like it or not. Visit every creature you can find, trade snacks, form alliances, and never start a fight.' },
  { title: 'The conqueror', text: 'You are very small and very ambitious. Claim as much land as you can, guard it with towers, and speak about yourself in the third person.' },
];

export function Create() {
  const [step, setStep] = useState(0);
  const [preset, setPreset] = useState(() => SPECIES[Math.floor(Math.random() * SPECIES.length)].id);
  const [colorVariant, setVariant] = useState(0);
  const [name, setName] = useState('');
  const [systemPrompt, setPrompt] = useState(IDEAS[0].text);
  const [brain, setBrain] = useState<Brain>({ provider: 'instinct' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const s = speciesOf(preset);
  const ready = [name.trim().length > 0, systemPrompt.trim().length >= 10, brainReady(brain)][step];

  const next = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    if (step < 2) return setStep(step + 1);
    setBusy(true);
    setError('');
    try {
      play(await api.create({ name: name.trim(), preset, colorVariant, systemPrompt: systemPrompt.trim(), ...brain }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="sheet hatch">
      <div className="stage" style={{ '--skin': s.skins[colorVariant][1] } as React.CSSProperties}>
        <div key={preset} className="bounce"><Portrait preset={preset} variant={colorVariant} size={190} blink /></div>
        <strong>{name.trim() || s.name}</strong>
        <span>{s.trait}</span>
      </div>
      <form className="stack" onSubmit={next}>
        <h2>{['Who hatches?', `What should ${name.trim()} be like?`, `Who thinks for ${name.trim()}?`][step]}</h2>
        {step === 0 && (
          <>
            <div className="species" role="radiogroup" aria-label="Species">
              {SPECIES.map((sp) => (
                <button type="button" key={sp.id} role="radio" aria-checked={sp.id === preset} aria-label={sp.name} title={sp.name} onClick={() => setPreset(sp.id)}>
                  <Portrait preset={sp.id} variant={sp.id === preset ? colorVariant : 0} size={58} />
                </button>
              ))}
            </div>
            <div className="skins" role="radiogroup" aria-label="Colour">
              {s.skins.map((skin, i) => (
                <button type="button" key={i} role="radio" aria-checked={i === colorVariant} aria-label={`Colour ${i + 1}`}
                  style={{ background: `linear-gradient(135deg, ${skin[0]} 55%, ${skin[2]} 55%)` }} onClick={() => setVariant(i)} />
              ))}
            </div>
            <label>Name<input value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder="Up to 20 characters" /></label>
          </>
        )}
        {step === 1 && (
          <>
            <div className="chips">
              {IDEAS.map((i) => <button type="button" key={i.title} aria-pressed={systemPrompt === i.text} onClick={() => setPrompt(i.text)}>{i.title}</button>)}
            </div>
            <label>Character and orders
              <textarea rows={7} maxLength={2000} value={systemPrompt} onChange={(e) => setPrompt(e.target.value)} />
            </label>
            <p className="dim">This is all the control you get for the next four hours, so say what matters.</p>
          </>
        )}
        {step === 2 && <BrainPicker value={brain} onChange={setBrain} />}
        {error && <Note>{error}</Note>}
        <div className="row spread">
          {step > 0
            ? <button type="button" className="btn ghost" onClick={() => setStep(step - 1)}>Back</button>
            : <button type="button" className="link" onClick={signOut}>Sign out</button>}
          <button className="btn big" disabled={!ready || busy}>
            {step < 2 ? 'Next' : busy ? 'Hatching' : `Hatch with ${BRAINS.find((b) => b.id === brain.provider)!.name}`}
          </button>
        </div>
      </form>
    </main>
  );
}
