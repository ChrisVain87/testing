import { judge, shuffled } from '../src/contest/scoring';
import { mapModels } from '../src/build/shapes';

const e = (id: string, ...stars: number[]) => ({ id, stars, createdAt: new Date() });

describe('contest results', () => {
  it('does not let one lone five beat many good votes', () => {
    const r = judge([e('lucky', 5), e('loved', 5, 5, 4, 5, 5, 4, 5), e('fine', 3, 3, 3, 2)]);
    expect(r.map((x) => [x.id, x.rank])).toEqual([['loved', 1], ['lucky', 2], ['fine', 3]]);
  });
  it('shares a place when it is a tie, and gives none without votes', () => {
    const r = judge([e('a', 4, 4), e('b', 4, 4), e('c', 1), e('unseen')]);
    expect(Object.fromEntries(r.map((x) => [x.id, x.rank]))).toEqual({ a: 1, b: 1, c: 3, unseen: null });
    expect(judge([e('x')])[0].rank).toBeNull();
  });
  it('shows every voter the same entries in a steady order of their own', () => {
    const list = Array.from({ length: 12 }, (_, i) => ({ id: `entry-${i}` }));
    const order = (who: string) => shuffled(list, who).map((x) => x.id).join();
    expect(order('ann')).toBe(order('ann'));
    expect(new Set(['ann', 'bob', 'cas', 'dee'].map(order)).size).toBe(4);
    const first = Array.from({ length: 1200 }, (_, i) => shuffled(list, `voter${i}`)[0].id);
    for (const x of list) expect(first.filter((f) => f === x.id).length).toBeGreaterThan(50);
  });
});

it('finds uploaded files however deep they are nested', () => {
  const parts = { a: [{ op: 'group', ops: [{ op: 'ring', ops: [{ op: 'model', id: 'one' }] }, { op: 'box' }] }], b: [{ op: 'model', id: 'two' }] };
  expect(JSON.stringify(mapModels(parts, (id) => id.toUpperCase()))).toBe(JSON.stringify(parts).replace('one', 'ONE').replace('two', 'TWO'));
});
