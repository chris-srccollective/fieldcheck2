// The two-look photo check, shared by the phone app and the accuracy scorer so both behave
// the same. Look 1: the whole photo, shrunk. Look 2 (bucks only): a full-resolution close-up
// of the head, so tines aren't lost to shrinking.
import { mergeDetail, validateDetail, validateResult, type Box, type TrailcamResult } from './trailcam.ts';

export interface TwoPassDeps {
  /** Base64 JPEG of the whole photo, shrunk for the overview. */
  overviewImage: () => Promise<string>;
  /** Base64 JPEG of the full-resolution crop around box, or null if cropping isn't possible. */
  cropImage: (box: Box) => Promise<string | null>;
  /** Calls the server. Returns the parsed JSON body or throws with a readable message. */
  call: (mode: 'overview' | 'detail', image: string) => Promise<{ result?: unknown; detail?: unknown; model?: string }>;
}

/** Only worth a close-up when the head is small in the frame. */
export const CLOSE_UP_MAX_SHARE = 0.5;

export async function analyzeTwoPass(deps: TwoPassDeps): Promise<{ result: TrailcamResult; model: string }> {
  const overview = await deps.overviewImage();
  const first = await deps.call('overview', overview);
  let result = validateResult(first.result);
  if (!result) throw new Error('The analysis came back unreadable.');
  let model = first.model ?? 'unknown';

  const buck = result.animals.some((a) => a.deer?.deerClass === 'buck' && a.deer.antlers !== 'none');
  const box = result.focusBox;
  // The detail model gets its say on every buck: a poor overview or a missing/large focus
  // box no longer vetoes it. Without a usable box it re-reads the whole photo.
  if (buck) {
    try {
      const crop = box && box.width < CLOSE_UP_MAX_SHARE ? await deps.cropImage(box) : overview;
      if (crop) {
        const second = await deps.call('detail', crop);
        const merged = mergeDetail(result, validateDetail(second.detail));
        if (merged.closeUp) { result = merged; model = second.model && second.model !== model ? `${model} + ${second.model}` : model; }
      }
    } catch {
      // A failed close-up keeps the overview answer; it is never worse than one look.
    }
  }
  return { result, model };
}
