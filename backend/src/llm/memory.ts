export interface MemoryRow { content: string; category: string; importance: number; createdAt: Date }

const words = (text: string) => new Set(text.toLowerCase().match(/\p{L}{4,}/gu) ?? []);

/**
 * Pick the memories worth telling the model about: important, recent and related to
 * what the player is asking for now. Plain word overlap, so it works for every
 * provider without needing a separate embeddings key.
 */
export function recall<T extends MemoryRow>(rows: T[], prompt: string, count = 8, now = Date.now()): T[] {
  const topic = words(prompt);
  const score = (m: T) => {
    const w = words(m.content);
    const overlap = [...w].filter((x) => topic.has(x)).length / Math.max(3, Math.min(w.size, 12));
    const ageHours = (now - m.createdAt.getTime()) / 3_600_000;
    return m.importance / 10 + overlap * 1.5 + Math.exp(-ageHours / 48);
  };
  return rows
    .map((row) => ({ row, s: score(row) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, count)
    .map((r) => r.row);
}
