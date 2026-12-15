// Trail cams usually fire 3-5 shots per trigger. Grouping those shots and analyzing one per
// burst cuts photo-check costs (and the user's monthly allowance) by more than half.

/** Shots this close together (by the photo's own timestamp) count as one burst. */
export const BURST_GAP_MS = 15_000;
export const MAX_BURST = 10;

/** Reads the EXIF capture time ("2026:11:14 06:32:10") as local time in ms, or null. */
export function exifTime(exif: Record<string, unknown> | null | undefined): number | null {
  const raw = exif?.DateTimeOriginal ?? exif?.DateTimeDigitized ?? exif?.DateTime;
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  const t = new Date(y, mo - 1, d, h, mi, s).getTime();
  return Number.isFinite(t) && y > 1990 ? t : null;
}

/**
 * Groups photos into bursts. Each group's first photo is the one analyzed.
 * Photos without a time stay on their own. Returns groups of ids in time order.
 */
export function groupBursts(items: { id: number; takenAt: number | null }[], gapMs = BURST_GAP_MS): number[][] {
  const timed = items.filter((i) => i.takenAt !== null).sort((a, b) => a.takenAt! - b.takenAt! || a.id - b.id);
  const groups: number[][] = [];
  let last: number | null = null;
  for (const it of timed) {
    const g = groups[groups.length - 1];
    if (g && last !== null && it.takenAt! - last <= gapMs && g.length < MAX_BURST) g.push(it.id);
    else groups.push([it.id]);
    last = it.takenAt;
  }
  for (const it of items) if (it.takenAt === null) groups.push([it.id]);
  return groups;
}
