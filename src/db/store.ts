// Offline storage: scouting/harvest log and settings in SQLite; photos copied into app storage.
import * as SQLite from 'expo-sqlite';
import { Directory, File, Paths } from 'expo-file-system';
import type { BagStatus, TriState, Weapon } from '../engine/types';
import { bagStatusFromRows } from '../engine/bag';
import { uniquePhotoFilename } from '../engine/photoName';
import type { TrailcamLabel, TrailcamResult } from '../engine/trailcam';

export type EntryKind = 'sighting' | 'sign' | 'harvest';

export interface LogEntry {
  id: number;
  kind: EntryKind;
  createdAt: number;
  date: string;
  lat: number | null;
  lon: number | null;
  fips: string | null;
  countyName: string | null;
  unitId: string | null;
  deerKind: 'buck' | 'antlerless' | null;
  unbranched: TriState | null;
  spread13: TriState | null;
  onMldp: number;
  photoUri: string | null;
  notes: string;
  /** "Measure your buck": tape-measured inside spread and point counts, for training the photo check. */
  measuredSpreadIn?: number | null;
  pointsLeft?: number | null;
  pointsRight?: number | null;
  sidePhotoUri?: string | null;
  /** The hunter agreed to share this buck's photos and measurements to improve Brushline. */
  trainingConsent?: number;
}

export interface TrailcamPhoto {
  id: number;
  createdAt: number;
  photoUri: string;
  /** grouped = another shot from the same burst is analyzed for this one. */
  status: 'pending' | 'done' | 'error' | 'grouped';
  result: TrailcamResult | null;
  label: TrailcamLabel | null;
  error: string | null;
  model: string | null;
  /** Capture time from the photo itself (EXIF), ms. */
  takenAt: number | null;
  /** id of the burst's analyzed photo, for the other shots in the burst. */
  burstOf: number | null;
}

/** A saved deer lease / ranch for the Command Post. Pins are stored on-device only;
    coordinates are sent to the weather service (Open-Meteo) to fetch conditions,
    and are never shared with other users. */
export interface Property {
  id: number;
  name: string;
  lat: number;
  lon: number;
  createdAt: number;
}

export interface Settings {
  weapon: Weapon;
  isYouth: boolean;
  hasArcheryEndorsement: boolean;
  onMldpProperty: boolean;
}

const DEFAULT_SETTINGS: Settings = { weapon: 'rifle', isYouth: false, hasArcheryEndorsement: true, onMldpProperty: false };

let db: SQLite.SQLiteDatabase | null = null;
function getDb() {
  if (db) return db;
  db = SQLite.openDatabaseSync('fieldcheck.db');
  db.execSync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      date TEXT NOT NULL,
      lat REAL, lon REAL,
      fips TEXT, countyName TEXT, unitId TEXT,
      deerKind TEXT, unbranched TEXT, spread13 TEXT,
      onMldp INTEGER NOT NULL DEFAULT 0,
      photoUri TEXT,
      notes TEXT NOT NULL DEFAULT '',
      synced INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS properties (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      lat REAL NOT NULL,
      lon REAL NOT NULL,
      createdAt INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trailcam (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      createdAt INTEGER NOT NULL,
      photoUri TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      result TEXT, label TEXT, error TEXT, model TEXT,
      synced INTEGER NOT NULL DEFAULT 0
    );
    -- v0.1 used short area ids for Travis County; the generated packs use TPWD's area names.
    UPDATE entries SET unitId = 'east-of-ih-35' WHERE fips = '48453' AND unitId = 'east-ih35';
    UPDATE entries SET unitId = 'west-of-ih-35' WHERE fips = '48453' AND unitId = 'west-ih35';
  `);
  // Columns added in v0.3 (harvest measurements). ALTER TABLE has no IF NOT EXISTS in SQLite.
  const cols = new Set(db.getAllSync<{ name: string }>('PRAGMA table_info(entries)').map((c) => c.name));
  for (const [name, type] of [['measuredSpreadIn', 'REAL'], ['pointsLeft', 'INTEGER'], ['pointsRight', 'INTEGER'], ['sidePhotoUri', 'TEXT'], ['trainingConsent', 'INTEGER NOT NULL DEFAULT 0']]) {
    if (!cols.has(name)) db.execSync(`ALTER TABLE entries ADD COLUMN ${name} ${type}`);
  }
  const tcols = new Set(db.getAllSync<{ name: string }>('PRAGMA table_info(trailcam)').map((c) => c.name));
  for (const [name, type] of [['takenAt', 'INTEGER'], ['burstOf', 'INTEGER']]) {
    if (!tcols.has(name)) db.execSync(`ALTER TABLE trailcam ADD COLUMN ${name} ${type}`);
  }
  return db;
}

export function getKv(k: string): string | null {
  return getDb().getFirstSync<{ v: string }>('SELECT v FROM kv WHERE k = ?', k)?.v ?? null;
}
export function setKv(k: string, v: string) {
  getDb().runSync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', k, v);
}

export function loadSettings(): Settings {
  const row = getDb().getFirstSync<{ v: string }>('SELECT v FROM kv WHERE k = ?', 'settings');
  if (!row) return DEFAULT_SETTINGS;
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(row.v) }; } catch { return DEFAULT_SETTINGS; }
}
export function saveSettings(s: Settings) {
  getDb().runSync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', 'settings', JSON.stringify(s));
}

/** Copies a picked/captured photo into the app's own folder so it survives cache clears. */
let photoSeq = 0;
export function persistPhoto(uri: string): string {
  const dir = new Directory(Paths.document, 'photos');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  // Counter + random suffix: batch imports persist many photos in the same
  // millisecond, and a bare timestamp name would overwrite earlier ones.
  let dest = new File(dir, uniquePhotoFilename(uri, Date.now(), ++photoSeq, Math.random().toString(36).slice(2, 8)));
  while (dest.exists) dest = new File(dir, uniquePhotoFilename(uri, Date.now(), ++photoSeq, Math.random().toString(36).slice(2, 8)));
  new File(uri).copy(dest);
  return dest.uri;
}

export function addEntry(e: Omit<LogEntry, 'id' | 'createdAt'>): number {
  const r = getDb().runSync(
    `INSERT INTO entries (kind, createdAt, date, lat, lon, fips, countyName, unitId, deerKind, unbranched, spread13, onMldp, photoUri, notes,
       measuredSpreadIn, pointsLeft, pointsRight, sidePhotoUri, trainingConsent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.kind, Date.now(), e.date, e.lat, e.lon, e.fips, e.countyName, e.unitId, e.deerKind, e.unbranched, e.spread13, e.onMldp, e.photoUri, e.notes,
    e.measuredSpreadIn ?? null, e.pointsLeft ?? null, e.pointsRight ?? null, e.sidePhotoUri ?? null, e.trainingConsent ?? 0,
  );
  return r.lastInsertRowId;
}

export function deleteEntry(id: number) {
  const row = getDb().getFirstSync<{ photoUri: string | null; sidePhotoUri: string | null }>('SELECT photoUri, sidePhotoUri FROM entries WHERE id = ?', id);
  for (const u of [row?.photoUri, row?.sidePhotoUri]) if (u) { try { const f = new File(u); if (f.exists) f.delete(); } catch {} }
  getDb().runSync('DELETE FROM entries WHERE id = ?', id);
}

export function listEntries(): LogEntry[] {
  return getDb().getAllSync<LogEntry>('SELECT * FROM entries ORDER BY createdAt DESC');
}

/** Bag counts for the license year, from logged harvests. MLDP-tagged deer count
    toward neither the statewide nor the county limit (see engine/bag.ts). */
export function bagStatus(licenseYear: { start: string; end: string }, fips?: string, unitId?: string): BagStatus {
  const rows = getDb().getAllSync<LogEntry>(
    `SELECT * FROM entries WHERE kind = 'harvest' AND date >= ? AND date <= ?`, licenseYear.start, licenseYear.end,
  );
  return bagStatusFromRows(rows, fips, unitId);
}

// ---------------- trail-cam photos ----------------

type TrailcamRow = Omit<TrailcamPhoto, 'result' | 'label'> & { result: string | null; label: string | null };
const parseRow = (r: TrailcamRow): TrailcamPhoto => {
  const j = <T,>(t: string | null): T | null => { try { return t ? (JSON.parse(t) as T) : null; } catch { return null; } };
  return { ...r, result: j<TrailcamResult>(r.result), label: j<TrailcamLabel>(r.label) };
};

export function addTrailcamPhoto(photoUri: string, takenAt: number | null = null): number {
  return getDb().runSync('INSERT INTO trailcam (createdAt, photoUri, takenAt) VALUES (?, ?, ?)', Date.now(), photoUri, takenAt).lastInsertRowId;
}
/** Marks the other shots of a burst so only the first is analyzed. */
export function setBurst(repId: number, memberIds: number[]) {
  for (const id of memberIds) getDb().runSync("UPDATE trailcam SET burstOf = ?, status = 'grouped' WHERE id = ?", repId, id);
}
export function listTrailcam(): TrailcamPhoto[] {
  return getDb().getAllSync<TrailcamRow>('SELECT * FROM trailcam ORDER BY createdAt DESC, id DESC').map(parseRow);
}
export function setTrailcamResult(id: number, result: TrailcamResult, model: string) {
  getDb().runSync("UPDATE trailcam SET status = 'done', result = ?, model = ?, error = NULL WHERE id = ?", JSON.stringify(result), model, id);
  getDb().runSync("UPDATE trailcam SET status = 'done', result = ?, model = 'same burst', error = NULL WHERE burstOf = ?", JSON.stringify(result), id);
}
export function setTrailcamError(id: number, error: string) {
  getDb().runSync("UPDATE trailcam SET status = 'error', error = ? WHERE id = ?", error, id);
}
export function setTrailcamPending(id: number) {
  getDb().runSync("UPDATE trailcam SET status = 'pending', error = NULL WHERE id = ?", id);
}
export function setTrailcamLabel(id: number, label: TrailcamLabel | null) {
  getDb().runSync('UPDATE trailcam SET label = ?, synced = 0 WHERE id = ?', label ? JSON.stringify(label) : null, id);
}
/** Deletes a photo; deleting a burst's analyzed photo deletes the whole burst. */
export function deleteTrailcam(id: number) {
  const rows = getDb().getAllSync<{ id: number; photoUri: string }>('SELECT id, photoUri FROM trailcam WHERE id = ? OR burstOf = ?', id, id);
  for (const r of rows) { try { const f = new File(r.photoUri); if (f.exists) f.delete(); } catch {} }
  getDb().runSync('DELETE FROM trailcam WHERE id = ? OR burstOf = ?', id, id);
}

// ---------------- Command Post properties ----------------

export function addProperty(name: string, lat: number, lon: number): number {
  return getDb().runSync(
    'INSERT INTO properties (name, lat, lon, createdAt) VALUES (?, ?, ?, ?)',
    name, lat, lon, Date.now(),
  ).lastInsertRowId;
}
export function listProperties(): Property[] {
  return getDb().getAllSync<Property>('SELECT * FROM properties ORDER BY createdAt ASC');
}
export function deleteProperty(id: number) {
  getDb().runSync('DELETE FROM properties WHERE id = ?', id);
}
export function updateProperty(id: number, name: string, lat: number, lon: number) {
  getDb().runSync('UPDATE properties SET name = ?, lat = ?, lon = ? WHERE id = ?', name, lat, lon, id);
}
