// The rule pack in use. Starts with the pack built into the app, swaps in a cached download
// if there is a newer reviewed one, and checks the update URL at most twice a day.
// Everything keeps working offline: a failed check changes nothing.
import { useSyncExternalStore } from 'react';
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import type { RulePack } from '../engine/types';
import { PACK as BUNDLED } from './pack';
import { isNewer, validatePack } from './packValidate';
import { getKv, setKv } from '../db/store';

export type PackSource = 'built-in' | 'downloaded';
export interface PackState {
  pack: RulePack;
  source: PackSource;
  lastCheck?: number;
  status?: string;
  checking: boolean;
}

const CHECK_EVERY_MS = 12 * 60 * 60 * 1000;
/** Turns a GitHub page link (github.com/owner/repo/blob/branch/path) into the raw file link, so either kind works. */
export function rawUrl(u: string): string {
  const t = u.trim();
  const m = t.match(/^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/i);
  return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3].split(/[?#]/)[0]}` : t;
}
const updateUrl = (): string => rawUrl(String((Constants.expoConfig?.extra as { rulePackUrl?: string } | undefined)?.rulePackUrl ?? ''));
const cacheFile = () => new File(Paths.document, 'rulepack-tx-whitetail.json');

let state: PackState = { pack: BUNDLED, source: 'built-in', checking: false };
const listeners = new Set<() => void>();
const set = (p: Partial<PackState>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };

export const getPack = () => state.pack;
export function usePackState(): PackState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}
export const usePack = () => usePackState().pack;

/** Loads a previously downloaded pack, if it is still valid and newer than the built-in one. */
export function loadCachedPack() {
  try {
    const f = cacheFile();
    if (f.exists) {
      const p = JSON.parse(f.textSync()) as RulePack;
      if (!validatePack(p, BUNDLED) && isNewer(p, BUNDLED)) set({ pack: p, source: 'downloaded' });
    }
  } catch { /* corrupt cache: ignore and keep the built-in pack */ }
  const last = Number(getKv('packLastCheck') ?? 0);
  if (last) set({ lastCheck: last });
}

/** Checks the update URL. force skips the twice-a-day limit (the Rules screen button). */
export async function checkForPackUpdate(force = false): Promise<void> {
  const url = updateUrl();
  if (!url) { set({ status: 'Automatic rule updates are not set up in this build.' }); return; }
  if (state.checking) return;
  if (!force && state.lastCheck && Date.now() - state.lastCheck < CHECK_EVERY_MS) return;
  set({ checking: true, status: 'Checking for rule updates…' });
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 15000);
    const r = await fetch(url, { signal: ctl.signal, headers: { 'cache-control': 'no-cache' } });
    clearTimeout(t);
    if (r.status === 404) throw new Error('rule file not found at the update address (check the link, and that the repository is public)');
    if (!r.ok) throw new Error(`server answered ${r.status}`);
    const text = await r.text();
    if (text.trimStart().startsWith('<')) throw new Error('the update address returns a web page, not the rule file. Use the "Raw" link (raw.githubusercontent.com)');
    let p: RulePack;
    try { p = JSON.parse(text) as RulePack; } catch { throw new Error('the update address does not return a rule file'); }
    const now = Date.now();
    setKv('packLastCheck', String(now));
    const problem = validatePack(p, BUNDLED);
    if (problem) { set({ lastCheck: now, status: `Latest rules not used: ${problem}.` }); return; }
    if (!isNewer(p, state.pack)) { set({ lastCheck: now, status: 'Rules are up to date.' }); return; }
    cacheFile().write(JSON.stringify(p));
    set({ pack: p, source: 'downloaded', lastCheck: now, status: `Rules updated to ${p.builtAt}.` });
  } catch (e) {
    set({ status: `No update: ${e instanceof Error && e.name !== 'AbortError' ? e.message : 'no connection'}. Using saved rules.` });
  } finally {
    set({ checking: false });
  }
}
