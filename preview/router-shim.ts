// Web preview only: a tiny stand-in for the parts of expo-router the screens use,
// so the preview can run inside a sandboxed page whose URL expo-router can't route on.
import { useEffect, useSyncExternalStore } from 'react';

export type Tab = 'index' | 'estimate' | 'trailcam' | 'log' | 'rules';
type Nav = { tab: Tab; params: Record<string, string>; n: number };
let nav: Nav = { tab: 'index', params: {}, n: 0 };
const ls = new Set<() => void>();

function go(target: string | { pathname: string; params?: Record<string, string> }) {
  const path = typeof target === 'string' ? target : target.pathname;
  const params = typeof target === 'string' ? {} : target.params ?? {};
  const tab = (path.replace(/^\//, '') || 'index') as Tab;
  nav = { tab, params, n: nav.n + 1 };
  ls.forEach((l) => l());
}

export const router = { push: go, navigate: go, replace: go, back: () => go('/') };
export const setTab = (t: Tab) => go('/' + (t === 'index' ? '' : t));
export function useNav(): Nav {
  return useSyncExternalStore((l) => { ls.add(l); return () => ls.delete(l); }, () => nav);
}
export function useLocalSearchParams<T>(): Partial<T> {
  return useNav().params as Partial<T>;
}
/** Screens mount when their tab opens, so "focus" is mount. */
export function useFocusEffect(cb: () => void | (() => void)) {
  useEffect(cb, [cb]);
}
