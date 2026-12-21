// Brushline Score: an original 0-100 grade for a buck, designed for photo estimates.
// Not affiliated with any record-book scoring system; it rewards total points, inside
// spread, and symmetry (bonus, never deductions), and always carries a confidence range.
import type { DeerDetail } from './trailcam';

export interface BrushlineScore {
  /** 0-100 grade. */
  score: number;
  /** Plausible range given estimate confidence. */
  low: number;
  high: number;
  confidence: 'high' | 'medium' | 'low';
  /** Short class label for bragging: e.g. "Trophy class". */
  label: string;
  /** How the score was derived: photo estimate or tape-measured inputs. */
  basis: 'photo' | 'measured';
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function scoreLabel(score: number): string {
  if (score >= 85) return 'Trophy class';
  if (score >= 75) return 'Mature class';
  if (score >= 65) return 'Solid buck';
  if (score >= 50) return 'Young buck';
  return 'Starter buck';
}

/** Spread component (max 35): 8" earns 0, 20"+ earns full marks, linear between. */
function spreadPoints(spreadIn: number): number {
  return clamp(((spreadIn - 8) / 12) * 35, 0, 35);
}

/** Category spread vs ears, mapped to approximate inches (ear-tip width ~13"). */
const SPREAD_CATEGORY_IN: Record<string, number> = { narrower: 11.5, 'about equal': 13, wider: 15 };

export interface ScoreInputs {
  pointsLeft: number | null;
  pointsRight: number | null;
  /** Tape-measured inside spread in inches, when known. */
  measuredSpreadIn?: number | null;
  /** Photo spread category when no measurement exists. */
  spreadVsEars?: string;
  antlers?: string;
  confidence: 'high' | 'medium' | 'low';
  basis: 'photo' | 'measured';
}

/** Scores a buck from points + spread. Returns null when there is nothing to score. */
export function brushlineScore(i: ScoreInputs): BrushlineScore | null {
  const known = [i.pointsLeft, i.pointsRight].filter((p): p is number => p != null);
  if (!known.length) return null;
  // One hidden side: mirror the visible side for the estimate, confidence already reflects it.
  const total = known.length === 2 ? known[0] + known[1] : known[0] * 2;
  if (total <= 0) return null;

  const pointsComponent = (Math.min(total, 14) / 14) * 45;
  const spreadIn = i.measuredSpreadIn ?? (i.spreadVsEars ? SPREAD_CATEGORY_IN[i.spreadVsEars] : undefined);
  const spreadComponent = spreadIn != null ? spreadPoints(spreadIn) : 12; // unknown spread: neutral-low
  const symmetry = known.length === 2 ? Math.max(0, 10 - 2 * Math.abs(known[0] - known[1])) : 5;
  const frame = (i.antlers === 'velvet' ? 3 : i.antlers === 'none' ? 0 : 5) + (known.length === 2 ? 5 : 2);

  const score = Math.round(clamp(pointsComponent + spreadComponent + symmetry + frame, 0, 100));
  const margin = i.confidence === 'high' ? 4 : i.confidence === 'medium' ? 8 : 14;
  return {
    score,
    low: clamp(score - margin, 0, 100),
    high: clamp(score + margin, 0, 100),
    confidence: i.confidence,
    label: scoreLabel(score),
    basis: i.basis,
  };
}

/** Photo score from a trail-cam/identifier deer detail. */
export function photoScore(d: DeerDetail): BrushlineScore | null {
  if (d.deerClass !== 'buck') return null;
  const conf = d.pointsConfidence === 'counted' && d.spreadConfidence === 'high' ? 'high'
    : d.pointsConfidence === 'unclear' || d.spreadConfidence === 'low' ? 'low' : 'medium';
  return brushlineScore({
    pointsLeft: d.pointsLeft, pointsRight: d.pointsRight,
    spreadVsEars: d.spreadVsEars, antlers: d.antlers, confidence: conf, basis: 'photo',
  });
}

/** Measured score from tape inputs in the harvest log. */
export function measuredScore(pointsLeft: number | null, pointsRight: number | null, measuredSpreadIn: number | null): BrushlineScore | null {
  return brushlineScore({
    pointsLeft, pointsRight, measuredSpreadIn,
    confidence: measuredSpreadIn != null ? 'high' : 'medium', basis: 'measured',
  });
}

export function scoreText(s: BrushlineScore): string {
  return `Brushline ${s.score} (${s.low}–${s.high}, ${s.label.toLowerCase()}${s.basis === 'measured' ? ', measured' : ''})`;
}
