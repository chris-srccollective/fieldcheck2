import type { RulePack } from '../engine/types';
import type { CountyShape } from '../engine/geo';
import packJson from '../data/rulepack-tx-whitetail-2026-27.json';
import countiesJson from '../data/tx-counties.json';

/** The bundled rule pack. Later versions are downloaded as versioned bundles (Phase 4). */
export const PACK = packJson as unknown as RulePack;
export const COUNTIES = countiesJson as unknown as CountyShape[];

export function todayISO(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return todayISO(new Date(y, m - 1, d + n));
}
