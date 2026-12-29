// Unique filenames for photos copied into app storage. Pure, so it is unit-tested;
// store.ts supplies the clock, a per-session counter, and a random suffix.
//
// A bare Date.now() name collides when photos are persisted in the same millisecond
// (batch trail-cam import, main + side harvest photos saved back to back), silently
// overwriting the earlier photo. The counter guarantees uniqueness within a session
// even at the same millisecond with the same random draw; the random suffix guards
// across restarts if the clock repeats a millisecond.
export function uniquePhotoFilename(uri: string, nowMs: number, seq: number, random: string): string {
  const ext = (uri.split('.').pop() || 'jpg').split('?')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
  const suffix = random.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'x';
  return `${nowMs}-${seq}-${suffix}.${ext.length >= 2 && ext.length <= 4 ? ext : 'jpg'}`;
}
