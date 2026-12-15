// Scores photo-check results against what people verified (tape measure, point count).
// The number that matters most is "false legal": the photo check said a buck may meet the
// antler restriction when, measured, it did not. That is the mistake that could cost a hunter.
import { summarize } from '../../src/engine/trailcam.ts';

/** Truth for one photo. spreadIn (measured) wins over spread13. */
export function truthOf(row) {
  const n = (v) => (v === undefined || v === '' ? null : Number(v));
  const tri = (v) => (v === 'yes' || v === 'no' ? v : null);
  const spreadIn = n(row.spread_in);
  const spread13 = spreadIn !== null ? (spreadIn >= 13 ? 'yes' : 'no') : tri(row.spread13);
  const pl = n(row.points_left), pr = n(row.points_right);
  const unbranched = pl !== null && pr !== null ? (pl <= 1 || pr <= 1 ? 'yes' : 'no') : tri(row.unbranched);
  const isBuck = row.class === 'buck';
  return {
    species: row.species || null,
    deerClass: row.class || null,
    points: pl !== null && pr !== null ? pl + pr : null,
    unbranched,
    spread13,
    legalAR: isBuck && unbranched && spread13 ? (unbranched === 'yes' || spread13 === 'yes') : null,
  };
}

const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);

/** rows: [{ file, truth: truthOf(...), result: TrailcamResult | null, error? }] */
export function score(rows, targets = { species: 95, deerClass: 90, falseLegalMax: 2, unbranchedAcc: 90, spreadAnsweredAcc: 90 }) {
  const t = { n: rows.length, failed: 0, species: [0, 0], deerClass: [0, 0], pointsExact: [0, 0], pointsWithin1: [0, 0],
    unbranched: [0, 0, 0], spread: [0, 0, 0], falseLegal: 0, falseUnbranched: 0, false13: 0, bucksJudged: 0, falseLegalFiles: [] };
  for (const r of rows) {
    if (!r.result) { t.failed++; continue; }
    const s = summarize(r.result);
    const d = r.result.animals.find((a) => a.deer)?.deer;
    const main = r.result.animals.find((a) => a.species === r.truth.species) ?? r.result.animals[0];
    if (r.truth.species) { t.species[1]++; if ((main?.species ?? 'none') === r.truth.species || (r.truth.species === 'none' && r.result.empty)) t.species[0]++; }
    if (r.truth.deerClass && d) { t.deerClass[1]++; if (d.deerClass === r.truth.deerClass) t.deerClass[0]++; }
    if (r.truth.deerClass !== 'buck' || !d) continue;
    if (r.truth.points !== null && d.pointsLeft !== null && d.pointsRight !== null) {
      const got = d.pointsLeft + d.pointsRight;
      t.pointsExact[1]++; t.pointsWithin1[1]++;
      if (got === r.truth.points) t.pointsExact[0]++;
      if (Math.abs(got - r.truth.points) <= 1) t.pointsWithin1[0]++;
    }
    if (r.truth.unbranched) {
      t.unbranched[2]++;
      if (s.unbranched !== 'unsure') { t.unbranched[1]++; if (s.unbranched === r.truth.unbranched) t.unbranched[0]++; else if (s.unbranched === 'yes') t.falseUnbranched++; }
    }
    if (r.truth.spread13) {
      t.spread[2]++;
      const call = s.spreadCall === 'likely_13_plus' ? 'yes' : s.spreadCall === 'likely_under_13' ? 'no' : null;
      if (call) { t.spread[1]++; if (call === r.truth.spread13) t.spread[0]++; else if (call === 'yes') t.false13++; }
    }
    if (r.truth.legalAR !== null) {
      t.bucksJudged++;
      if (s.antlerRestriction === 'may_meet' && r.truth.legalAR === false) { t.falseLegal++; t.falseLegalFiles.push(r.file); }
    }
  }
  const m = {
    photos: t.n,
    failed: t.failed,
    speciesAccuracy: pct(...t.species),
    deerClassAccuracy: pct(...t.deerClass),
    pointsExact: pct(...t.pointsExact),
    pointsWithin1: pct(...t.pointsWithin1),
    unbranchedAnsweredRate: pct(t.unbranched[1], t.unbranched[2]),
    unbranchedAccuracyWhenAnswered: pct(t.unbranched[0], t.unbranched[1]),
    spreadAnsweredRate: pct(t.spread[1], t.spread[2]),
    spreadAccuracyWhenAnswered: pct(t.spread[0], t.spread[1]),
    falseLegalRate: pct(t.falseLegal, t.bucksJudged),
    falseLegal: t.falseLegal,
    falseUnbranched: t.falseUnbranched,
    false13: t.false13,
    falseLegalFiles: t.falseLegalFiles,
  };
  const checks = [
    ['Species accuracy', m.speciesAccuracy, targets.species, '>='],
    ['Buck/doe accuracy', m.deerClassAccuracy, targets.deerClass, '>='],
    ['Unbranched accuracy (when answered)', m.unbranchedAccuracyWhenAnswered, targets.unbranchedAcc, '>='],
    ['13-inch call accuracy (when answered)', m.spreadAccuracyWhenAnswered, targets.spreadAnsweredAcc, '>='],
    ['False "may meet AR" rate', m.falseLegalRate, targets.falseLegalMax, '<='],
  ].map(([name, v, target, op]) => ({ name, value: v, target, pass: v === null ? null : op === '>=' ? v >= target : v <= target }));
  return { metrics: m, checks, ready: checks.every((c) => c.pass !== false) && checks.some((c) => c.pass === true) };
}
