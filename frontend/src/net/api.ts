import type { CrewRun, Showdown, AssetInfo, BuildView, ChunkPayload, Contest, CreatureView, PastContest, Placement, PlotInfo, Me, Memory, TopBiome, User, WorldEvent } from '../types';

const KEY = 'creature-world';
export interface Tokens { accessToken: string; refreshToken: string }

let tokens: Tokens | null = null;
try {
  tokens = JSON.parse(localStorage.getItem(KEY) ?? 'null');
} catch { /* storage blocked: stay signed in for this visit only */ }

export const getToken = () => tokens?.accessToken;
export function setTokens(t: Tokens | null) {
  tokens = t && { accessToken: t.accessToken, refreshToken: t.refreshToken };
  try {
    if (tokens) localStorage.setItem(KEY, JSON.stringify(tokens));
    else localStorage.removeItem(KEY);
  } catch { /* see above */ }
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

let refreshing: Promise<boolean> | null = null;
/** Shared, so ten parallel 401s lead to one refresh. */
export function refresh(): Promise<boolean> {
  return (refreshing ??= (async () => {
    if (!tokens) return false;
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken: tokens.refreshToken }),
      });
      if (res.ok) setTokens(await res.json());
      else if (res.status === 401) setTokens(null);
      return res.ok;
    } catch {
      return false;
    }
  })().finally(() => { refreshing = null; }));
}

async function call<T>(method: string, path: string, body?: unknown, retry = true): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(body ? { 'content-type': body instanceof Blob ? 'model/gltf-binary' : 'application/json' } : {}),
        ...(tokens ? { authorization: `Bearer ${tokens.accessToken}` } : {}),
      },
      body: body instanceof Blob ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('The world server is not answering. Is it running?', 0);
  }
  if (res.status === 401 && tokens && retry && (await refresh())) return call(method, path, body, false);
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const message = Array.isArray(data?.message) ? data.message[0] : data?.message;
    throw new ApiError(
      res.status >= 500 ? 'The world server is not answering. Is it running?' : message ?? 'Something went wrong', res.status,
    );
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

type Session = Tokens & { user: User };
export interface Brain { provider: string; model?: string; apiKey?: string }

const game = (method: string, path: string, body?: object) => call<{ game: Showdown | null }>(method, `/showdown${path}`, body).then((r) => r.game);

export const api = {
  register: (b: { email: string; username: string; password: string; adult: boolean }) => call<Session>('POST', '/auth/register', b),
  login: (b: { email: string; password: string }) => call<Session>('POST', '/auth/login', b),
  user: () => call<User>('GET', '/auth/me'),
  confirmAdult: () => call<User>('POST', '/auth/adult'),
  me: () => call<Me>('GET', '/creatures/me'),
  create: (b: Brain & { name: string; preset: string; colorVariant: number; systemPrompt: string }) => call<Me>('POST', '/creatures', b),
  prompt: (systemPrompt: string) => call<{ promptCooldownEndsAt: string }>('PATCH', '/creatures/me/prompt', { systemPrompt }),
  brain: (b: Brain) => call<{ provider: string; model: string | null }>('PATCH', '/creatures/me/brain', b),
  memories: () => call<Memory[]>('GET', '/creatures/me/memories'),
  leaderboard: () => call<CreatureView[]>('GET', '/creatures/leaderboard'),
  models: (provider: string, apiKey: string) => call<string[]>('POST', '/llm/models', { provider, apiKey }),
  report: (creatureId: string, reason: string) => call<void>('POST', '/reports', { creatureId, reason }),
  chunks: (at: number[]) => call<ChunkPayload[]>('POST', '/world/chunks', { at }),
  plots: (sort: 'loved' | 'new') => call<PlotInfo[]>('GET', `/plots?sort=${sort}`),
  plot: (slug: string) => call<PlotInfo>('GET', `/plots/s/${encodeURIComponent(slug)}`),
  /** `at` is where the thing lives: a site, or an entry in a contest */
  scene: (at: string) => call<{ version: number; shape: number; place: Record<string, Placement> }>('GET', `${at}/scene`),
  shelf: () => call<string[]>('GET', '/plots/shelf'),
  site: () => call<BuildView>('GET', '/build'),
  build: (text: string, reviews: number, crew = false) => call<BuildView>('POST', '/build', { text, reviews, crew }),
  crewRuns: () => call<CrewRun[]>('GET', '/build/runs'),
  crewRun: (id: string) => call<CrewRun>('GET', `/build/runs/${id}`),
  stopBuild: () => call<void>('POST', '/build/stop'),
  addPart: (what: { shelf?: string; asset?: string }) => call<BuildView>('POST', '/build/parts', what),
  copyPart: (name: string) => call<BuildView>('POST', `/build/parts/${encodeURIComponent(name)}/copy`),
  arrange: (name: string, h: Placement) => call<BuildView>('PATCH', `/build/parts/${encodeURIComponent(name)}`, h),
  removePart: (name: string) => call<BuildView>('DELETE', `/build/parts/${encodeURIComponent(name)}`),
  removeFile: (id: string) => call<BuildView>('DELETE', `/build/files/${id}`),
  upload: (name: string, glb: Blob) => call<AssetInfo>('POST', `/build/files?name=${encodeURIComponent(name)}`, glb),
  likes: () => call<string[]>('GET', '/build/likes'),
  like: (id: string, on: boolean) => call<{ likes: number }>(on ? 'PUT' : 'DELETE', `/build/likes/${id}`),
  remix: (plotId: string) => call<BuildView>('POST', '/build/remix', { plotId }),
  remixable: (on: boolean) => call<BuildView>('PATCH', '/build/remixable', { on }),
  contest: () => call<{ contest: Contest | null }>('GET', '/contests/current').then((r) => r.contest),
  contestById: (id: string) => call<{ contest: Contest }>('GET', `/contests/${id}`).then((r) => r.contest),
  pastContests: () => call<PastContest[]>('GET', '/contests/past'),
  enterContest: () => call<{ contest: Contest }>('POST', '/contests/current/entry').then((r) => r.contest),
  leaveContest: () => call<{ contest: Contest }>('DELETE', '/contests/current/entry').then((r) => r.contest),
  rate: (id: string, stars: number) => call<{ stars: number }>('PUT', `/contests/entries/${id}/rating`, { stars }),
  reportEntry: (id: string, reason: string) => call<void>('POST', `/contests/entries/${id}/report`, { reason }),
  showdown: {
    mine: () => game('GET', ''), open: () => game('POST', ''), join: (code: string) => game('POST', '/join', { code }), start: () => game('POST', '/start'),
    settings: (s: { minutes?: number; theme?: string; builds?: boolean }) => game('PATCH', '', s), order: (text: string) => game('POST', '/order', { text }),
    ready: () => game('POST', '/ready'), vote: (b: { best: string | null; funny: string | null }) => game('PUT', '/vote', b),
    leave: () => call<void>('DELETE', '/showdown'), react: (kind: string) => call<void>('POST', '/showdown/react', { kind }), keep: () => call<void>('POST', '/showdown/keep'),
  },
  undoBuild: () => call<BuildView>('POST', '/build/undo'),
  clearBuild: () => call<BuildView>('DELETE', '/build'),
  renameBuild: (title: string) => call<BuildView>('PATCH', '/build', { title }),
  biomes: () => call<TopBiome[]>('GET', '/world/biomes'),
  events: () => call<WorldEvent[]>('GET', '/world/events'),
  stats: () => call<{ creatures: number; tiles: number; biomes: number; structures: number }>('GET', '/world/stats'),
};
