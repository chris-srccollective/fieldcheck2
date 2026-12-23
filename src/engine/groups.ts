// Pure helpers for Brushline groups: invite codes and scoreboard ranking.
// No network, no Supabase types — unit-testable and shared by lib + UI.
import { legacyConfidencePct, legacyScoreToClass } from './score.ts';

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
  /** Legacy score-version-1 grade (0-100); converted for display/ranking. */
  brushlineScore: number | null;
  /** Class Score in gross inches (score version 2). */
  classScore?: number | null;
  /** Confidence Score 0-100% (score version 2). */
  confidenceScore?: number | null;
  submittedAt?: string | null;
}

/** Effective Class Score: v2 value when present, else converted legacy grade. */
export function effectiveClassScore(e: Pick<ScoreboardEntry, 'brushlineScore' | 'classScore'>): number | null {
  if (e.classScore != null) return e.classScore;
  return e.brushlineScore != null ? legacyScoreToClass(e.brushlineScore) : null;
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
    .filter((e) => e.status === 'approved' && effectiveClassScore(e) != null)
    .sort((a, b) => {
      const byScore = (effectiveClassScore(b) as number) - (effectiveClassScore(a) as number);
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
      prev && effectiveClassScore(prev.entry) === effectiveClassScore(entry)
        ? prev.rank
        : ranked.length + 1;
    ranked.push({ entry, rank });
    if (opts.limit != null && ranked.length >= opts.limit) break;
  }
  return ranked;
}

/** Message texted to buddies with an invite code (share sheet / SMS). */
export function inviteShareMessage(groupName: string, code: string): string {
  return (
    `Join "${groupName}" on Brushline — our private group for deer photos and the scoreboard.\n\n` +
    `Invite code: ${formatInviteCode(code)}\n\n` +
    `Open Brushline, go to the Groups tab, sign in, and enter the code under "Join with a code".`
  );
}

/**
 * Profiles start as "Hunter" (server default) or with whatever name the
 * sign-in provider supplied. Prompt for a real display name when it's still
 * the placeholder, so scoreboards don't fill up with Hunters.
 */
export function needsDisplayName(displayName: string | null | undefined): boolean {
  const name = (displayName ?? '').trim();
  return name.length === 0 || name.toLowerCase() === 'hunter';
}

export interface EntryScoreFields {
  brushlineScore: number | null;
  classScore?: number | null;
  confidenceScore?: number | null;
  scoreConfidence: 'high' | 'medium' | 'low' | null;
  pointsLeft: number | null;
  pointsRight: number | null;
  spreadIn: number | null;
  weightLb: number | null;
}

/** One-line summary for feed/scoreboard rows, e.g. "Class 114 · Confidence 55% · 8 pts (4+4) · 15.0\" spread". */
export function entryScoreLine(e: EntryScoreFields): string {
  const parts: string[] = [];
  const cls = effectiveClassScore(e);
  const confPct = e.confidenceScore ?? legacyConfidencePct(e.scoreConfidence);
  if (cls != null) parts.push(`Class ${Math.round(cls)}`);
  if (cls != null && confPct != null) parts.push(`Confidence ${Math.round(confPct)}%`);
  if (e.pointsLeft != null && e.pointsRight != null) {
    parts.push(`${e.pointsLeft + e.pointsRight} pts (${e.pointsLeft}+${e.pointsRight})`);
  } else if (e.pointsLeft != null || e.pointsRight != null) {
    parts.push(`${e.pointsLeft ?? e.pointsRight} pts one side`);
  }
  if (e.spreadIn != null) parts.push(`${e.spreadIn.toFixed(1)}" spread`);
  if (e.weightLb != null) parts.push(`${Math.round(e.weightLb)} lb`);
  return parts.join(' · ');
}

/** Short date for entry rows: "Dec 21, 2026". Empty string for bad input. */
export function formatEntryDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Approximate spread (inches) implied by a spread-vs-ears photo call. */
export function spreadInchesFromVsEars(spreadVsEars: string | null | undefined): number | null {
  switch (spreadVsEars) {
    case 'narrower': return 11.5;
    case 'about equal': return 13;
    case 'wider': return 15;
    default: return null;
  }
}

/** UUID v4 from Math.random — uniqueness for storage paths, not a secret. */
export function makeUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
