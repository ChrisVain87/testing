import { deal } from '../src/showdown/deck';
import { tally } from '../src/showdown/tally';

describe('showdown', () => {
  it('gives two points for best and one for funniest, and lets the funny one win too', () => {
    const r = tally(['a', 'b', 'c'], [{ best: 'a', funny: 'b' }, { best: 'a', funny: 'b' }, { best: 'c', funny: null }]);
    expect(r.rows.map((x) => [x.id, x.points])).toEqual([['a', 4], ['c', 2], ['b', 2]]);
    expect([r.best, r.funny]).toEqual([['a'], ['b']]);
  });
  it('shares a tie and crowns nobody without votes', () => {
    expect(tally(['a', 'b'], [{ best: 'a', funny: null }, { best: 'b', funny: null }]).best).toEqual(['a', 'b']);
    expect(tally(['a', 'b'], [])).toMatchObject({ best: [], funny: [] });
  });
  it('does not repeat a theme until all have been used', () => {
    const used: string[] = [];
    for (let i = 0; i < 4; i++) used.push(deal(['p', 'q', 'r', 's'], used));
    expect(new Set(used).size).toBe(4);
    expect(['p', 'q', 'r', 's']).toContain(deal(['p', 'q', 'r', 's'], used));
  });
});
