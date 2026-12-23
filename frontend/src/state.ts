import { create } from 'zustand';
import { api, getToken, setTokens, type Tokens } from './net/api';
import { reconnect, socket } from './net/socket';
import type { CreatureView, Me, User, Vitals, WorldEvent } from './types';
import type { TileInfo, WorldView } from './world/view';

export type Panel = 'prompt' | 'journal' | 'news' | 'ranking' | 'biomes' | 'settings' | null;
export type Phase = 'loading' | 'landing' | 'auth' | 'create' | 'game';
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
  toasts: Toast[];
  online: boolean;
}

export const useGame = create<State>(() => ({
  phase: 'loading', user: null, me: null, panel: null, selected: null, tile: null, following: null,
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
  view?.follow(me.id, me, 44);
}

export async function boot() {
  api.events().then((feed) => set({ feed })).catch(() => {});
  if (!getToken()) return go('landing');
  try {
    await enter(await api.user());
  } catch {
    // Keep the tokens: the server may just be restarting
    go('landing');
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
