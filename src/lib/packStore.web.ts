// Browser preview: the page can't reach other sites, so it always uses the built-in pack.
import { useSyncExternalStore } from 'react';
import type { RulePack } from '../engine/types';
import { PACK as BUNDLED } from './pack';

export type PackSource = 'built-in' | 'downloaded';
export interface PackState { pack: RulePack; source: PackSource; lastCheck?: number; status?: string; checking: boolean }

let state: PackState = { pack: BUNDLED, source: 'built-in', checking: false };
const listeners = new Set<() => void>();
export const getPack = () => state.pack;
export function usePackState(): PackState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}
export const usePack = () => usePackState().pack;
export function loadCachedPack() {}
export async function checkForPackUpdate(): Promise<void> {
  state = { ...state, status: 'The browser preview uses the rules built into the app.' };
  listeners.forEach((l) => l());
}
