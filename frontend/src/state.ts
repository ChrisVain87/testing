import { create } from 'zustand';
import { api, getToken, setTokens, type Tokens } from './net/api';
import { reconnect, socket } from './net/socket';
import type { BuildMessage, BuildView, CreatureView, Me, User, PlotInfo, Vitals, WorldEvent } from './types';
import type { TileInfo, WorldView } from './world/view';

export type Panel = 'prompt' | 'journal' | 'news' | 'ranking' | 'biomes' | 'gallery' | 'settings' | null;
export type Phase = 'loading' | 'landing' | 'auth' | 'create' | 'game' | 'studio' | 'visit';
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
  toasts: Toast[];
  online: boolean;
}

export const useGame = create<State>(() => ({
  phase: 'loading', user: null, me: null, panel: null, selected: null, tile: null, following: null, site: null, stage: '', visiting: null,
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

async function enter(user: User) {
  set({ user });
  if (!user.hasCreature) return go('create');
  const me = await api.me();
  play(me);
}

export function play(me: Me) {
  set((s) => ({ me, user: s.user && { ...s.user, hasCreature: true } }));
  go('game');
  reconnect();
  view?.setMine(me.id);
  view?.follow(me.id, me);
}

export async function boot() {
  api.events().then((feed) => set({ feed })).catch(() => {});
  const slug = new URLSearchParams(location.search).get('plot');
  if (slug) {
    history.replaceState(null, '', '/');
    try {
      const [plot, user] = await Promise.all([api.plot(slug), getToken() ? api.user().catch(() => null) : null]);
      const me = user?.hasCreature ? await api.me().catch(() => null) : null;
      set({ user, me });
      if (me) { reconnect(); view?.setMine(me.id); }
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
/** Back to wherever you belong: your creature, or the front page. */
export function leave() {
  const { me, user } = get();
  set({ visiting: null, site: null });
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
  set({ user: null, me: null });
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
  if (e.creatureId === me?.id) toast(e.text, 'good');
});
socket.on('build', (e: { stage: string; round?: number; of?: number; message?: BuildMessage }) => {
  if (e.message) {
    const m = e.message;
    if (get().phase !== 'studio') toast(m.text, 'good');
    set((s) => (s.site && !s.site.messages.some((o) => o.id === m.id) ? { site: { ...s.site, messages: [...s.site.messages, m] } } : s));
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
socket.on('connect', () => set({ online: true }));
socket.on('disconnect', (why) => { if (why !== 'io client disconnect') set({ online: false }); });
