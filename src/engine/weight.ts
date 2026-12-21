// Deer weight estimator from chest girth (tape just behind the front legs), using the
// Pennsylvania Game Commission / Penn State chart. Northern-deer data: Texas deer run
// smaller, so results are shown as a range and labeled an estimate.
const CHART: [number, number, number, number][] = [
  // girth in, live lb, field-dressed lb, boneless edible lb
  [20, 37, 26, 18], [22, 45, 32, 22], [24, 55, 38, 27], [26, 66, 49, 30],
  [28, 77, 59, 34], [30, 90, 70, 39], [32, 102, 80, 45], [34, 118, 91, 54],
  [36, 135, 104, 61], [38, 157, 126, 71], [40, 182, 144, 80], [42, 210, 170, 94],
  [44, 245, 196, 110], [46, 290, 232, 131], [48, 340, 272, 153],
];

export interface WeightEstimate { liveLb: number; dressedLb: number; edibleLb: number; lowLb: number; highLb: number }

export function weightFromGirth(girthIn: number): WeightEstimate | null {
  if (!Number.isFinite(girthIn) || girthIn < 18 || girthIn > 50) return null;
  const g = Math.min(48, Math.max(20, girthIn));
  let a = CHART[0], b = CHART[CHART.length - 1];
  for (let i = 0; i < CHART.length - 1; i++) {
    if (g >= CHART[i][0] && g <= CHART[i + 1][0]) { a = CHART[i]; b = CHART[i + 1]; break; }
  }
  const t = b[0] === a[0] ? 0 : (g - a[0]) / (b[0] - a[0]);
  const mix = (idx: number) => Math.round(a[idx] + (b[idx] - a[idx]) * t);
  const live = mix(1);
  return { liveLb: live, dressedLb: mix(2), edibleLb: mix(3), lowLb: Math.round(live * 0.9), highLb: Math.round(live * 1.1) };
}

/** Live weight from a field-dressed scale weight. */
export function liveFromDressed(dressedLb: number, deerClass: 'buck' | 'doe' = 'buck'): number | null {
  if (!Number.isFinite(dressedLb) || dressedLb <= 0) return null;
  return Math.round(deerClass === 'buck' ? 1.15 * dressedLb + 11.7 : 1.3 * dressedLb + 1.6);
}
