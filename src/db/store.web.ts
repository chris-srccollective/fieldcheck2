// Browser stand-in for store.ts (used only by the web preview): same API, kept in memory
// with a best-effort copy in localStorage. The phone app uses SQLite.
import type { BagStatus, TriState, Weapon } from '../engine/types';

export type EntryKind = 'sighting' | 'sign' | 'harvest';
export interface LogEntry {
  id: number; kind: EntryKind; createdAt: number; date: string;
  lat: number | null; lon: number | null; fips: string | null; countyName: string | null; unitId: string | null;
  deerKind: 'buck' | 'antlerless' | null; unbranched: TriState | null; spread13: TriState | null;
  onMldp: number; photoUri: string | null; notes: string;
}
export interface Settings { weapon: Weapon; isYouth: boolean; hasArcheryEndorsement: boolean; onMldpProperty: boolean }

const DEFAULT_SETTINGS: Settings = { weapon: 'rifle', isYouth: false, hasArcheryEndorsement: true, onMldpProperty: false };
const KEY = 'fieldcheck-preview-v1';

type Saved = { entries: LogEntry[]; settings: Settings; nextId: number };
let mem: Saved = (() => {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw) as Saved; } catch {}
  return { entries: [], settings: DEFAULT_SETTINGS, nextId: 1 };
})();
function flush() {
  // Photos are blob: URLs that die with the tab, so don't keep them.
  try { localStorage.setItem(KEY, JSON.stringify({ ...mem, entries: mem.entries.map((e) => ({ ...e, photoUri: null })) })); } catch {}
}

const kv = new Map<string, string>();
export function getKv(k: string): string | null { return kv.get(k) ?? null; }
export function setKv(k: string, v: string) { kv.set(k, v); }

export function loadSettings(): Settings { return { ...DEFAULT_SETTINGS, ...mem.settings }; }
export function saveSettings(s: Settings) { mem.settings = s; flush(); }
export function persistPhoto(uri: string): string { return uri; }

export function addEntry(e: Omit<LogEntry, 'id' | 'createdAt'>): number {
  const id = mem.nextId++;
  mem.entries = [{ ...e, id, createdAt: Date.now() }, ...mem.entries];
  flush();
  return id;
}
export function deleteEntry(id: number) { mem.entries = mem.entries.filter((e) => e.id !== id); flush(); }
export function listEntries(): LogEntry[] { return [...mem.entries]; }

export function bagStatus(licenseYear: { start: string; end: string }, fips?: string, unitId?: string): BagStatus {
  const rows = mem.entries.filter((r) => r.kind === 'harvest' && r.date >= licenseYear.start && r.date <= licenseYear.end);
  const sw = rows.filter((r) => !r.onMldp);
  const here = rows.filter((r) => r.fips === fips && (r.unitId ?? undefined) === unitId);
  return {
    totalStatewide: sw.length,
    bucksStatewide: sw.filter((r) => r.deerKind === 'buck').length,
    totalInUnit: here.length,
    bucksInUnit: here.filter((r) => r.deerKind === 'buck').length,
    antlerlessInUnit: here.filter((r) => r.deerKind === 'antlerless').length,
    branchedBucksInUnit: here.filter((r) => r.deerKind === 'buck' && r.unbranched !== 'yes').length,
  };
}
