// Typed groups API over Supabase (schema: supabase/migrations/0001_groups.sql).
// Every function throws a clear Error when groups are unconfigured or the
// user is signed out, so UI code can show error.message directly.
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as AppleAuthentication from 'expo-apple-authentication';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { Session, User } from '@supabase/supabase-js';
import {
  AUTH_CALLBACK_URL,
  authCallbackErrorMessage,
  isAuthCallbackUrl,
  parseAuthCallback,
} from '../engine/authCallback';
import { requireSupabase, supabase, supabaseConfigured } from './supabase';
import {
  isValidInviteCode,
  makeUuid,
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
  classScore: number | null;
  confidenceScore: number | null;
  scoreConfidence: 'high' | 'medium' | 'low' | null;
  scoreVersion: number;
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
  classScore?: number | null;
  confidenceScore?: number | null;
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
 * Native Sign in with Apple (iOS only): gets an identity token from the OS
 * and exchanges it with Supabase. Requires the Apple provider enabled in
 * the Supabase dashboard with this app's bundle ID
 * (com.srccollective.fieldcheck) in its authorized client IDs.
 * On Android/web there is no native sheet, so this throws a clear message
 * and the UI hides the button there.
 */
export async function signInWithApple(): Promise<void> {
  const sb = requireSupabase();
  if (Platform.OS !== 'ios' || !(await AppleAuthentication.isAvailableAsync())) {
    throw new Error('Sign in with Apple is only available on iPhone/iPad. Use Google or email instead.');
  }
  let credential: AppleAuthentication.AppleAuthenticationCredential;
  try {
    credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') {
      throw new Error('Apple sign-in was cancelled.');
    }
    throw e instanceof Error ? e : new Error('Apple sign-in failed. Try email instead.');
  }
  if (!credential.identityToken) {
    throw new Error('Apple did not return a sign-in token. Try email instead.');
  }
  const { error } = await sb.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
  });
  if (error) fail(error);
  // Apple only shares the name on the very first sign-in; stash it on the
  // profile if we got one and the profile is still the "Hunter" placeholder.
  const fullName = credential.fullName
    ? AppleAuthentication.formatFullName(credential.fullName).trim()
    : '';
  if (fullName) {
    try {
      const profile = await getMyProfile();
      if (!profile.displayName || profile.displayName === 'Hunter') {
        await updateDisplayName(fullName.slice(0, 40));
      }
    } catch { /* display-name prompt in the UI will catch it */ }
  }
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
  await completeAuthFromUrl(result.url);
}

export async function signOut(): Promise<void> {
  if (!supabase) return;
  await supabase.auth.signOut();
}

// The auth-callback route and the Linking listener in _layout can both see
// the same redirect; PKCE codes are single-use, so dedupe by code.
let lastAuthCode: string | null = null;
let lastAuthPromise: Promise<Session> | null = null;

/**
 * Completes sign-in from a brushline://auth-callback redirect (magic link
 * tapped in email, or the Google OAuth browser returning). Handles the PKCE
 * `code` and, defensively, implicit-flow tokens in the fragment.
 */
export async function completeAuthFromUrl(url: string): Promise<Session> {
  const sb = requireSupabase();
  const cb = parseAuthCallback(url);
  if (cb.error || cb.errorDescription) throw new Error(authCallbackErrorMessage(cb));
  if (cb.code) {
    if (cb.code === lastAuthCode && lastAuthPromise) return lastAuthPromise;
    lastAuthCode = cb.code;
    lastAuthPromise = (async () => {
      const { data, error } = await sb.auth.exchangeCodeForSession(cb.code!);
      if (error || !data.session) {
        lastAuthCode = null;
        lastAuthPromise = null;
        throw new Error(
          'That sign-in link could not be completed. Links only work on the phone that requested them and expire quickly — request a fresh one from the Groups tab.',
        );
      }
      return data.session;
    })();
    return lastAuthPromise;
  }
  if (cb.accessToken && cb.refreshToken) {
    const { data, error } = await sb.auth.setSession({
      access_token: cb.accessToken,
      refresh_token: cb.refreshToken,
    });
    if (error || !data.session) fail(error);
    return data.session;
  }
  const existing = await getSession();
  if (existing) return existing;
  throw new Error(authCallbackErrorMessage(cb));
}

export { AUTH_CALLBACK_URL, isAuthCallbackUrl };

export interface MyProfile {
  id: string;
  displayName: string;
  homeCounty: string | null;
}

export async function getMyProfile(): Promise<MyProfile> {
  const sb = requireSupabase();
  const user = await requireUser();
  const { data, error } = await sb
    .from('profiles')
    .select('id, display_name, home_county')
    .eq('id', user.id)
    .maybeSingle();
  if (error) fail(error);
  // Profile row is created by trigger on signup; fall back gracefully if the
  // trigger hasn't landed yet so the UI can still prompt for a name.
  return {
    id: user.id,
    displayName: (data as { display_name: string } | null)?.display_name ?? '',
    homeCounty: (data as { home_county: string | null } | null)?.home_county ?? null,
  };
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
    .select('group_id, role, status, groups (id, name, description, kind, season_label, starts_at, ends_at, archived_at)')
    .eq('user_id', user.id)
    .in('status', ['active', 'pending']);
  if (error) fail(error);
  type Row = {
    group_id: string;
    role: GroupSummary['role'];
    status: MembershipStatus;
    groups: {
      id: string; name: string; description: string | null; kind: GroupKind;
      season_label: string | null; starts_at: string | null; ends_at: string | null;
      archived_at: string | null;
    } | null;
  };
  return ((data ?? []) as unknown as Row[])
    .filter((r) => !r.groups?.archived_at)
    .map((r) => r.groups ? {
      id: r.groups.id,
      name: r.groups.name,
      description: r.groups.description,
      kind: r.groups.kind,
      role: r.role,
      status: r.status,
      seasonLabel: r.groups.season_label,
      startsAt: r.groups.starts_at,
      endsAt: r.groups.ends_at,
    } : {
      // Pending tournament join: RLS hides the group row until the organizer
      // approves, but the membership is the user's own, so show a placeholder.
      id: r.group_id,
      name: 'Tournament',
      description: null,
      kind: 'tournament' as GroupKind,
      role: r.role,
      status: r.status,
      seasonLabel: null,
      startsAt: null,
      endsAt: null,
    })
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
    .select('id, group_id, division_id, user_id, kind, photo_path, deer_class, points_left, points_right, spread_in, weight_lb, brushline_score, class_score, confidence_score, score_confidence, score_version, county_name, taken_at, submitted_at, status, profiles!entries_user_id_fkey (display_name)')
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
    classScore: r.class_score == null ? null : Number(r.class_score),
    confidenceScore: r.confidence_score == null ? null : Number(r.confidence_score),
    scoreVersion: r.score_version == null ? 1 : Number(r.score_version),
    scoreConfidence: (r.score_confidence as GroupEntry['scoreConfidence']) ?? null,
    countyName: (r.county_name as string | null) ?? null,
    takenAt: (r.taken_at as string | null) ?? null,
    submittedAt: r.submitted_at as string,
    status: r.status as EntryStatus,
  }));
}

async function findSharedEntry(groupId: string, userId: string, clientEntryId: string): Promise<GroupEntry | null> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from('entries')
    .select('id')
    .eq('group_id', groupId)
    .eq('user_id', userId)
    .eq('client_entry_id', clientEntryId)
    .maybeSingle();
  if (error || !data) return null;
  const entries = await getGroupEntries(groupId);
  return entries.find((e) => e.id === (data as { id: string }).id) ?? null;
}

/** Shares a copy of a local entry to a group. Status is set server-side.
 *  Re-sharing the same local entry (clientEntryId) returns the existing
 *  group entry instead of duplicating it. */
export async function shareEntry(input: ShareEntryInput): Promise<GroupEntry> {
  const sb = requireSupabase();
  const user = await requireUser();
  if (input.clientEntryId) {
    const existing = await findSharedEntry(input.groupId, user.id, input.clientEntryId);
    if (existing) return existing;
  }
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
      class_score: input.classScore ?? null,
      confidence_score: input.confidenceScore ?? null,
      score_confidence: input.scoreConfidence ?? null,
      score_version: input.classScore != null ? 2 : 1,
      county_name: input.countyName ?? null,
      taken_at: input.takenAt ?? null,
      client_entry_id: input.clientEntryId ?? null,
    })
    .select('id')
    .single();
  if (error) {
    // Lost a race with a double-tap: the unique (group, user, client_entry_id)
    // constraint caught it — return the entry that won.
    if ((error as { code?: string }).code === '23505' && input.clientEntryId) {
      const existing = await findSharedEntry(input.groupId, user.id, input.clientEntryId);
      if (existing) return existing;
    }
    fail(error);
  }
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

/** Signed URLs for many entry photos at once; missing/failed paths map to null. */
export async function entryPhotoUrls(photoPaths: string[], expiresInSeconds = 3600): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const paths = [...new Set(photoPaths.filter(Boolean))];
  if (!paths.length || !supabase) return out;
  const { data, error } = await supabase.storage
    .from('entry-photos')
    .createSignedUrls(paths, expiresInSeconds);
  if (error || !data) return out;
  for (const row of data) {
    if (row.path && row.signedUrl && !row.error) out.set(row.path, row.signedUrl);
  }
  return out;
}

// --- Group detail -----------------------------------------------------------

export interface GroupDivision {
  id: string;
  name: string;
  deerClass: string;
  scoreType: string;
  sortOrder: number;
}

export interface GroupMember {
  userId: string;
  displayName: string;
  role: 'owner' | 'admin' | 'member';
  status: MembershipStatus;
  joinedAt: string;
  isMe: boolean;
}

export interface GroupDetail {
  id: string;
  name: string;
  description: string | null;
  kind: GroupKind;
  seasonLabel: string | null;
  startsAt: string | null;
  endsAt: string | null;
  entryApproval: 'auto' | 'organizer';
  myRole: 'owner' | 'admin' | 'member';
  myStatus: MembershipStatus;
  /** Current shareable invite code (normalized), if one is live. */
  inviteCode: string | null;
  divisions: GroupDivision[];
  members: GroupMember[];
}

export async function getGroupDetail(groupId: string): Promise<GroupDetail> {
  const sb = requireSupabase();
  const user = await requireUser();
  const [groupRes, memberRes, divisionRes, inviteRes] = await Promise.all([
    sb.from('groups')
      .select('id, name, description, kind, season_label, starts_at, ends_at, entry_approval')
      .eq('id', groupId)
      .maybeSingle(),
    sb.from('memberships')
      .select('user_id, role, status, joined_at, profiles!memberships_user_id_fkey (display_name)')
      .eq('group_id', groupId)
      .in('status', ['active', 'pending'])
      .order('joined_at', { ascending: true }),
    sb.from('divisions')
      .select('id, name, deer_class, score_type, sort_order')
      .eq('group_id', groupId)
      .order('sort_order', { ascending: true }),
    sb.from('invites')
      .select('code, expires_at, max_uses, uses, revoked_at, created_at')
      .eq('group_id', groupId)
      .is('revoked_at', null)
      .order('created_at', { ascending: false }),
  ]);
  if (groupRes.error) fail(groupRes.error);
  if (!groupRes.data) {
    throw new Error('That group is not available. You may still be waiting on organizer approval, or you were removed.');
  }
  if (memberRes.error) fail(memberRes.error);
  if (divisionRes.error) fail(divisionRes.error);
  type MemberRow = {
    user_id: string; role: GroupMember['role']; status: MembershipStatus;
    joined_at: string; profiles: { display_name: string } | null;
  };
  const members: GroupMember[] = ((memberRes.data ?? []) as unknown as MemberRow[]).map((r) => ({
    userId: r.user_id,
    displayName: r.profiles?.display_name ?? 'Hunter',
    role: r.role,
    status: r.status,
    joinedAt: r.joined_at,
    isMe: r.user_id === user.id,
  }));
  const mine = members.find((m) => m.isMe);
  if (!mine) throw new Error('You are not a member of that group.');
  const now = Date.now();
  type InviteRow = { code: string; expires_at: string | null; max_uses: number | null; uses: number };
  const liveInvite = ((inviteRes.data ?? []) as unknown as InviteRow[]).find(
    (i) => (!i.expires_at || new Date(i.expires_at).getTime() > now)
      && (i.max_uses == null || i.uses < i.max_uses),
  );
  const g = groupRes.data as Record<string, unknown>;
  return {
    id: g.id as string,
    name: g.name as string,
    description: (g.description as string | null) ?? null,
    kind: g.kind as GroupKind,
    seasonLabel: (g.season_label as string | null) ?? null,
    startsAt: (g.starts_at as string | null) ?? null,
    endsAt: (g.ends_at as string | null) ?? null,
    entryApproval: (g.entry_approval as GroupDetail['entryApproval']) ?? 'auto',
    myRole: mine.role,
    myStatus: mine.status,
    inviteCode: liveInvite?.code ?? null,
    divisions: ((divisionRes.data ?? []) as Record<string, unknown>[]).map((d) => ({
      id: d.id as string,
      name: d.name as string,
      deerClass: d.deer_class as string,
      scoreType: d.score_type as string,
      sortOrder: (d.sort_order as number) ?? 0,
    })),
    members,
  };
}

/** First division of a group (the invisible default in buddy groups). */
export async function getDefaultDivisionId(groupId: string): Promise<string> {
  const sb = requireSupabase();
  await requireUser();
  const { data, error } = await sb
    .from('divisions')
    .select('id')
    .eq('group_id', groupId)
    .order('sort_order', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) fail(error);
  if (!data) throw new Error('That group has no division to post to yet.');
  return (data as { id: string }).id;
}

/** Organizer decision on a pending entry (admins only; enforced by RLS). */
export async function reviewEntry(entryId: string, decision: 'approved' | 'rejected'): Promise<void> {
  const sb = requireSupabase();
  await requireUser();
  const { error } = await sb.from('entries').update({ status: decision }).eq('id', entryId);
  if (error) fail(error);
}

/** Leave a group. Owners must hand off or delete the group instead. */
export async function leaveGroup(groupId: string): Promise<void> {
  const sb = requireSupabase();
  const user = await requireUser();
  const { data, error } = await sb
    .from('memberships')
    .select('role')
    .eq('group_id', groupId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) fail(error);
  if (!data) throw new Error('You are not a member of that group.');
  if ((data as { role: string }).role === 'owner') {
    throw new Error('You own this group, so you cannot just leave it. Make someone else owner first, or delete the group.');
  }
  const { error: updateError } = await sb
    .from('memberships')
    .update({ status: 'left' })
    .eq('group_id', groupId)
    .eq('user_id', user.id);
  if (updateError) fail(updateError);
}

// --- Sharing with photo -----------------------------------------------------

/**
 * Compresses a local photo (max 1600px wide, JPEG — re-encoding also strips
 * EXIF GPS) and uploads it to the private entry-photos bucket at
 * {group_id}/{user_id}/{uuid}.jpg. Returns the storage path.
 */
export async function uploadEntryPhoto(groupId: string, localUri: string): Promise<string> {
  const sb = requireSupabase();
  const user = await requireUser();
  let ctx = ImageManipulator.manipulate(localUri);
  const probe = await ctx.renderAsync();
  if (probe.width > 1600) ctx = ImageManipulator.manipulate(localUri).resize({ width: 1600 });
  const img = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  const bytes = await (await fetch(img.uri)).arrayBuffer();
  if (!bytes.byteLength) throw new Error('Could not read that photo to share it.');
  const path = `${groupId}/${user.id}/${makeUuid()}.jpg`;
  const { error } = await sb.storage
    .from('entry-photos')
    .upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  if (error) fail(error);
  return path;
}

export interface ShareToGroupResult {
  entry: GroupEntry;
  /** True when this local entry was already in the group (no duplicate made). */
  alreadyShared: boolean;
}

/**
 * Full share flow: dedupe check, photo upload, entry insert. If the insert
 * fails after uploading, the orphaned photo is removed best-effort.
 */
export async function shareEntryWithPhoto(
  input: Omit<ShareEntryInput, 'photoPath'> & { photoUri?: string | null },
): Promise<ShareToGroupResult> {
  const sb = requireSupabase();
  const user = await requireUser();
  if (input.clientEntryId) {
    const existing = await findSharedEntry(input.groupId, user.id, input.clientEntryId);
    if (existing) return { entry: existing, alreadyShared: true };
  }
  const { photoUri, ...rest } = input;
  let photoPath: string | null = null;
  if (photoUri) photoPath = await uploadEntryPhoto(input.groupId, photoUri);
  try {
    const entry = await shareEntry({ ...rest, photoPath });
    return { entry, alreadyShared: false };
  } catch (e) {
    if (photoPath) {
      try { await sb.storage.from('entry-photos').remove([photoPath]); } catch { /* orphan cleanup is best-effort */ }
    }
    throw e;
  }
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
