import type { Part } from '../build/shapes';
import { SITE } from '../build/shapes';

export interface Finding { part: string; problem: string }
export interface Inspection { boxes: Record<string, { from: number[]; to: number[] }>; findings: Finding[] }

const CELL = 1.25;
const GROUND = 0.6;
const key = (x: number, y: number, z: number) => (x + 128) * 65536 + (y + 64) * 256 + (z + 128);

/** The facts, without an opinion: what is empty, hangs in the air, or sticks out. No model needed. */
export function inspect(parts: Part[], triangles: number, notes: string[], mayFloat = false): Inspection {
  const boxes: Inspection['boxes'] = {};
  const findings: Finding[] = [];
  const cells = new Map<string, Set<number>>();
  for (const p of parts) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const mine = new Set<number>();
    for (const m of p.meshes) for (let i = 0; i + 2 < m.index.length; i += 3) {
      const [a, b, c] = [m.index[i] * 3, m.index[i + 1] * 3, m.index[i + 2] * 3];
      let long = 0;
      for (let k = 0; k < 3; k++) {
        const [u, v, w] = [m.pos[a + k], m.pos[b + k], m.pos[c + k]];
        lo[k] = Math.min(lo[k], u, v, w); hi[k] = Math.max(hi[k], u, v, w);
        long = Math.max(long, Math.abs(u - v), Math.abs(v - w), Math.abs(u - w));
      }
      // Big flat faces have corners only at the ends, so walk over them
      const n = Math.min(60, Math.max(1, Math.ceil(long / CELL)));
      for (let s = 0; s <= n; s++) for (let t = 0; t <= n - s; t++) {
        const q = [0, 1, 2].map((k) => Math.floor((m.pos[a + k] + ((m.pos[b + k] - m.pos[a + k]) * s + (m.pos[c + k] - m.pos[a + k]) * t) / n) / CELL));
        mine.add(key(q[0], q[1], q[2]));
      }
    }
    if (!mine.size) { if (!p.models.length) findings.push({ part: p.name, problem: 'is empty: none of its operations produced anything' }); continue; }
    boxes[p.name] = { from: lo.map(round), to: hi.map(round) };
    cells.set(p.name, mine);
    if (Math.max(-lo[0], hi[0], -lo[2], hi[2]) > SITE / 2 + 1) findings.push({ part: p.name, problem: `sticks out of the site, which ends at ${SITE / 2}` });
  }
  if (!mayFloat) {
    // Start with everything on the ground and add whatever touches it, until nothing changes
    const held = new Set(Object.keys(boxes).filter((n) => boxes[n].from[1] <= GROUND));
    const near = [-1, 0, 1].flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => x * 65536 + y * 256 + z)));
    const touch = (a: Set<number>, b: Set<number>) => { const [s, l] = a.size < b.size ? [a, b] : [b, a]; for (const c of s) for (const d of near) if (l.has(c + d)) return true; return false; };
    for (let grew = true; grew;) {
      grew = false;
      for (const n of Object.keys(boxes)) if (!held.has(n) && [...held].some((h) => touch(cells.get(n)!, cells.get(h)!))) { held.add(n); grew = true; }
    }
    for (const n of Object.keys(boxes)) if (!held.has(n)) findings.push({ part: n, problem: `hangs in the air: its lowest point is at y=${boxes[n].from[1]} and it touches nothing that stands on the ground` });
  }
  if (triangles > 300_000) findings.push({ part: '', problem: `is very heavy with ${Math.round(triangles / 1000)} thousand triangles` });
  for (const n of notes) if (!n.startsWith('Something sticks out')) findings.push({ part: '', problem: n });
  return { boxes, findings: findings.slice(0, 12) };
}
const round = (v: number) => Math.round(v * 10) / 10;
