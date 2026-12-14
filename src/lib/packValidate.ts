// Checks a downloaded rule pack before the app trusts it. Pure function, unit-tested.
import type { RulePack } from '../engine/types';

export const SUPPORTED_SCHEMA = 2;

export function validatePack(p: unknown, expect: { state: string; species: string }): string | null {
  if (!p || typeof p !== 'object') return 'not a rule pack';
  const pack = p as RulePack;
  if (pack.state !== expect.state || pack.species !== expect.species) return 'wrong state or species';
  if ((pack.schema ?? 1) > SUPPORTED_SCHEMA) return 'needs a newer app version';
  if (pack.reviewStatus !== 'reviewed') return 'not reviewed yet';
  if (!pack.statewide?.seasons || !pack.statewide.annualLimit) return 'missing statewide rules';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pack.builtAt ?? '')) return 'missing build date';
  const counties = Object.values(pack.counties ?? {});
  if (counties.length < 200) return `only ${counties.length} counties`;
  for (const c of counties) {
    if (!c.units?.length) return `${c.name}: no areas`;
    for (const u of c.units) {
      if (!u.bag || !(u.bag.total >= 1 && u.bag.total <= 5)) return `${c.name}: bad bag limit`;
      if (!u.seasons?.some((s) => s.type === 'general')) return `${c.name}: no General Season`;
      for (const s of u.seasons) if (!(s.start <= s.end)) return `${c.name}: bad season dates`;
    }
  }
  return null;
}

/** Should the downloaded pack replace the one in use? */
export function isNewer(candidate: RulePack, current: RulePack): boolean {
  if (candidate.contentHash && candidate.contentHash === current.contentHash && candidate.reviewStatus === current.reviewStatus) return false;
  return candidate.builtAt >= current.builtAt;
}
