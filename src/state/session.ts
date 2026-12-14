// Tiny in-memory store shared by screens (location, current subject, photo-aid result).
// Persistent settings live in SQLite (see db/store.ts).
import { useSyncExternalStore } from 'react';
import type { TriState } from '../engine/types';

export interface SessionState {
  fips?: string;
  countyName?: string;
  unitId?: string;
  lat?: number;
  lon?: number;
  edgeMeters?: number;
  locSource?: 'gps' | 'manual';
  locAt?: number;
  /** Web preview only: which sample spot the simulated GPS used. */
  locNote?: string;
  /** Last result from the photo spread aid, offered to the Check screen. */
  spreadSuggestion?: TriState;
}

let state: SessionState = {};
const listeners = new Set<() => void>();

export function setSession(patch: Partial<SessionState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
export function getSession() { return state; }
export function useSession(): SessionState {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => state,
  );
}
