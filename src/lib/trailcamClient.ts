// Sends one photo to the FieldCheck analysis server. The photo is shrunk on the phone first
// (1280 px wide, JPEG) so uploads are quick on weak signal and cheap to analyze.
import Constants from 'expo-constants';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { validateResult, type TrailcamResult } from '../engine/trailcam';

const extra = () => (Constants.expoConfig?.extra ?? {}) as { analyzerUrl?: string; analyzerKey?: string };
export const analyzerConfigured = () => !!extra().analyzerUrl;
export const IS_SAMPLE = false;

export async function analyzePhoto(uri: string): Promise<{ result: TrailcamResult; model: string }> {
  const { analyzerUrl, analyzerKey } = extra();
  if (!analyzerUrl) throw new Error('Photo analysis is not set up in this build.');
  const ref = await ImageManipulator.manipulate(uri).resize({ width: 1280 }).renderAsync();
  const img = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.75, base64: true });
  if (!img.base64) throw new Error('Could not read the photo.');

  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetch(analyzerUrl.replace(/\/$/, '') + '/v1/analyze', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-fieldcheck-key': analyzerKey ?? '' },
      body: JSON.stringify({ image: img.base64, mediaType: 'image/jpeg' }),
    });
    const body = (await r.json().catch(() => ({}))) as { result?: unknown; model?: string; error?: string };
    if (!r.ok) throw new Error(body.error || `server answered ${r.status}`);
    const result = validateResult(body.result);
    if (!result) throw new Error('The analysis came back unreadable.');
    return { result, model: body.model ?? 'unknown' };
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw new Error('Timed out. Check your signal and retry.');
    throw e instanceof Error ? e : new Error('Analysis failed.');
  } finally {
    clearTimeout(t);
  }
}
