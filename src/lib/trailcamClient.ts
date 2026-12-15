// Sends one photo to the Brushline analysis server. The photo is shrunk on the phone first
// (1280 px wide, JPEG) so uploads are quick on weak signal and cheap to analyze.
import Constants from 'expo-constants';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { cropRect, validateMarks, validateResult, type MarksResult, type TrailcamResult } from '../engine/trailcam';
import { analyzeTwoPass } from '../engine/twoPass';
import { getKv, setKv } from '../db/store';

/** First look is cheap: 1024 px is plenty to find animals and the buck's head. */
const OVERVIEW_WIDTH = 1024;

/** Raised when the monthly photo-check allowance is used up. */
export class LimitError extends Error {
  constructor(message: string, readonly used: number, readonly limit: number, readonly plan: string) { super(message); this.name = 'LimitError'; }
}

/** Anonymous id for this install. It also becomes the RevenueCat user id, so Pro follows it. */
export function phoneId(): string {
  let id = getKv('userId');
  if (!id) {
    id = 'fc-' + Array.from({ length: 24 }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 36)]).join('');
    setKv('userId', id);
  }
  return id;
}

export interface UsageInfo { used: number; limit: number; plan: 'free' | 'pro' | 'legacy' | 'unmetered'; month: string }

export async function fetchUsage(): Promise<UsageInfo | null> {
  const { analyzerUrl, analyzerKey } = extra();
  if (!analyzerUrl) return null;
  try {
    const r = await fetch(analyzerUrl.replace(/\/$/, '') + '/v1/usage', { headers: { 'x-fieldcheck-key': analyzerKey ?? '', 'x-fieldcheck-user': phoneId() } });
    return r.ok ? ((await r.json()) as UsageInfo) : null;
  } catch { return null; }
}

const extra = () => (Constants.expoConfig?.extra ?? {}) as { analyzerUrl?: string; analyzerKey?: string };
export const analyzerConfigured = () => !!extra().analyzerUrl;
export const IS_SAMPLE = false;

/** Shrinks (and optionally crops) a photo on the phone and returns base64 JPEG. */
async function jpeg(uri: string, crop?: { originX: number; originY: number; width: number; height: number }, maxWidth = 1280): Promise<string> {
  let ctx = ImageManipulator.manipulate(uri);
  if (crop) ctx = ctx.crop(crop);
  // Whole photo: always shrink to maxWidth. Crop: shrink only if it is wider than that.
  if (!crop || crop.width > maxWidth) ctx = ctx.resize({ width: maxWidth });
  const ref = await ctx.renderAsync();
  const img = await ref.saveAsync({ format: SaveFormat.JPEG, compress: crop ? 0.85 : 0.75, base64: true });
  if (!img.base64) throw new Error('Could not read the photo.');
  return img.base64;
}

async function callServer(mode: 'overview' | 'detail' | 'marks', image: string) {
  const { analyzerUrl, analyzerKey } = extra();
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 60000);
  try {
    const r = await fetch(analyzerUrl!.replace(/\/$/, '') + '/v1/analyze', {
      method: 'POST',
      signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-fieldcheck-key': analyzerKey ?? '', 'x-fieldcheck-user': phoneId() },
      body: JSON.stringify({ image, mediaType: 'image/jpeg', mode }),
    });
    const body = (await r.json().catch(() => ({}))) as { result?: unknown; detail?: unknown; marks?: unknown; model?: string; error?: string; message?: string; used?: number; limit?: number; plan?: string };
    if (r.status === 402) throw new LimitError(body.message || 'Monthly photo checks are used up.', body.used ?? 0, body.limit ?? 0, body.plan ?? 'free');
    if (!r.ok) throw new Error(body.error || `server answered ${r.status}`);
    return body;
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError') throw new Error('Timed out. Check your signal and retry.');
    throw e instanceof Error ? e : new Error('Analysis failed.');
  } finally {
    clearTimeout(t);
  }
}

/**
 * Two looks: the whole photo shrunk to 1280 px, then (for bucks) a full-resolution crop of
 * the head so tines aren't lost to shrinking.
 */
export async function analyzePhoto(uri: string): Promise<{ result: TrailcamResult; model: string }> {
  if (!extra().analyzerUrl) throw new Error('Photo analysis is not set up in this build.');
  let size: { width: number; height: number } | null = null;
  return analyzeTwoPass({
    overviewImage: async () => {
      const ref = await ImageManipulator.manipulate(uri).renderAsync();
      size = { width: ref.width, height: ref.height };
      return jpeg(uri, undefined, OVERVIEW_WIDTH);
    },
    cropImage: async (box) => (size ? jpeg(uri, cropRect(box, size.width, size.height), 1280) : null),
    call: callServer,
  });
}

export interface AutoMark {
  /** The image the dots belong to: a zoomed close-up of the head when one could be made. */
  imageUri: string;
  width: number;
  height: number;
  marks: MarksResult;
  closeUp: boolean;
}

/**
 * Spread aid: find the buck's head, cut a full-resolution close-up, and ask for the four
 * dot positions (ear tips, inside of each beam) on that close-up.
 */
export async function autoMarkPhoto(uri: string, _w?: number, _h?: number): Promise<AutoMark> {
  if (!extra().analyzerUrl) throw new Error('Auto-mark is not set up in this build. Mark the dots by hand.');
  const full = await ImageManipulator.manipulate(uri).renderAsync();
  const ov = validateResult((await callServer('overview', await jpeg(uri, undefined, OVERVIEW_WIDTH))).result);
  const box = ov?.focusBox ?? null;
  let ctx = ImageManipulator.manipulate(uri);
  if (box) {
    const c = cropRect(box, full.width, full.height, 0.45, 400);
    ctx = ctx.crop(c);
    if (c.width > 1280) ctx = ctx.resize({ width: 1280 });
  } else {
    ctx = ctx.resize({ width: Math.min(1280, full.width) });
  }
  const img = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
  if (!img.base64) throw new Error('Could not read the photo.');
  const marks = validateMarks((await callServer('marks', img.base64)).marks);
  if (!marks) throw new Error('The marks came back unreadable. Mark the dots by hand.');
  return { imageUri: img.uri, width: img.width, height: img.height, marks, closeUp: !!box };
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
