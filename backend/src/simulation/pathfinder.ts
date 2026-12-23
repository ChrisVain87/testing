type Cost = (x: number, y: number) => number;
export interface Point { x: number; y: number }

const STEPS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.42], [1, -1, 1.42], [-1, 1, 1.42], [-1, -1, 1.42]];

/** Weighted A* on tiles. Falls back to the closest point it reached when the budget runs out. */
export function findPath(from: Point, to: Point, cost: Cost, budget = 6000): Point[] {
  const key = (x: number, y: number) => `${x},${y}`;
  const guess = (x: number, y: number) => {
    const dx = Math.abs(x - to.x);
    const dy = Math.abs(y - to.y);
    return Math.max(dx, dy) + 0.42 * Math.min(dx, dy);
  };
  interface Node { x: number; y: number; g: number; f: number; prev: Node | null }
  const heap: Node[] = [];
  const push = (n: Node) => {
    let i = heap.push(n) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].f <= heap[i].f) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      for (let i = 0; ; ) {
        let m = i;
        for (const k of [2 * i + 1, 2 * i + 2]) if (k < heap.length && heap[k].f < heap[m].f) m = k;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };

  const best = new Map<string, number>([[key(from.x, from.y), 0]]);
  let closest: Node = { ...from, g: 0, f: guess(from.x, from.y), prev: null };
  push(closest);
  while (heap.length && budget-- > 0) {
    const n = pop();
    if (n.g > (best.get(key(n.x, n.y)) ?? Infinity)) continue;
    if (guess(n.x, n.y) < guess(closest.x, closest.y)) closest = n;
    if (n.x === to.x && n.y === to.y) break;
    for (const [dx, dy, len] of STEPS) {
      const x = n.x + dx;
      const y = n.y + dy;
      const g = n.g + len * cost(x, y);
      if (!(g < (best.get(key(x, y)) ?? Infinity))) continue;
      best.set(key(x, y), g);
      push({ x, y, g, f: g + guess(x, y), prev: n });
    }
  }
  const path: Point[] = [];
  for (let n: Node | null = closest; n?.prev; n = n.prev) path.push({ x: n.x, y: n.y });
  return path.reverse();
}
