// Pure helpers for Brushline groups: invite codes and scoreboard ranking.
// No network, no Supabase types — unit-testable and shared by lib + UI.

export type GroupKind = 'casual' | 'tournament';
export type MembershipStatus = 'active' | 'pending' | 'removed' | 'left';
export type EntryStatus = 'pending' | 'approved' | 'rejected' | 'removed';

/** Alphabet used by the server-side code generator (no 0/O/1/I/L lookalikes). */
export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 8;

/** Strips separators/case so "ab3d-ef7h", "AB3D EF7H" and "ab3def7h" all match. */
export function normalizeInviteCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** Display form: XXXX-XXXX. Shorter partial input is returned normalized. */
export function formatInviteCode(raw: string): string {
  const code = normalizeInviteCode(raw).slice(0, INVITE_CODE_LENGTH);
  return code.length > 4 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function isValidInviteCode(raw: string): boolean {
  const code = normalizeInviteCode(raw);
  return (
    code.length === INVITE_CODE_LENGTH &&
    [...code].every((ch) => INVITE_CODE_ALPHABET.includes(ch))
  );
}

export interface ScoreboardEntry {
  id: string;
  userId: string;
  status: EntryStatus;
  brushlineScore: number | null;
  submittedAt?: string | null;
}

export interface RankedEntry<T extends ScoreboardEntry> {
  entry: T;
  rank: number;
}

/**
 * Ranks approved, scored entries best-first. With perUser (the default for
 * both buddy groups and tournaments) only each hunter's best entry counts,
 * so one hot lease can't fill the whole board. Ties share a rank
 * (1, 2, 2, 4); earlier submission wins the tiebreak for ordering only.
 */
export function rankScoreboard<T extends ScoreboardEntry>(
  entries: T[],
  opts: { perUser?: boolean; limit?: number } = {},
): RankedEntry<T>[] {
  const perUser = opts.perUser ?? true;
  const eligible = entries
    .filter((e) => e.status === 'approved' && e.brushlineScore != null)
    .sort((a, b) => {
      const byScore = (b.brushlineScore as number) - (a.brushlineScore as number);
      if (byScore !== 0) return byScore;
      return (a.submittedAt ?? '').localeCompare(b.submittedAt ?? '');
    });

  const seen = new Set<string>();
  const ranked: RankedEntry<T>[] = [];
  for (const entry of eligible) {
    if (perUser) {
      if (seen.has(entry.userId)) continue;
      seen.add(entry.userId);
    }
    const prev = ranked[ranked.length - 1];
    const rank =
      prev && prev.entry.brushlineScore === entry.brushlineScore
        ? prev.rank
        : ranked.length + 1;
    ranked.push({ entry, rank });
    if (opts.limit != null && ranked.length >= opts.limit) break;
  }
  return ranked;
}
