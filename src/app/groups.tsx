import React, { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Button, Card, Chips, Dim, H, HeroCard, Label } from '../ui/components';
import { C } from '../ui/theme';
import { formatInviteCode, needsDisplayName, type GroupKind } from '../engine/groups';
import {
  createGroup,
  getMyGroups,
  getMyProfile,
  getSession,
  onAuthChange,
  redeemInvite,
  signInWithApple,
  signInWithEmailMagicLink,
  signInWithGoogle,
  signOut,
  supabaseConfigured,
  updateDisplayName,
  type GroupSummary,
} from '../lib/groups';

const KINDS: { value: GroupKind; label: string }[] = [
  { value: 'casual', label: 'Buddy group' },
  { value: 'tournament', label: 'Tournament' },
];

const inputStyle = {
  color: C.text, fontSize: 17, borderWidth: 1, borderColor: C.line,
  borderRadius: 10, padding: 12, marginTop: 8, backgroundColor: C.cardHi,
} as const;

export default function GroupsScreen() {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<GroupKind>('casual');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!supabaseConfigured) return;
    const session = await getSession();
    setSignedIn(!!session);
    if (session) {
      try {
        const [mine, profile] = await Promise.all([getMyGroups(), getMyProfile()]);
        setGroups(mine);
        setDisplayName(profile.displayName);
      } catch (e) { setErr((e as Error).message); }
    } else {
      setGroups([]);
      setDisplayName(null);
    }
  }, []);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));
  useEffect(() => onAuthChange(() => { void refresh(); }), [refresh]);

  async function run(fn: () => Promise<string>) {
    setBusy(true); setErr(null); setMsg(null);
    try {
      setMsg(await fn());
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!supabaseConfigured) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
        <HeroCard>
          <H>Groups</H>
          <Dim>
            Private groups for your hunting buddies and tournaments — share your bucks,
            keep a scoreboard, and talk trash. Invite-only, no public boards, and your
            exact spots never leave your phone.
          </Dim>
        </HeroCard>
        <Card>
          <H>Coming soon</H>
          <Dim>
            Groups are being built and are not switched on in this build yet.
            Everything else in Brushline works as usual — no account needed.
          </Dim>
        </Card>
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <HeroCard>
        <H>Groups</H>
        <Dim>
          Private, invite-only groups for buddies and tournaments. You choose what to
          share, county is optional, and exact locations are never shared.
        </Dim>
      </HeroCard>

      {err ? <Card style={{ borderColor: C.warn }}><Text style={{ color: C.warn, fontSize: 15 }}>{err}</Text></Card> : null}
      {msg ? <Card style={{ borderColor: C.ok }}><Text style={{ color: C.ok, fontSize: 15 }}>{msg}</Text></Card> : null}

      {signedIn === false ? (
        <Card>
          <H>Sign in</H>
          <Dim>An account is only needed for groups. The rest of Brushline stays account-free.</Dim>
          {Platform.OS === 'ios' ? (
            <Button title="Sign in with Apple" disabled={busy}
              onPress={() => void run(async () => { await signInWithApple(); return 'Signed in.'; })} />
          ) : null}
          <Button title="Sign in with Google" kind="ghost" disabled={busy}
            onPress={() => void run(async () => { await signInWithGoogle(); return 'Signed in.'; })} />
          <Label>Or email magic link</Label>
          <TextInput
            value={email} onChangeText={setEmail} placeholder="you@example.com"
            placeholderTextColor={C.dim} keyboardType="email-address"
            autoCapitalize="none" autoCorrect={false} style={inputStyle}
          />
          <Button title="Email me a sign-in link" kind="ghost" disabled={busy || !email.trim()}
            onPress={() => void run(async () => {
              await signInWithEmailMagicLink(email);
              return 'Check your email for a sign-in link.';
            })} />
        </Card>
      ) : null}

      {signedIn ? (
        <>
          {needsDisplayName(displayName) ? (
            <Card style={{ borderColor: C.accent }}>
              <H>Pick a display name</H>
              <Dim>This is how your buddies see you on scoreboards. First name or a nickname is perfect.</Dim>
              <TextInput
                value={nameDraft} onChangeText={setNameDraft} placeholder="e.g. Chris"
                placeholderTextColor={C.dim} maxLength={40} autoCapitalize="words" style={inputStyle}
              />
              <Button title="Save display name" disabled={busy || !nameDraft.trim()}
                onPress={() => void run(async () => {
                  await updateDisplayName(nameDraft);
                  setNameDraft('');
                  return 'Display name saved.';
                })} />
            </Card>
          ) : null}

          <Card>
            <H>My groups</H>
            {groups.length === 0 ? (
              <Dim>No groups yet. Create one for your lease or contest, or join with an invite code.</Dim>
            ) : groups.map((g) => (
              <Pressable
                key={g.id}
                accessibilityRole="button"
                disabled={g.status === 'pending'}
                onPress={() => router.push(`/group/${g.id}`)}
                style={({ pressed }) => ({
                  marginTop: 10, paddingVertical: 6, opacity: pressed ? 0.7 : 1,
                })}
              >
                <Text style={{ color: C.text, fontSize: 17, fontWeight: '800' }}>
                  {g.name}{g.status === 'active' ? '  ›' : ''}
                </Text>
                <Dim>
                  {g.kind === 'tournament' ? 'Tournament' : 'Buddy group'}
                  {g.seasonLabel ? ` · ${g.seasonLabel}` : ''}
                  {g.status === 'pending' ? ' · waiting on organizer approval' : ` · ${g.role} · tap for feed & scoreboard`}
                </Dim>
              </Pressable>
            ))}
          </Card>

          <Card>
            <H>Create a group</H>
            <Label>Group name</Label>
            <TextInput
              value={name} onChangeText={setName} placeholder="Rob's Lease"
              placeholderTextColor={C.dim} maxLength={60} style={inputStyle}
            />
            <Label>Type</Label>
            <Chips options={KINDS} value={kind} onChange={setKind} />
            <Dim style={{ marginTop: 8 }}>
              {kind === 'tournament'
                ? 'Tournaments get organizer-approved entries and joins, with divisions for categories.'
                : 'Buddy groups are casual: invite code gets your crew in, entries post right away.'}
            </Dim>
            <Button title="Create group" disabled={busy || !name.trim()}
              onPress={() => void run(async () => {
                const g = await createGroup({ name, kind });
                setName('');
                return `${g.name} is live. Invite code: ${formatInviteCode(g.inviteCode)} — text it to your buddies.`;
              })} />
          </Card>

          <Card>
            <H>Join with a code</H>
            <TextInput
              value={code} onChangeText={(t) => setCode(formatInviteCode(t))}
              placeholder="AB3D-EF7H" placeholderTextColor={C.dim}
              autoCapitalize="characters" autoCorrect={false} maxLength={9} style={inputStyle}
            />
            <Button title="Join group" disabled={busy || code.length < 9}
              onPress={() => void run(async () => {
                const r = await redeemInvite(code);
                setCode('');
                if (r.alreadyMember) return `You are already in ${r.name}.`;
                return r.status === 'pending'
                  ? `Request sent to ${r.name}. The organizer has to approve you.`
                  : `You are in ${r.name}.`;
              })} />
          </Card>

          <Button title="Sign out" kind="ghost" disabled={busy}
            onPress={() => void run(async () => { await signOut(); return 'Signed out.'; })} />
        </>
      ) : null}
    </ScrollView>
  );
}
