export interface Ballot { best: string | null; funny: string | null }
export interface Tally { id: string; best: number; funny: number; points: number }

export const BEST = 2, FUNNY = 1;
/** Two points per vote for best, one per vote for funniest. Ties are shared: everyone at the top wins. */
export function tally(entries: string[], ballots: Ballot[]) {
  const rows: Tally[] = entries.map((id) => {
    const best = ballots.filter((b) => b.best === id).length, funny = ballots.filter((b) => b.funny === id).length;
    return { id, best, funny, points: best * BEST + funny * FUNNY };
  });
  const top = (k: 'best' | 'funny') => { const most = Math.max(0, ...rows.map((r) => r[k])); return most ? rows.filter((r) => r[k] === most).map((r) => r.id) : []; };
  return { rows: [...rows].sort((a, b) => b.points - a.points || b.best - a.best), best: top('best'), funny: top('funny') };
}
