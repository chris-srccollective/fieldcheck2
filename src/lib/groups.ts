// Typed groups API over Supabase (schema: supabase/migrations/0001_groups.sql).
// Every function throws a clear Error when groups are unconfigured or the
// user is signed out, so UI code can show error.message directly.
import * as WebBrowser from 'expo-web-browser';
import type { Session, User } from '@supabase/supabase-js';
import { requireSupabase, supabase, supabaseConfigured } from './supabase';
import {
  isValidInviteCode,
  normalizeInviteCode,
  type EntryStatus,
  type GroupKind,
  type MembershipStatus,
} from '../engine/groups';

export { supabaseConfigured };
export type { EntryStatus, GroupKind, MembershipStatus };

export interface GroupSummary {
  id: string;
  name: string;
  description: string | null;
  kind: GroupKind;
  role: 'owner' | 'admin' | 'member';
  status: MembershipStatus;
  seasonLabel: string | null;
  startsAt: string | null;
  endsAt: string | null;
}

export interface CreatedGroup {
  groupId: string;
  name: string;
  kind: GroupKind;
  divisionId: string;
  inviteCode: string; // normalized; format with formatInviteCode for display
}

export interface RedeemedInvite {
  groupId: string;
  name: string;
  kind: GroupKind;
  status: MembershipStatus; // 'pending' when organizer must approve the join
  alreadyMember: boolean;
}

export interface GroupEntry {
  id: string;
  groupId: string;
  divisionId: string;
  userId: string;
  displayName: string;
  kind: 'harvest' | 'trailcam' | 'sighting';
  photoPath: string | null;
  deerClass: string | null;
  pointsLeft: number | null;
  pointsRight: number | null;
  spreadIn: number | null;
  weightLb: number | null;
  brushlineScore: number | null;
  scoreConfidence: 'high' | 'medium' | 'low' | null;
  countyName: string | null;
  takenAt: string | null;
  submittedAt: string;
  status: EntryStatus;
}

export interface ShareEntryInput {
  groupId: string;
  divisionId: string;
  kind: 'harvest' | 'trailcam' | 'sighting';
  photoPath?: string | null; // entry-photos key: {group_id}/{user_id}/{file}
  deerClass?: 'buck' | 'doe' | 'unknown' | null;
  pointsLeft?: number | null;
  pointsRight?: number | null;
  spreadIn?: number | null;
  spreadSource?: 'photo' | 'tape' | 'dots' | null;
  weightLb?: number | null;
  weightSource?: 'scale' | 'girth' | 'photo' | null;
  brushlineScore?: number | null;
  scoreConfidence?: 'high' | 'medium' | 'low' | null;
  countyName?: string | null; // opt-in only; never lat/lon
  takenAt?: string | null;
  clientEntryId?: string | null;
}

async function requireUser(): Promise<User> {
  const sb = requireSupabase();
  const { data, error } = await sb.auth.getUser();
  if (error || !data.user) throw new Error('Sign in to use groups.');
  return data.user;
}

function fail(error: { message: string } | null): never {
  throw new Error(error?.message ?? 'Something went wrong. Try again.');
}

// --- Auth -------------------------------------------------------------------

export async function getSession(): Promise<Session | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session;
}

/** Subscribe to sign-in/out. Returns an unsubscribe function. */
export function onAuthChange(cb: (session: Session | null) => void): () => void {
  if (!supabase) return () => {};
  const { data } = supabase.auth.onAuthStateChange((_event, session) => cb(session));
  return () => data.subscription.unsubscribe();
}

/** Email magic link. The link returns to the app via the brushline:// scheme. */
export async function signInWithEmailMagicLink(email: string): Promise<void> {
  const sb = requireSupabase();
  const clean = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) throw new Error('Enter a valid email address.');
  const { error } = await sb.auth.signInWithOtp({
    email: clean,
    options: { emailRedirectTo: 'brushline://auth-callback' },
  });
  if (error) fail(error);
}

/**
 * Sign in with Apple — placeholder-ready. Finishing this needs the
 * expo-apple-authentication native module (new build) plus the Apple
 * provider enabled in the Supabase dashboard; then this exchanges the native
 * identity token via sb.auth.signInWithIdToken({ provider: 'apple', token }).
 */
export async function signInWithApple(): Promise<void> {
  requireSupabase();
  throw new Error('Sign in with Apple is coming in the next build. Use email for now.');
}

/** Google via Supabase OAuth in an auth browser session. */
export async function signInWithGoogle(): Promise<void> {
  const sb = requireSupabase();
  const redirectTo = 'brushline://auth-callback';
  const { data, error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error || !data.url) fail(error);
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== 'success') throw new Error('Google sign-in was cancelled.');
  const code = new URL(result.url).searchParams.get('code');
  if (!code) throw new Error('Google sign-in did not return a code. Try email instead.');
  const { error: exchangeError } = await sb.auth.exchangeCodeForSession(code);
  if (exchangeError) fail(exchangeError);
}

export async function signOut(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export async function updateDisplayName(displayName: string): Promise<void> {
  const sb = requireSupabase();
  const user = await requireUser();
  const clean = displayName.trim();
  if (!clean || clean.length > 40) throw new Error('Display name must be 1–40 characters.');
  const { error } = await sb.from('profiles').update({ display_name: clean }).eq('id', user.id);
  if (error) fail(error);
}

// --- Groups -----------------------------------------------------------------

export async function getMyGroups(): Promise<GroupSummary[]> {
  const sb = requireSupabase();
  const user = await requireUser();
  const { data, error } = await sb
    .from('memberships')
    .select('role, status, groups (id, name, description, kind, season_label, starts_at, ends_at, archived_at)')
    .eq('user_id', user.id)
    .in('status', ['active', 'pending']);
  if (error) fail(error);
  type Row = {
    role: GroupSummary['role'];
    status: MembershipStatus;
    groups: {
      id: string; name: string; description: string | null; kind: GroupKind;
      season_label: string | null; starts_at: string | null; ends_at: string | null;
      archived_at: string | null;
    } | null;
  };
  return ((data ?? []) as unknown as Row[])
    .filter((r) => r.groups && !r.groups.archived_at)
    .map((r) => ({
      id: r.groups!.id,
      name: r.groups!.name,
      description: r.groups!.description,
      kind: r.groups!.kind,
      role: r.role,
      status: r.status,
      seasonLabel: r.groups!.season_label,
      startsAt: r.groups!.starts_at,
      endsAt: r.groups!.ends_at,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function createGroup(input: {
  name: string;
  kind: GroupKind;
  description?: string | null;
  startsAt?: string | null;
  endsAt?: string | null;
  seasonLabel?: string | null;
}): Promise<CreatedGroup> {
  const sb = requireSupabase();
  await requireUser();
  if (!input.name.trim()) throw new Error('Give the group a name.');
  const { data, error } = await sb.rpc('create_group', {
    p_name: input.name.trim(),
    p_kind: input.kind,
    p_description: input.description ?? null,
    p_starts_at: input.startsAt ?? null,
    p_ends_at: input.endsAt ?? null,
    p_season_label: input.seasonLabel ?? null,
  });
  if (error) fail(error);
  const d = data as { group_id: string; name: string; kind: GroupKind; division_id: string; invite_code: string };
  return { groupId: d.group_id, name: d.name, kind: d.kind, divisionId: d.division_id, inviteCode: d.invite_code };
}

export async function previewInvite(code: string): Promise<{ name: string; kind: GroupKind; memberCount: number } | null> {
  const sb = requireSupabase();
  if (!isValidInviteCode(code)) return null;
  const { data, error } = await sb.rpc('preview_invite', { p_code: normalizeInviteCode(code) });
  if (error) fail(error);
  if (!data) return null;
  const d = data as { name: string; kind: GroupKind; member_count: number };
  return { name: d.name, kind: d.kind, memberCount: d.member_count };
}

export async function redeemInvite(code: string): Promise<RedeemedInvite> {
  const sb = requireSupabase();
  await requireUser();
  if (!isValidInviteCode(code)) throw new Error('That invite code does not look right. Codes are 8 characters, like AB3D-EF7H.');
  const { data, error } = await sb.rpc('redeem_invite', { p_code: normalizeInviteCode(code) });
  if (error) fail(error);
  const d = data as { group_id: string; name: string; kind: GroupKind; status: MembershipStatus; already_member: boolean };
  return { groupId: d.group_id, name: d.name, kind: d.kind, status: d.status, alreadyMember: d.already_member };
}

// --- Entries ----------------------------------------------------------------

export async function getGroupEntries(groupId: string, divisionId?: string): Promise<GroupEntry[]> {
  const sb = requireSupabase();
  await requireUser();
  let query = sb
    .from('entries')
    .select('id, group_id, division_id, user_id, kind, photo_path, deer_class, points_left, points_right, spread_in, weight_lb, brushline_score, score_confidence, county_name, taken_at, submitted_at, status, profiles!entries_user_id_fkey (display_name)')
    .eq('group_id', groupId)
    .order('submitted_at', { ascending: false });
  if (divisionId) query = query.eq('division_id', divisionId);
  const { data, error } = await query;
  if (error) fail(error);
  type Row = Record<string, unknown> & { profiles: { display_name: string } | null };
  return ((data ?? []) as unknown as Row[]).map((r) => ({
    id: r.id as string,
    groupId: r.group_id as string,
    divisionId: r.division_id as string,
    userId: r.user_id as string,
    displayName: r.profiles?.display_name ?? 'Hunter',
    kind: r.kind as GroupEntry['kind'],
    photoPath: (r.photo_path as string | null) ?? null,
    deerClass: (r.deer_class as string | null) ?? null,
    pointsLeft: (r.points_left as number | null) ?? null,
    pointsRight: (r.points_right as number | null) ?? null,
    spreadIn: r.spread_in == null ? null : Number(r.spread_in),
    weightLb: r.weight_lb == null ? null : Number(r.weight_lb),
    brushlineScore: r.brushline_score == null ? null : Number(r.brushline_score),
    scoreConfidence: (r.score_confidence as GroupEntry['scoreConfidence']) ?? null,
    countyName: (r.county_name as string | null) ?? null,
    takenAt: (r.taken_at as string | null) ?? null,
    submittedAt: r.submitted_at as string,
    status: r.status as EntryStatus,
  }));
}

/** Shares a copy of a local entry to a group. Status is set server-side. */
export async function shareEntry(input: ShareEntryInput): Promise<GroupEntry> {
  const sb = requireSupabase();
  const user = await requireUser();
  const { data, error } = await sb
    .from('entries')
    .insert({
      group_id: input.groupId,
      division_id: input.divisionId,
      user_id: user.id,
      kind: input.kind,
      photo_path: input.photoPath ?? null,
      deer_class: input.deerClass ?? null,
      points_left: input.pointsLeft ?? null,
      points_right: input.pointsRight ?? null,
      spread_in: input.spreadIn ?? null,
      spread_source: input.spreadSource ?? null,
      weight_lb: input.weightLb ?? null,
      weight_source: input.weightSource ?? null,
      brushline_score: input.brushlineScore ?? null,
      score_confidence: input.scoreConfidence ?? null,
      county_name: input.countyName ?? null,
      taken_at: input.takenAt ?? null,
      client_entry_id: input.clientEntryId ?? null,
    })
    .select('id')
    .single();
  if (error) fail(error);
  const entries = await getGroupEntries(input.groupId, input.divisionId);
  const created = entries.find((e) => e.id === (data as { id: string }).id);
  if (!created) throw new Error('Entry shared, but it could not be loaded back.');
  return created;
}

/** Short-lived signed URL for an entry photo (private bucket). */
export async function entryPhotoUrl(photoPath: string, expiresInSeconds = 3600): Promise<string> {
  const sb = requireSupabase();
  await requireUser();
  const { data, error } = await sb.storage.from('entry-photos').createSignedUrl(photoPath, expiresInSeconds);
  if (error || !data?.signedUrl) fail(error);
  return data.signedUrl;
}

// --- Safety -----------------------------------------------------------------

export async function reportEntry(entryId: string, reason: string, detail?: string): Promise<void> {
  const sb = requireSupabase();
  const user = await requireUser();
  if (!reason.trim()) throw new Error('Pick a reason for the report.');
  const { error } = await sb.from('reports').insert({
    reporter_id: user.id,
    entry_id: entryId,
    reason: reason.trim(),
    detail: detail?.trim() || null,
  });
  if (error) fail(error);
}

export async function reportUser(reportedUserId: string, reason: string, detail?: string): Promise<void> {
  const sb = requireSupabase();
  const user = await requireUser();
  if (!reason.trim()) throw new Error('Pick a reason for the report.');
  const { error } = await sb.from('reports').insert({
    reporter_id: user.id,
    reported_user_id: reportedUserId,
    reason: reason.trim(),
    detail: detail?.trim() || null,
  });
  if (error) fail(error);
}

/** Blocking hides that hunter's entries and photos from you immediately (RLS). */
export async function blockUser(blockedUserId: string): Promise<void> {
  const sb = requireSupabase();
  const user = await requireUser();
  if (blockedUserId === user.id) throw new Error('You cannot block yourself.');
  const { error } = await sb
    .from('blocks')
    .upsert({ blocker_id: user.id, blocked_id: blockedUserId }, { onConflict: 'blocker_id,blocked_id' });
  if (error) fail(error);
}

export async function unblockUser(blockedUserId: string): Promise<void> {
  const sb = requireSupabase();
  const user = await requireUser();
  const { error } = await sb.from('blocks').delete().eq('blocker_id', user.id).eq('blocked_id', blockedUserId);
  if (error) fail(error);
}
