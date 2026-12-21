// Browser preview: the page can't reach the analysis server, so it returns rotating SAMPLE
// results to show how the screen works. They do not describe the photo you picked.
import type { MarksResult, TrailcamResult } from '../engine/trailcam';

export const analyzerConfigured = () => true;
export const IS_SAMPLE = true;

const deer = (o: Partial<NonNullable<TrailcamResult['animals'][0]['deer']>>) => ({
  deerClass: 'buck' as const, antlers: 'hard' as const, pointsLeft: 4, pointsRight: 4, pointsConfidence: 'counted' as const, unbranchedAntler: 'no' as const,
  spreadVsEars: 'wider' as const, spreadConfidence: 'high' as const, headOn: true, earsAlert: true, ...o,
});
const SAMPLES: TrailcamResult[] = [
  { imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 1, deer: deer({}) }] },
  { imageQuality: 'fair', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 1, deer: deer({ pointsLeft: 3, pointsRight: 3, spreadVsEars: 'narrower' }) }] },
  { imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 1, deer: deer({ pointsLeft: 1, pointsRight: 3, unbranchedAntler: 'yes', spreadVsEars: 'narrower' }) }] },
  { imageQuality: 'fair', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 1, deer: deer({ headOn: false, spreadVsEars: 'unclear', pointsLeft: 5, pointsRight: 4, pointsConfidence: 'estimated' }) }] },
  { imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 3, deer: deer({ deerClass: 'doe', antlers: 'none', pointsLeft: null, pointsRight: null, pointsConfidence: 'unclear', unbranchedAntler: 'unsure', spreadVsEars: 'unclear' }) }] },
  { imageQuality: 'poor', empty: false, notes: '', animals: [{ species: 'feral hog', count: 7 }] },
  { imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'axis deer', count: 1, deer: deer({ pointsLeft: 3, pointsRight: 3 }) }] },
  { imageQuality: 'good', empty: true, notes: '', animals: [] },
];
let i = 0;

export async function analyzePhoto(_uri: string): Promise<{ result: TrailcamResult; model: string }> {
  await new Promise((r) => setTimeout(r, 400));
  return { result: SAMPLES[i++ % SAMPLES.length], model: 'sample' };
}

export async function testConnection(): Promise<string> {
  return 'Preview: the browser cannot reach the analysis server. Test on your phone.';
}

export interface AutoMark { imageUri: string; width: number; height: number; marks: MarksResult; closeUp: boolean }

/** Preview: SAMPLE dot positions on your own photo, to show how adjusting works. */
export async function autoMarkPhoto(uri: string, w = 4, h = 3): Promise<AutoMark> {
  await new Promise((r) => setTimeout(r, 500));
  const m = (x: number, y: number) => ({ x, y, visible: true });
  return {
    imageUri: uri, width: w, height: h, closeUp: false,
    marks: { found: true, headOn: true, earsAlert: true, earTipLeft: m(0.36, 0.52), earTipRight: m(0.64, 0.52), antlerLeft: m(0.33, 0.3), antlerRight: m(0.67, 0.3), pointsLeft: 4, pointsRight: 4, pointsConfidence: 'estimated' },
  };
}

export class LimitError extends Error {
  constructor(message: string, readonly used: number, readonly limit: number, readonly plan: string) { super(message); this.name = 'LimitError'; }
}
export interface UsageInfo { used: number; limit: number; plan: 'free' | 'pro' | 'legacy' | 'unmetered'; month: string }
/** Preview: a SAMPLE allowance, to show where it appears. */
export async function fetchUsage(): Promise<UsageInfo | null> {
  return { used: 3, limit: 20, plan: 'free', month: new Date().toISOString().slice(0, 7) };
}
export const phoneId = () => 'preview';
