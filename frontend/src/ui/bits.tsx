import { useEffect, useRef, useState, type ReactNode } from 'react';
import { drawCreature } from '../creatures/art';
import { loadFigures, portrait } from '../world/figures';

export function Portrait({ preset, variant, size, blink = false }: { preset: string; variant: number; size: number; blink?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    // The flat drawing stands in until the 3D shapes have arrived
    if (!portrait(c, preset, variant, closed)) {
      let on = true;
      drawCreature(c, preset, variant, closed);
      loadFigures().then(() => on && portrait(c, preset, variant, closed), () => {});
      return () => { on = false; };
    }
    if (size < 150 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const turn = (t: number) => { portrait(c, preset, variant, closed, 0.15 + Math.sin(t / 1500) * 0.75); raf = requestAnimationFrame(turn); };
    raf = requestAnimationFrame(turn);
    return () => cancelAnimationFrame(raf);
  }, [preset, variant, closed, size]);
  useEffect(() => {
    if (!blink) return;
    const t = setInterval(() => { setClosed(true); setTimeout(() => setClosed(false), 130); }, 3100);
    return () => clearInterval(t);
  }, [blink]);
  return <canvas ref={ref} width={size * 2} height={size * 2} style={{ width: size, height: size }} aria-hidden />;
}

const PATHS: Record<string, string> = {
  prompt: 'M4 20l1-5L16 4l4 4L9 19zM14 6l4 4', journal: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3', news: 'M4 10v4h3l7 5V5L7 10zM18 8c2 2 2 6 0 8',
  ranking: 'M7 4h10v5a5 5 0 01-10 0zM7 5H3c0 4 2 5 4 5M17 5h4c0 4-2 5-4 5M12 14v4M8 21h8M10 18h4',
  biomes: 'M12 21V11M12 13C6 13 4 9 4 5c5 0 8 3 8 8zM12 11c0-4 3-7 8-7 0 5-3 7-8 7z',
  showdown: 'M13 3L5 13h6l-1 8 8-10h-6z', crown: 'M4 18h16M4 15l-1-9 5 4 4-6 4 6 5-4-1 9z', laugh: 'M12 21a9 9 0 100-18 9 9 0 000 18zM8 13a4 4 0 008 0zM8.5 9h.01M15.5 9h.01',
  heart: 'M12 20S4 15 4 9.5A4.2 4.2 0 0112 7a4.2 4.2 0 018 2.5C20 15 12 20 12 20z', remix: 'M4 8h11a5 5 0 010 10H9M4 8l4-4M4 8l4 4', contest: 'M12 14a5 5 0 100-10 5 5 0 000 10zM8.5 13L7 21l5-3 5 3-1.5-8', right: 'M9 5l7 7-7 7',
  gallery: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 9h.01', cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9', undo: 'M9 7L4 12l5 5M4 12h10a6 6 0 010 12', share: 'M12 15V4M8 8l4-4 4 4M5 13v7h14v-7',
move: 'M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3', turn: 'M20 12a8 8 0 11-2.6-5.9M20 3v5h-5', resize: 'M4 14v6h6M20 10V4h-6M4 20L20 4', copy: 'M9 9h11v11H9zM15 9V4H4v11h5', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', upload: 'M12 16V5M7 10l5-5 5 5M4 16v4h16v-4', stop: 'M7 7h10v10H7z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', close: 'M6 6l12 12M18 6L6 18', home: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 100 8 4 4 0 000-8',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', check: 'M5 13l4 4L19 7', left: 'M15 5l-7 7 7 7',
};
export const Icon = ({ name, size = 22 }: { name: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={PATHS[name]} />
  </svg>
);

export function Bar({ label, value, max, tone }: { label: string; value: number; max: number; tone: string }) {
  return (
    <div className="bar" role="meter" aria-label={label} aria-valuenow={Math.round(value)} aria-valuemax={max}>
      <span>{label}</span>
      <i><b style={{ transform: `scaleX(${Math.min(1, value / max)})`, background: `var(--${tone})` }} /></i>
      <em>{Math.round(value)}</em>
    </div>
  );
}

/** Contest medals, gold first. Only shown when there are any. */
export const Medals = ({ won }: { won: number[] }) => (won.some(Boolean) ? (
  <span className="medals">{won.map((n, i) => n > 0 && <i key={i} data-place={i + 1} title={`${n} × ${['gold', 'silver', 'bronze'][i]}`}>{n > 1 ? n : ''}</i>)}</span>
) : null);

export const Note = ({ children }: { children: ReactNode }) => <p className="note" role="alert">{children}</p>;

/** Re-render every `ms` so countdowns and "3 min ago" stay right. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function ago(iso: string, now: number) {
  const m = Math.floor((now - Date.parse(iso)) / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.floor(m / 60)} h ago`;
  return `${Math.floor(m / 1440)} d ago`;
}

export function countdown(iso: string | null | undefined, now: number) {
  const s = iso ? Math.ceil((Date.parse(iso) - now) / 1000) : 0;
  if (s <= 0) return null;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h >= 48) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}:${String(s % 60).padStart(2, '0')}`;
}
