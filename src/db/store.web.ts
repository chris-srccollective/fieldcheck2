// Browser stand-in for store.ts (used only by the web preview): same API, kept in memory
// with a best-effort copy in localStorage. The phone app uses SQLite.
import type { BagStatus, TriState, Weapon } from '../engine/types';
import type { TrailcamLabel, TrailcamResult } from '../engine/trailcam';

export type EntryKind = 'sighting' | 'sign' | 'harvest';
export interface LogEntry {
  id: number; kind: EntryKind; createdAt: number; date: string;
  lat: number | null; lon: number | null; fips: string | null; countyName: string | null; unitId: string | null;
  deerKind: 'buck' | 'antlerless' | null; unbranched: TriState | null; spread13: TriState | null;
  onMldp: number; photoUri: string | null; notes: string;
  measuredSpreadIn?: number | null; pointsLeft?: number | null; pointsRight?: number | null; sidePhotoUri?: string | null; trainingConsent?: number;
}
export interface TrailcamPhoto {
  id: number; createdAt: number; photoUri: string; status: 'pending' | 'done' | 'error' | 'grouped';
  result: TrailcamResult | null; label: TrailcamLabel | null; error: string | null; model: string | null;
  takenAt: number | null; burstOf: number | null;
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

// Trail-cam photos: memory only in the preview (blob: photo URLs die with the tab).
let tc: TrailcamPhoto[] = [];
let tcId = 1;
const upd = (id: number, p: Partial<TrailcamPhoto>) => { tc = tc.map((t) => (t.id === id ? { ...t, ...p } : t)); };
export function addTrailcamPhoto(photoUri: string, takenAt: number | null = null): number {
  const id = tcId++;
  tc = [{ id, createdAt: Date.now(), photoUri, status: 'pending', result: null, label: null, error: null, model: null, takenAt, burstOf: null }, ...tc];
  return id;
}
export function setBurst(repId: number, memberIds: number[]) {
  tc = tc.map((t) => (memberIds.includes(t.id) ? { ...t, burstOf: repId, status: 'grouped' } : t));
}
export function listTrailcam(): TrailcamPhoto[] { return [...tc]; }
export function setTrailcamResult(id: number, result: TrailcamResult, model: string) {
  upd(id, { status: 'done', result, model, error: null });
  tc = tc.map((t) => (t.burstOf === id ? { ...t, status: 'done', result, model: 'same burst', error: null } : t));
}
export function setTrailcamError(id: number, error: string) { upd(id, { status: 'error', error }); }
export function setTrailcamPending(id: number) { upd(id, { status: 'pending', error: null }); }
export function setTrailcamLabel(id: number, label: TrailcamLabel | null) { upd(id, { label }); }
export function deleteTrailcam(id: number) { tc = tc.filter((t) => t.id !== id && t.burstOf !== id); }

// Command Post properties: memory only in the preview.
export interface Property { id: number; name: string; lat: number; lon: number; createdAt: number }
let props: Property[] = [];
let propId = 1;
export function addProperty(name: string, lat: number, lon: number): number {
  const id = propId++;
  props = [...props, { id, name, lat, lon, createdAt: Date.now() }];
  return id;
}
export function listProperties(): Property[] { return [...props]; }
export function deleteProperty(id: number) { props = props.filter((p) => p.id !== id); }
export function updateProperty(id: number, name: string, lat: number, lon: number) {
  props = props.map((p) => (p.id === id ? { ...p, name, lat, lon } : p));
}
