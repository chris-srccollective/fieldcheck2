// Background queue for trail-cam photos. It lives outside any screen, so switching tabs never
// strands a photo, and every finished photo notifies whoever is listening.
import { analyzePhoto, LimitError } from './trailcamClient';
import { listTrailcam, setTrailcamError, setTrailcamResult } from '../db/store';

/** Set when the monthly allowance runs out; waiting photos stay queued until it's cleared. */
let limitMessage: string | null = null;
export const queueLimit = () => limitMessage;
/** Call after the allowance changes (new month, upgrade) to resume waiting photos. */
export function clearLimit() { limitMessage = null; }

// Three at a time: faster batches without hitting the API's per-minute limits on new accounts.
const CONCURRENCY = 3;
/** Whole-job limit: resize + upload + analysis. Anything slower is marked failed and can be retried. */
const JOB_TIMEOUT_MS = 90_000;

const active = new Set<number>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function subscribeQueue(l: () => void): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
export const isAnalyzing = (id: number) => active.has(id);

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Took too long. Check your signal and tap Retry.')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

/** Starts work on waiting photos, oldest first. Safe to call any time. */
export function pumpQueue() {
  while (!limitMessage && active.size < CONCURRENCY) {
    const next = listTrailcam().reverse().find((p) => p.status === 'pending' && !active.has(p.id));
    if (!next) break;
    active.add(next.id);
    withTimeout(analyzePhoto(next.photoUri), JOB_TIMEOUT_MS)
      .then(({ result, model }) => setTrailcamResult(next.id, result, model))
      .catch((e) => {
        // Out of checks: leave the photo waiting (not failed) and pause the queue.
        if (e instanceof LimitError) { limitMessage = e.message; return; }
        setTrailcamError(next.id, e instanceof Error ? e.message : 'Analysis failed.');
      })
      .finally(() => { active.delete(next.id); emit(); pumpQueue(); });
  }
  emit();
}
