// Photo spread aid based on TPWD's own field tip: with ears alert, an inside spread
// wider than ear tip to ear tip is likely 13 inches or more. The user marks four points
// on a head-on photo; we compare the two widths. This is a directional aid, not a measurement.

export interface Pt { x: number; y: number }

export interface SpreadEstimate {
  ratio: number;
  call: 'likely_13_plus' | 'too_close' | 'likely_under_13';
  text: string;
}

/** Ratios inside this band around 1.0 are reported as too close to call. */
export const UNCERTAIN_BAND = 0.1;

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

export function estimateSpread(earL: Pt, earR: Pt, antL: Pt, antR: Pt, band: number = UNCERTAIN_BAND): SpreadEstimate | null {
  const ears = dist(earL, earR);
  if (ears < 5) return null;
  const ratio = dist(antL, antR) / ears;
  const pct = Math.round(ratio * 100);
  if (ratio >= 1 + band)
    return { ratio, call: 'likely_13_plus', text: `Inside spread looks about ${pct}% of ear-tip width — likely 13" or more.` };
  if (ratio <= 1 - band)
    return { ratio, call: 'likely_under_13', text: `Inside spread looks about ${pct}% of ear-tip width — likely under 13".` };
  return { ratio, call: 'too_close', text: `Inside spread looks about ${pct}% of ear-tip width — too close to call.` };
}

/** Index of the dot within maxDist (display pixels) of p, or -1. */
export function nearestDot(dots: (Pt | null)[], p: Pt, maxDist: number): number {
  let best = -1, bestD = maxDist;
  dots.forEach((d, i) => { if (d) { const dd = dist(d, p); if (dd <= bestD) { best = i; bestD = dd; } } });
  return best;
}
