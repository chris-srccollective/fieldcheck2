// Brushline two-score system (score version 2), original to Brushline and not
// affiliated with any record-book scoring system:
//
//   Class Score      gross inches of antler: inside spread + left side + right
//                    side, where each side estimates main beam + tine lengths +
//                    mass circumferences. Class 120 = about 60 gross inches
//                    per side (half the spread counted to each side).
//   Confidence Score 0-100%: how much to trust the Class number given the
//                    inputs. Tape-measured beats a clear head-on photo, which
//                    beats an angled/ears-down photo. The ± range on Class is
//                    derived from Confidence.
//
// The Class number is absolute (not county-relative) so scores compare across
// groups; county calibration of the labels is a possible future refinement.
// Full write-up: docs/SCORING.md.
import type { DeerDetail } from './trailcam';

export const SCORE_VERSION = 2;

export type ConfidenceTier = 'high' | 'medium' | 'low';

export interface BrushlineScore {
  /** Class Score: gross inches of antler (spread + both sides). */
  classScore: number;
  /** Alias of classScore, kept so sorting/display call sites stay simple. */
  score: number;
  /** Plausible Class range given the Confidence Score. */
  low: number;
  high: number;
  /** Confidence Score, 0-100%. */
  confidencePct: number;
  confidence: ConfidenceTier;
  /** Short class label for bragging: e.g. "Trophy class". */
  label: string;
  /** How the score was derived: photo estimate or tape-measured inputs. */
  basis: 'photo' | 'measured';
  scoreVersion: number;
  /** Breakdown in gross inches, for display/docs. */
  breakdown: { spreadIn: number; leftIn: number; rightIn: number };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Class label bands in gross inches. Absolute, not county-relative. */
export function scoreLabel(classScore: number): string {
  if (classScore >= 155) return 'Trophy class';
  if (classScore >= 135) return 'Mature class';
  if (classScore >= 110) return 'Solid buck';
  if (classScore >= 85) return 'Young buck';
  return 'Starter buck';
}

/** Category spread vs ears, mapped to approximate inches (ear-tip width ~13"). */
const SPREAD_CATEGORY_IN: Record<string, number> = { narrower: 11.5, 'about equal': 13, wider: 15 };

/**
 * Estimated gross inches for one antler side from its point count, scaled
 * slightly by frame size (spread). Components, all in inches:
 *   main beam  6 + 3.2/point, capped at 24  (spike ~9, 4-pt side ~19, 6-pt ~24)
 *   tines      (points-1) tines averaging 2.4 + 0.6/point each
 *   mass       four circumferences totalling 9 + 1.6/point, capped at 18
 * Anchors: spike ~50 Class, solid 8-pt wider than ears ~112, 10-pt ~137,
 * 12-pt with 19" spread ~165.
 */
export function sideInches(points: number, spreadIn: number): number {
  const p = clamp(points, 0, 12);
  const beam = Math.min(6 + 3.2 * p, 24);
  const tines = Math.max(0, p - 1) * (2.4 + 0.6 * p);
  const mass = Math.min(9 + 1.6 * p, 18);
  const frame = clamp(0.92 + spreadIn / 200, 0.95, 1.06);
  return (beam + tines + mass) * frame;
}

export interface ScoreInputs {
  pointsLeft: number | null;
  pointsRight: number | null;
  /** Tape-measured (or dot-estimated) inside spread in inches, when known. */
  measuredSpreadIn?: number | null;
  /** Photo spread category when no measurement exists. */
  spreadVsEars?: string;
  antlers?: string;
  confidence: ConfidenceTier;
  basis: 'photo' | 'measured';
  /** Optional photo-quality signals that sharpen the Confidence Score. */
  headOn?: boolean;
  earsAlert?: boolean;
  pointsConfidence?: 'counted' | 'estimated' | 'unclear';
  spreadConfidence?: ConfidenceTier;
}

const TIER_PCT: Record<ConfidenceTier, number> = { high: 88, medium: 72, low: 55 };
const TIER_CAP: Record<ConfidenceTier, number> = { high: 92, medium: 79, low: 64 };

/**
 * Confidence Score derivation. Tape-measured inputs start at 96%; a photo
 * starts at 90% and loses points for estimated/unclear point counts, a shaky
 * spread call, a turned head, ears down, an unknown spread, or a hidden side.
 * The caller's tier caps the result so a "low" photo never reads as sure.
 */
export function confidencePctFor(i: ScoreInputs): number {
  if (i.basis === 'measured') return i.measuredSpreadIn != null ? 96 : 86;
  const hasSignals = i.headOn != null || i.earsAlert != null || i.pointsConfidence != null || i.spreadConfidence != null;
  if (!hasSignals) return TIER_PCT[i.confidence];
  let pct = 90;
  if (i.pointsConfidence === 'estimated') pct -= 10;
  if (i.pointsConfidence === 'unclear') pct -= 22;
  if (i.spreadConfidence === 'medium') pct -= 7;
  if (i.spreadConfidence === 'low') pct -= 18;
  if (i.headOn === false) pct -= 16;
  if (i.earsAlert === false) pct -= 9;
  // 'unclear' (or anything outside the known categories) is an unknown spread,
  // same as a missing one: it must take the penalty, not slip past as truthy.
  if (i.measuredSpreadIn == null && !(i.spreadVsEars && i.spreadVsEars in SPREAD_CATEGORY_IN)) pct -= 8;
  if (i.pointsLeft == null || i.pointsRight == null) pct -= 8;
  return clamp(Math.min(pct, TIER_CAP[i.confidence]), 30, 95);
}

export function confidenceTier(pct: number): ConfidenceTier {
  return pct >= 80 ? 'high' : pct >= 60 ? 'medium' : 'low';
}

/** Scores a buck from points + spread. Returns null when there is nothing to score. */
export function brushlineScore(i: ScoreInputs): BrushlineScore | null {
  const known = [i.pointsLeft, i.pointsRight].filter((p): p is number => p != null);
  if (!known.length) return null;
  // One hidden side: mirror the visible side for the estimate; confidence reflects it.
  const left = i.pointsLeft ?? i.pointsRight!;
  const right = i.pointsRight ?? i.pointsLeft!;
  if (left + right <= 0) return null;

  const spreadIn = i.measuredSpreadIn
    ?? (i.spreadVsEars && i.spreadVsEars in SPREAD_CATEGORY_IN ? SPREAD_CATEGORY_IN[i.spreadVsEars] : undefined)
    ?? clamp(10 + 0.8 * ((left + right) / 2), 9, 16); // unknown/unclear spread: estimate from frame
  const leftIn = sideInches(left, spreadIn);
  const rightIn = sideInches(right, spreadIn);
  const classScore = Math.round(spreadIn + leftIn + rightIn);

  const confidencePct = confidencePctFor(i);
  const margin = clamp(Math.round((100 - confidencePct) * 0.4), 3, 24);
  return {
    classScore,
    score: classScore,
    low: Math.max(0, classScore - margin),
    high: classScore + margin,
    confidencePct,
    confidence: confidenceTier(confidencePct),
    label: scoreLabel(classScore),
    basis: i.basis,
    scoreVersion: SCORE_VERSION,
    breakdown: { spreadIn, leftIn, rightIn },
  };
}

/** Photo score from a trail-cam/identifier deer detail. Image quality caps the
    effective spread confidence (poor photo = low, fair caps high at medium),
    matching spreadConfidenceOf in trailcam.ts; callers pass the photo's quality. */
export function photoScore(d: DeerDetail, imageQuality?: 'good' | 'fair' | 'poor'): BrushlineScore | null {
  if (d.deerClass !== 'buck') return null;
  const spreadConfidence: ConfidenceTier = imageQuality === 'poor' ? 'low'
    : imageQuality === 'fair' && d.spreadConfidence === 'high' ? 'medium' : d.spreadConfidence;
  const conf: ConfidenceTier = d.pointsConfidence === 'counted' && spreadConfidence === 'high' ? 'high'
    : d.pointsConfidence === 'unclear' || spreadConfidence === 'low' ? 'low' : 'medium';
  return brushlineScore({
    pointsLeft: d.pointsLeft, pointsRight: d.pointsRight,
    spreadVsEars: d.spreadVsEars, antlers: d.antlers, confidence: conf, basis: 'photo',
    headOn: d.headOn, earsAlert: d.earsAlert,
    pointsConfidence: d.pointsConfidence, spreadConfidence,
  });
}

/** Measured score from tape inputs in the harvest log. */
export function measuredScore(pointsLeft: number | null, pointsRight: number | null, measuredSpreadIn: number | null): BrushlineScore | null {
  return brushlineScore({
    pointsLeft, pointsRight, measuredSpreadIn,
    confidence: measuredSpreadIn != null ? 'high' : 'medium', basis: 'measured',
  });
}

/** e.g. "Class 112 · Confidence 90% (108–116, solid buck)" */
export function scoreText(s: BrushlineScore): string {
  return `Class ${s.classScore} · Confidence ${s.confidencePct}% (${s.low}–${s.high}, ${s.label.toLowerCase()}${s.basis === 'measured' ? ', measured' : ''})`;
}

// --- Legacy score version 1 (0-100 grade) conversion -------------------------
// Stored group entries from before v0.8.0 hold a 0-100 grade. Convert with a
// documented piecewise-linear mapping anchored on the old bands so old entries
// display and rank sensibly next to Class scores. Mirrored in SQL in
// supabase/migrations/0003_two_score.sql.
const LEGACY_ANCHORS: [number, number][] = [
  [0, 25], [40, 65], [50, 82], [65, 105], [71, 114], [75, 122], [85, 143], [90, 156], [100, 185],
];

export function legacyScoreToClass(oldScore: number): number {
  const s = clamp(oldScore, 0, 100);
  for (let k = 1; k < LEGACY_ANCHORS.length; k++) {
    const [x1, y1] = LEGACY_ANCHORS[k - 1];
    const [x2, y2] = LEGACY_ANCHORS[k];
    if (s <= x2) return Math.round(y1 + ((s - x1) / (x2 - x1)) * (y2 - y1));
  }
  return LEGACY_ANCHORS[LEGACY_ANCHORS.length - 1][1];
}

export function legacyConfidencePct(tier: ConfidenceTier | null | undefined): number | null {
  return tier ? TIER_PCT[tier] : null;
}
