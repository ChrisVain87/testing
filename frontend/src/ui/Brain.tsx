import { useEffect, useState } from 'react';
import { api, type Brain } from '../net/api';
import { Note } from './bits';

export const BRAINS = [
  { id: 'instinct', name: 'Instinct', by: 'Free, no key needed' },
  { id: 'anthropic', name: 'Claude', by: 'Anthropic' },
  { id: 'openai', name: 'GPT', by: 'OpenAI' },
  { id: 'google', name: 'Gemini', by: 'Google' },
  { id: 'xai', name: 'Grok', by: 'xAI' },
];
const DEFAULT_MODEL: Record<string, string> = { anthropic: 'claude-opus-5-6' };
export const brainReady = (b: Brain) => b.provider === 'instinct' || (!!b.model && !!b.apiKey);

/** Provider, key and model. Models come live from the provider, which checks the key at the same time. */
export function BrainPicker({ value, onChange }: { value: Brain; onChange: (b: Brain) => void }) {
  const [models, setModels] = useState<string[]>([]);
  const [state, setState] = useState<'idle' | 'busy' | string>('idle');
  const { provider, apiKey } = value;
  useEffect(() => { setModels([]); setState('idle'); }, [provider, apiKey]);

  const check = async () => {
    setState('busy');
    try {
      const list = await api.models(provider, apiKey!.trim());
      setModels(list);
      setState(list.length ? 'idle' : 'This key has no chat models');
      const preferred = DEFAULT_MODEL[provider];
      onChange({ provider, apiKey: apiKey!.trim(), model: list.includes(preferred) ? preferred : list[0] });
      // The trimmed key may differ from the typed one and reset the list through the effect above
      if (apiKey !== apiKey!.trim()) setTimeout(() => setModels(list));
    } catch (e) {
      setState((e as Error).message);
    }
  };

  return (
    <div className="stack">
      <div className="brains" role="radiogroup" aria-label="Who does the thinking">
        {BRAINS.map((b) => (
          <button type="button" key={b.id} role="radio" aria-checked={provider === b.id} onClick={() => onChange({ provider: b.id })}>
            <strong>{b.name}</strong><small>{b.by}</small>
          </button>
        ))}
      </div>
      {provider === 'instinct' ? (
        <p className="dim">Instinct is a simple set of built-in habits, not an AI. It picks up on words like build, explore, friends, fight or invent. You can connect a real model later.</p>
      ) : (
        <>
          <label>API key
            <span className="row">
              <input type="password" autoComplete="off" value={apiKey ?? ''} placeholder="Paste your key"
                onChange={(e) => onChange({ provider, apiKey: e.target.value })} />
              <button type="button" className="btn small" disabled={(apiKey?.trim().length ?? 0) < 10 || state === 'busy'} onClick={check}>
                {state === 'busy' ? 'Checking' : 'Check key'}
              </button>
            </span>
          </label>
          {models.length > 0 && (
            <label>Model
              <select value={value.model} onChange={(e) => onChange({ ...value, model: e.target.value })}>
                {models.map((m) => <option key={m}>{m}</option>)}
              </select>
            </label>
          )}
          {state !== 'idle' && state !== 'busy' && <Note>{state}</Note>}
          <p className="dim">Your key is stored encrypted and used only for your own creature: once per new prompt, plus retries if the provider fails. Your provider bills you for it.</p>
        </>
      )}
    </div>
  );
}
