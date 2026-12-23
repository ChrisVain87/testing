export interface Judged { id: string; stars: number[]; createdAt: Date }
export interface Result { id: string; score: number | null; votes: number; rank: number | null }

/** Counts as this many average votes, so one lone five does not beat twenty fours */
const PRIOR = 3;

/** Average stars, pulled towards the overall average while there are few votes. Equal scores share a place. */
export function judge(entries: Judged[]): Result[] {
  const all = entries.flatMap((e) => e.stars);
  const mean = all.length ? all.reduce((a, b) => a + b, 0) / all.length : 0;
  const scored = entries.map((e) => ({
    id: e.id, votes: e.stars.length,
    score: e.stars.length ? Math.round(((e.stars.reduce((a, b) => a + b, 0) + PRIOR * mean) / (e.stars.length + PRIOR)) * 1000) / 1000 : null,
  })).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.votes - a.votes);
  return scored.map((e) => ({
    ...e, rank: e.score === null ? null : 1 + scored.filter((o) => o.score !== null && (o.score > e.score! || (o.score === e.score && o.votes > e.votes))).length,
  }));
}

/** A different but steady order for every voter, so nobody profits from being listed first. */
export function shuffled<T extends { id: string }>(list: T[], who: string): T[] {
  const key = (id: string) => { let h = 2166136261; for (const c of who + id) h = Math.imul(h ^ c.charCodeAt(0), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822519); return (h ^ (h >>> 13)) >>> 0; };
  return [...list].sort((a, b) => key(a.id) - key(b.id));
}
