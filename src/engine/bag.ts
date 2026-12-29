// Bag counts from logged harvests. Pure, so the MLDP exclusion is unit-tested;
// store.ts / store.web.ts feed it their rows.
//
// MLDP-tagged deer count toward NEITHER the statewide annual limit NOR the county
// bag limit: they are taken on MLDP tags, not the hunter's license tags. Counting
// them in the county total gave MLDP hunters a false "county limit reached" block.
import type { BagStatus, TriState } from './types';

export interface BagRow {
  onMldp: number;
  fips: string | null;
  unitId: string | null;
  deerKind: 'buck' | 'antlerless' | null;
  unbranched: TriState | null;
}

/** Rows are harvests already filtered to the license year. */
export function bagStatusFromRows(rows: BagRow[], fips?: string, unitId?: string): BagStatus {
  const counted = rows.filter((r) => !r.onMldp);
  const here = counted.filter((r) => r.fips === fips && (r.unitId ?? undefined) === unitId);
  return {
    totalStatewide: counted.length,
    bucksStatewide: counted.filter((r) => r.deerKind === 'buck').length,
    totalInUnit: here.length,
    bucksInUnit: here.filter((r) => r.deerKind === 'buck').length,
    antlerlessInUnit: here.filter((r) => r.deerKind === 'antlerless').length,
    branchedBucksInUnit: here.filter((r) => r.deerKind === 'buck' && r.unbranched !== 'yes').length,
  };
}
