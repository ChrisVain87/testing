import { decrypt, encrypt } from '../src/common/crypto';
import { label } from '../src/common/text';
import { instinctPlan } from '../src/llm/instinct';
import { recall } from '../src/llm/memory';
import { parsePlan, toAction } from '../src/llm/plan';
import { findPath } from '../src/simulation/pathfinder';
import { TerrainGenerator, TERRAIN } from '../src/world/terrain';

describe('plans from a model', () => {
  it('reads JSON wrapped in prose or code fences', () => {
    const p = parsePlan('Sure!\n```json\n{"summary":"hi","actions":[{"type":"rest","minutes":2}]}\n```', 'm');
    expect(p.actions).toEqual([{ type: 'rest', minutes: 2, say: undefined }]);
  });
  it('accepts nested params and clamps wild numbers', () => {
    expect(toAction({ type: 'claim_land', params: { radius: 9999 } })).toMatchObject({ radius: 8 });
    expect(toAction({ type: 'explore', distance: 'NaN', direction: 'up' })).toMatchObject({ distance: 60, direction: 'random' });
    expect(toAction({ type: 'invent_biome', name: 'Fog', color: '#ff0000' })).toMatchObject({ color: 0xff0000, base: 'grass' });
  });
  it('drops actions it does not know', () => {
    expect(toAction({ type: 'delete_world' })).toBeNull();
    expect(toAction({ type: 'build_structure', structure: 'constructor' })).toBeNull();
    expect(toAction({ type: 'move_to', x: 4 })).toBeNull();
    expect(() => parsePlan('{"actions":[{"type":"nope"}]}', 'm')).toThrow();
    expect(() => parsePlan('no json here', 'm')).toThrow();
  });
  it('never lets offensive names into the world', () => {
    expect(label('fuck land', 28, 'Nameless')).toBe('Nameless');
    expect(label('<b>Fog</b>', 28, '')).not.toContain('<');
  });
});

describe('instinct', () => {
  it('follows what the prompt is mostly about', () => {
    const prompt = 'You are a dreamy inventor. Travel somewhere empty and invent strange biomes.';
    for (let i = 0; i < 20; i++) expect(instinctPlan(prompt, []).actions.some((a) => a.type === 'invent_biome')).toBe(true);
  });
});

describe('memory', () => {
  it('prefers what the player is talking about', () => {
    const at = new Date();
    const row = (content: string) => ({ content, category: 'x', importance: 5, createdAt: at });
    const rows = [row('Claimed forty tiles'), row('Built a lighthouse near Clover'), row('Traded with Fizz')];
    expect(recall(rows, 'please finish the lighthouse', 1)[0].content).toContain('lighthouse');
  });
});

describe('pathfinder', () => {
  it('walks around a lake instead of through it', () => {
    const lake = (x: number, y: number) => (x >= 3 && x <= 6 && Math.abs(y) <= 3 ? 50 : 1);
    const path = findPath({ x: 0, y: 0 }, { x: 10, y: 0 }, lake);
    expect(path.at(-1)).toEqual({ x: 10, y: 0 });
    expect(path.every((p) => lake(p.x, p.y) === 1)).toBe(true);
  });
  it('gives up gracefully when there is no way through', () => {
    const wall = (x: number) => (x === 5 ? Infinity : 1);
    expect(findPath({ x: 0, y: 0 }, { x: 10, y: 0 }, wall, 500).every((p) => p.x < 5)).toBe(true);
  });
});

describe('terrain', () => {
  it('is the same for the same seed and different for another', () => {
    const map = (seed: number) => {
      const g = new TerrainGenerator(seed);
      return Array.from({ length: 900 }, (_, i) => g.sample((i % 30) * 9, Math.floor(i / 30) * 9).height).join();
    };
    expect(map(7)).toBe(map(7));
    expect(map(7)).not.toBe(map(8));
  });
  it('offers variety, with land at the centre', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const g = new TerrainGenerator(seed);
      const seen = new Set<string>();
      for (let y = -600; y < 600; y += 12) for (let x = -600; x < 600; x += 12) seen.add(g.sample(x, y).type);
      expect(seen.size).toBeGreaterThanOrEqual(8);
      expect([...seen].every((t) => TERRAIN.includes(t as never))).toBe(true);
    }
  });
});

describe('API keys', () => {
  it('survive a round trip and reject tampering', () => {
    const sealed = encrypt('sk-secret', 'k');
    expect(sealed).not.toContain('secret');
    expect(decrypt(sealed, 'k')).toBe('sk-secret');
    expect(() => decrypt(sealed, 'other')).toThrow();
  });
});
