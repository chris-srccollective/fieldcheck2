// One-tap Analyze result: turns auto-mark dots + the ear-ratio spread estimate
// into the three numbers a hunter asks for — estimated inside spread, point
// count, Class + Confidence scores. Photo estimates only, always labeled with confidence;
// nothing here is a tape measurement.
import { brushlineScore, type BrushlineScore } from './score.ts';
import type { SpreadEstimate } from './spread';
import type { MarksResult } from './trailcam';

/** Ear tip to ear tip on an alert buck runs about 13 inches (TPWD field tip). */
export const EAR_TIP_WIDTH_IN = 13;

export type AnalyzeConfidence = 'high' | 'medium' | 'low';

export interface AnalyzeResult {
  confidence: AnalyzeConfidence;
  /** Estimated inside spread in inches, from the antler/ear width ratio. */
  spreadIn: number | null;
  /** Plausible range around spreadIn given confidence. */
  spreadLowIn: number | null;
  spreadHighIn: number | null;
  pointsLeft: number | null;
  pointsRight: number | null;
  totalPoints: number | null;
  score: BrushlineScore | null;
}

const SPREAD_MARGIN_IN: Record<AnalyzeConfidence, number> = { high: 1, medium: 2, low: 3.5 };

export function analyzeConfidence(marks: MarksResult): AnalyzeConfidence {
  if (!marks.headOn || !marks.earsAlert) return 'low';
  return marks.pointsConfidence === 'counted' ? 'high' : 'medium';
}

export function analyzeFromMarks(marks: MarksResult, est: SpreadEstimate | null): AnalyzeResult {
  const confidence = analyzeConfidence(marks);
  const spreadIn = est ? est.ratio * EAR_TIP_WIDTH_IN : null;
  const margin = SPREAD_MARGIN_IN[confidence];
  const { pointsLeft, pointsRight } = marks;
  return {
    confidence,
    spreadIn,
    spreadLowIn: spreadIn != null ? Math.max(0, spreadIn - margin) : null,
    spreadHighIn: spreadIn != null ? spreadIn + margin : null,
    pointsLeft,
    pointsRight,
    totalPoints: pointsLeft != null && pointsRight != null ? pointsLeft + pointsRight : null,
    score: brushlineScore({
      pointsLeft, pointsRight,
      measuredSpreadIn: spreadIn,
      confidence, basis: 'photo',
      headOn: marks.headOn, earsAlert: marks.earsAlert,
      pointsConfidence: marks.pointsConfidence,
    }),
  };
}

/** e.g. `~14.3" inside spread (est. 12.3–16.3", medium confidence)` */
export function spreadEstimateText(r: AnalyzeResult): string {
  if (r.spreadIn == null || r.spreadLowIn == null || r.spreadHighIn == null) {
    return 'Inside spread: could not estimate from this photo';
  }
  return `~${r.spreadIn.toFixed(1)}" inside spread (est. ${r.spreadLowIn.toFixed(1)}–${r.spreadHighIn.toFixed(1)}", ${r.confidence} confidence)`;
}
