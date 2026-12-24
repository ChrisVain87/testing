import { label } from '../common/text';
import { isTerrain, TERRAIN, Terrain } from '../world/terrain';

export const STRUCTURES: Record<string, number> = {
  hut: 10, tower: 30, bridge: 15, wall: 8, farm: 25, mine: 30,
  library: 40, market: 45, portal: 60, beacon: 20, statue: 25,
};
export const DIRECTIONS = ['north', 'east', 'south', 'west', 'random'] as const;

export type Action = { say?: string; done?: boolean } & (
  | { type: 'move_to'; x: number; y: number }
  | { type: 'explore'; direction: (typeof DIRECTIONS)[number]; distance: number }
  | { type: 'claim_land'; radius: number }
  | { type: 'build_structure'; structure: string; name?: string; x?: number; y?: number }
  | { type: 'terraform'; terrain: Terrain; radius: number; x?: number; y?: number }
  | { type: 'invent_biome'; name: string; base: Terrain; color: number; description: string; radius: number }
  | { type: 'interact'; creatureId: string; intent: 'ally' | 'trade' | 'fight' }
  | { type: 'gather'; resource: 'food' | 'materials' | 'energy' }
  | { type: 'rest'; minutes: number }
);

export interface Plan {
  summary: string;
  goal: string;
  mood: string;
  actions: Action[];
  createdAt: string;
  source: string;
}

const LIMIT = 2_000_000_000 / 64;

function num(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? Math.round(Math.min(max, Math.max(min, n))) : fallback;
}
const maybe = (v: unknown) => (v === undefined || v === null ? undefined : num(v, -LIMIT, LIMIT, 0));

function color(v: unknown): number {
  if (typeof v === 'string' && /^#?[0-9a-f]{6}$/i.test(v)) return parseInt(v.replace('#', ''), 16);
  return num(v, 0, 0xffffff, 0xff8ad8);
}

/** Models write whatever they like; only well-formed, bounded actions get through. */
export function toAction(raw: any): Action | null {
  if (!raw || typeof raw !== 'object') return null;
  // Tolerate both {type, x} and {type, params: {x}}
  const a = { ...(typeof raw.params === 'object' ? raw.params : {}), ...raw };
  const say = label(a.say, 90, '') || undefined;
  switch (a.type) {
    case 'move_to':
      if (maybe(a.x) === undefined || maybe(a.y) === undefined) return null;
      return { type: a.type, say, x: maybe(a.x)!, y: maybe(a.y)! };
    case 'explore':
      return {
        type: a.type, say, distance: num(a.distance, 10, 200, 60),
        direction: DIRECTIONS.includes(a.direction) ? a.direction : 'random',
      };
    case 'claim_land':
      return { type: a.type, say, radius: num(a.radius, 1, 8, 4) };
    case 'build_structure':
      if (!Object.hasOwn(STRUCTURES, a.structure)) return null;
      return { type: a.type, say, structure: a.structure, name: label(a.name, 32, '') || undefined, x: maybe(a.x), y: maybe(a.y) };
    case 'terraform':
      if (!isTerrain(a.terrain)) return null;
      return { type: a.type, say, terrain: a.terrain, radius: num(a.radius, 0, 5, 2), x: maybe(a.x), y: maybe(a.y) };
    case 'invent_biome': {
      const name = label(a.name, 28, '');
      if (!name) return null;
      return {
        type: a.type, say, name, base: isTerrain(a.base) ? a.base : 'grass', color: color(a.color),
        description: label(a.description, 160, 'Nobody has described this place yet.'), radius: num(a.radius, 3, 9, 6),
      };
    }
    case 'interact':
      if (typeof a.creatureId !== 'string') return null;
      return { type: a.type, say, creatureId: a.creatureId.slice(0, 40), intent: ['ally', 'trade', 'fight'].includes(a.intent) ? a.intent : 'trade' };
    case 'gather':
      return { type: a.type, say, resource: ['food', 'materials', 'energy'].includes(a.resource) ? a.resource : 'food' };
    case 'rest':
      return { type: a.type, say, minutes: num(a.minutes, 1, 10, 2) };
    default:
      return null;
  }
}

/** Pull the plan out of a model reply. Throws when there is nothing usable in it. */
export function parsePlan(reply: string, source: string): Plan {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('The model did not answer with JSON');
  const raw = JSON.parse(reply.slice(start, end + 1));
  const actions = (Array.isArray(raw.actions) ? raw.actions : []).slice(0, 20).map(toAction).filter(Boolean) as Action[];
  if (!actions.length) throw new Error('The model answered without any usable action');
  return {
    summary: label(raw.summary, 220, 'Going with the flow.'),
    goal: label(raw.goal, 140, 'See what happens'),
    mood: label(raw.mood, 40, 'curious'),
    actions, source, createdAt: new Date().toISOString(),
  };
}

export const terrainList = TERRAIN.join(', ');
