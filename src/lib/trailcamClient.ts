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

/** Checks the server address and key without sending a photo. Returns a plain message. */
export async function testConnection(): Promise<string> {
  const { analyzerUrl, analyzerKey } = extra();
  if (!analyzerUrl) return 'Not set up: this build has no analysis server address (FIELDCHECK_ANALYZER_URL).';
  if (!/^https:\/\//.test(analyzerUrl)) return `The server address must start with https:// (it is "${analyzerUrl}").`;
  const base = analyzerUrl.replace(/\/$/, '');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const h = await fetch(base + '/v1/health', { signal: ctl.signal });
    if (!h.ok) return `Reached ${base} but it answered ${h.status}. Check the address.`;
    // An empty image tells us whether the key is accepted without paying for an analysis.
    const r = await fetch(base + '/v1/analyze', {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-fieldcheck-key': analyzerKey ?? '' },
      body: JSON.stringify({ image: '' }),
    });
    if (r.status === 401) return analyzerKey ? 'Server reached, but it rejected the app key. FIELDCHECK_ANALYZER_KEY must match the APP_KEY secret.' : 'Server reached, but this build has no app key (FIELDCHECK_ANALYZER_KEY).';
    if (r.status === 400) return `Connected to ${base}. Address and key are good.`;
    return `Server answered ${r.status}. Check the server logs (npx wrangler tail).`;
  } catch (e) {
    return e instanceof Error && e.name === 'AbortError' ? `No answer from ${base} within 15 seconds.` : `Could not reach ${base}: ${e instanceof Error ? e.message : 'network error'}.`;
  } finally {
    clearTimeout(t);
  }
}
