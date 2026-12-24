import { create } from 'zustand';
import { api, getToken, setTokens, type Tokens } from './net/api';
import { reconnect, socket } from './net/socket';
import type { BuildMessage, BuildView, CrewView, Contest, CreatureView, Showdown, Me, User, PlotInfo, Vitals, WorldEvent } from './types';
import type { TileInfo, WorldView } from './world/view';

export type Panel = 'prompt' | 'journal' | 'news' | 'ranking' | 'contest' | 'showdown' | 'gallery' | 'settings' | null;
export type Phase = 'loading' | 'landing' | 'auth' | 'create' | 'game' | 'studio' | 'visit' | 'judge' | 'adult' | 'showdown';
interface Toast { id: number; text: string; tone: 'good' | 'bad' | 'info' }

interface State {
  phase: Phase;
  user: User | null;
  me: Me | null;
  panel: Panel;
  selected: CreatureView | null;
  tile: TileInfo | null;
  following: string | null;
  feed: WorldEvent[];
  /** Your own building site, while you are in the studio */
  site: BuildView | null;
  stage: string;
  /** A creation you are looking at */
  visiting: PlotInfo | null;
  /** Creations you gave a heart */
  likes: Set<string>;
  contest: Contest | null;
  /** The contest entries you are walking past, and which one is on stage */
  show: { contest: Contest; at: number } | null;
  game: Showdown | null;
  toasts: Toast[];
  online: boolean;
}

export const useGame = create<State>(() => ({
  phase: 'loading', user: null, me: null, panel: null, selected: null, tile: null, following: null, site: null, stage: '', visiting: null, likes: new Set(), contest: null, show: null, game: null,
  feed: [], toasts: [], online: true,
}));
const set = useGame.setState;
const get = useGame.getState;

/** The one map, set as soon as it is mounted. */
export let view: WorldView | null = null;
export const setView = (v: WorldView | null) => {
  view = v;
  if (v && import.meta.env.DEV) Object.assign(window, { world: v });
};

let toastId = 0;
export function toast(text: string, tone: Toast['tone'] = 'info') {
  const id = ++toastId;
  set((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, tone }] }));
  setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 5200);
}

export const go = (phase: Phase) => set({ phase, panel: null, selected: null, tile: null });
export const openPanel = (panel: Panel) => set((s) => ({ panel: s.panel === panel ? null : panel, selected: null, tile: null }));

/** An invitation has to survive signing up and hatching a creature. */
const INVITE = 'creature-world-invite';
const invite = (code?: string | null) => { try { if (code === undefined) return sessionStorage.getItem(INVITE); if (code) sessionStorage.setItem(INVITE, code); else sessionStorage.removeItem(INVITE); } catch { /* private window */ } return null; };
export const invited = () => invite();

export async function enter(user: User) {
  set({ user });
  if (!user.adult) return go('adult');
  if (!user.hasCreature) return go('create');
  const me = await api.me();
  play(me);
}

export function play(me: Me) {
  set((s) => ({ me, user: s.user && { ...s.user, hasCreature: true } }));
  go('game');
  void loadMine();
  reconnect();
  view?.setMine(me.id);
  view?.follow(me.id, me);
  const code = invite();
  if (code) void joinShowdown(code);
  else void api.showdown.mine().then((g) => g && onGame(g)).catch(() => {});
}

// ── Showdown ────────────────────────────────────────────────

/** Take in the latest state of the game and put the right thing on stage. */
export function onGame(raw: Showdown) {
  const before = get().game;
  const game = { ...raw, ends: raw.left === null ? null : Date.now() + raw.left };
  if (get().phase !== 'showdown') go('showdown');
  set({ game });
  const at = (id: string) => `/showdown/entries/${id}`;
  if (view) view.aside = game.phase === 'result';
  if (game.phase === 'build' || game.phase === 'finish') {
    if (game.mine) view?.exhibit(game.mine.id, at(game.mine.id), game.mine.version, true); else view?.exhibit('empty', '', 0);
  } else if (game.phase === 'reveal') { const e = game.entries[game.at]; if (e) view?.exhibit(e.id, at(e.id), 1, true); }
  else if (game.phase === 'result' && before?.phase !== 'result') { const id = game.result?.best[0] ?? game.entries[0]?.id; if (id) view?.exhibit(id, at(id)); }
  else if (game.phase === 'lobby' && before?.phase !== 'lobby') view?.exhibit('empty', '', 0);
}
export const lookAt = (id: string) => view?.exhibit(id, `/showdown/entries/${id}`);
/** Every move in the game answers with the new state. */
export async function move(turn: Promise<Showdown | null>) {
  try { const g = await turn; if (g) onGame(g); return true; } catch (e) { toast((e as Error).message, 'bad'); return false; }
}
export const openShowdown = () => move(api.showdown.open());
export async function joinShowdown(code: string) { invite(null); return move(api.showdown.join(code.trim().toUpperCase())); }
export async function leaveShowdown() {
  await api.showdown.leave().catch(() => {});
  set({ game: null });
  if (view) view.aside = false;
  leave();
}

const loadMine = () => Promise.all([api.likes().then((l) => set({ likes: new Set(l) })), loadContest()]).catch(() => {});
export const loadContest = () => api.contest().then((contest) => set({ contest })).catch(() => {});

export async function boot() {
  void loadContest();
  api.events().then((feed) => set({ feed })).catch(() => {});
  const query = new URLSearchParams(location.search);
  const code = query.get('showdown');
  if (code) { invite(code.slice(0, 5)); history.replaceState(null, '', '/'); }
  const slug = query.get('plot');
  if (slug) {
    history.replaceState(null, '', '/');
    try {
      const [plot, user] = await Promise.all([api.plot(slug), getToken() ? api.user().catch(() => null) : null]);
      const me = user?.hasCreature ? await api.me().catch(() => null) : null;
      set({ user, me });
      if (me) { void loadMine(); reconnect(); view?.setMine(me.id); }
      return visit(plot);
    } catch (e) {
      toast((e as Error).message, 'bad');
    }
  }
  if (!getToken()) return go('landing');
  try {
    await enter(await api.user());
  } catch {
    // Keep the tokens: the server may just be restarting
    go('landing');
  }
}

export function visit(plot: PlotInfo) {
  go('visit');
  set({ visiting: plot });
  view?.visit(plot);
}
export const visitSlug = (slug: string) => api.plot(slug).then(visit, (e) => toast(e.message, 'bad'));
/** Back to wherever you belong: your creature, or the front page. */
export function leave() {
  const { me, user } = get();
  set({ visiting: null, site: null, show: null });
  if (me) { go('game'); goHome(); } else { go(user ? 'create' : 'landing'); view?.spectate(); }
}
export async function openStudio() {
  try {
    const site = await api.site();
    go('studio');
    set({ site, stage: site.busy ? 'designing' : '' });
    view?.visit(site.plot, true);
  } catch (e) {
    toast((e as Error).message, 'bad');
  }
}
/** Walk past the entries of a contest, one at a time. */
export async function openShow(contest: Contest | string, at = 0) {
  try {
    const c = typeof contest === 'string' ? await api.contestById(contest) : contest;
    if (!c.entries.length) return;
    go('judge');
    set({ show: { contest: c, at } });
    view?.exhibit(c.entries[at].id);
  } catch (e) {
    toast((e as Error).message, 'bad');
  }
}
export function step(by: number) {
  const { show } = get();
  if (!show) return;
  const n = show.contest.entries.length;
  const at = (show.at + by + n) % n;
  set({ show: { ...show, at } });
  view?.exhibit(show.contest.entries[at].id);
}
export async function rate(stars: number) {
  const { show, contest } = get();
  if (!show) return;
  const e = show.contest.entries[show.at];
  const mark = (c: Contest): Contest => ({ ...c, entries: c.entries.map((x) => (x.id === e.id ? { ...x, stars } : x)) });
  try {
    await api.rate(e.id, stars);
    set((s) => ({ show: s.show && { ...s.show, contest: mark(s.show.contest) }, contest: contest && contest.id === show.contest.id ? mark(contest) : s.contest }));
  } catch (err) {
    toast((err as Error).message, 'bad');
  }
}
export async function heart(p: PlotInfo) {
  if (!get().user) return go('auth');
  const on = !get().likes.has(p.id);
  const flip = (add: boolean) => set((s) => { const likes = new Set(s.likes); if (add) likes.add(p.id); else likes.delete(p.id); return { likes }; });
  flip(on);
  try {
    const { likes } = await api.like(p.id, on);
    set((s) => (s.visiting?.id === p.id ? { visiting: { ...s.visiting, likes } } : s));
  } catch (e) {
    flip(!on);
    toast((e as Error).message, 'bad');
  }
}
/** Start from somebody else's creation, on your own site. */
export async function remix(p: PlotInfo) {
  try {
    await api.remix(p.id);
    await openStudio();
    toast(`Yours to change now. ${p.owner} is credited`, 'good');
  } catch (e) {
    toast((e as Error).message, 'bad');
  }
}

export const refreshSite = () => api.site().then((site) => set((s) => (s.site ? { site } : s))).catch(() => {});
export const shareLink = (p: PlotInfo) => `${location.origin}/c/${p.slug}`;
export async function share(p: PlotInfo) {
  try {
    await navigator.clipboard.writeText(shareLink(p));
    toast('Link copied', 'good');
  } catch {
    toast(shareLink(p));
  }
}

export async function signIn(session: Tokens & { user: User }) {
  setTokens(session);
  await enter(session.user);
}

export function signOut() {
  setTokens(null);
  set({ user: null, me: null, likes: new Set() });
  go('landing');
  reconnect();
  view?.setMine(null);
  view?.spectate();
}

export const goHome = () => {
  const { me } = get();
  if (me) view?.follow(me.id, me);
};

socket.on('me', (v: Vitals) => set((s) => (s.me ? { me: { ...s.me, ...v } } : s)));
socket.on('event', (e: WorldEvent) => {
  const { me } = get();
  set((s) => ({ feed: [e, ...s.feed].slice(0, 60) }));
  if (e.creatureId === me?.id && get().phase !== 'showdown') toast(e.text, 'good');
});
socket.on('build', (e: { stage: string; round?: number; of?: number; message?: BuildMessage; crew?: CrewView }) => {
  if (e.message) {
    const m = e.message;
    if (get().phase !== 'studio') toast(m.text, 'good');
    set((s) => (s.site && !s.site.messages.some((o) => o.id === m.id) ? { site: { ...s.site, messages: [...s.site.messages, m] } } : s));
  } else if (e.crew) {
    const { crew } = e;
    set((s) => ({ stage: 'crew', site: s.site && { ...s.site, busy: true, crew } }));
  } else if (e.stage === 'done') {
    set({ stage: '' });
    void refreshSite();
  } else set((s) => ({ stage: e.stage === 'reviewing' ? `reviewing ${e.round} of ${e.of}` : e.stage, site: s.site && { ...s.site, busy: true } }));
});
socket.on('plan', (p: { ok: boolean; reason?: string }) => {
  if (p.ok) {
    toast('A new plan is ready', 'good');
    set((s) => (s.me ? { me: { ...s.me, planError: null } } : s));
  } else {
    toast(`No plan this time. ${p.reason}`, 'bad');
    set((s) => (s.me ? { me: { ...s.me, planError: p.reason ?? null, promptCooldownEndsAt: null } } : s));
  }
});
socket.on('contest', loadContest);
socket.on('showdown', (g: Showdown) => { if (get().phase === 'showdown') onGame(g); });
socket.on('plot', ({ plot }: { plot: PlotInfo }) => set((s) => ({
  ...(s.visiting?.id === plot.id && { visiting: plot }), ...(s.site?.plot.id === plot.id && { site: { ...s.site, plot } }),
})));
socket.on('connect', () => {
  set({ online: true });
  // Catch up with whatever happened while we were away
  if (get().phase === 'showdown') void api.showdown.mine().then((g) => { if (g) onGame(g); else { toast('That showdown has ended'); set({ game: null }); leave(); } }).catch(() => {});
});
socket.on('disconnect', (why) => { if (why !== 'io client disconnect') set({ online: false }); });
