// Browser preview: the page can't reach the analysis server, so it returns rotating SAMPLE
// results to show how the screen works. They do not describe the photo you picked.
import type { TrailcamResult } from '../engine/trailcam';

export const analyzerConfigured = () => true;
export const IS_SAMPLE = true;

const deer = (o: Partial<NonNullable<TrailcamResult['animals'][0]['deer']>>) => ({
  deerClass: 'buck' as const, antlers: 'hard' as const, pointsLeft: 4, pointsRight: 4, unbranchedAntler: 'no' as const,
  spreadVsEars: 'wider' as const, headOn: true, earsAlert: true, ...o,
});
const SAMPLES: TrailcamResult[] = [
  { imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 1, deer: deer({}) }] },
  { imageQuality: 'fair', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 1, deer: deer({ pointsLeft: 3, pointsRight: 3, spreadVsEars: 'narrower' }) }] },
  { imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 1, deer: deer({ pointsLeft: 1, pointsRight: 3, unbranchedAntler: 'yes', spreadVsEars: 'narrower' }) }] },
  { imageQuality: 'fair', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 1, deer: deer({ headOn: false, spreadVsEars: 'unclear', pointsLeft: 5, pointsRight: null }) }] },
  { imageQuality: 'good', empty: false, notes: '', animals: [{ species: 'white-tailed deer', count: 3, deer: deer({ deerClass: 'doe', antlers: 'none', pointsLeft: null, pointsRight: null, unbranchedAntler: 'unsure', spreadVsEars: 'unclear' }) }] },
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
