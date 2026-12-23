// Group detail: invite sharing, members, feed, scoreboard, organizer
// approval queue, report/block, leave. Data via lib/groups (RLS-enforced).
import React, { useCallback, useMemo, useState } from 'react';
import { Alert, Image, Platform, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Button, Card, Dim, H, HeroCard } from '../../ui/components';
import { C } from '../../ui/theme';
import { ScoreHelpLink } from '../../ui/ScoreHelpLink';
import {
  entryScoreLine,
  formatEntryDate,
  formatInviteCode,
  inviteShareMessage,
  rankScoreboard,
} from '../../engine/groups';
import {
  blockUser,
  entryPhotoUrls,
  getGroupDetail,
  getGroupEntries,
  getSession,
  leaveGroup,
  reportEntry,
  reviewEntry,
  type GroupDetail,
  type GroupEntry,
} from '../../lib/groups';

export default function GroupDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [entries, setEntries] = useState<GroupEntry[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Map<string, string>>(new Map());
  const [myId, setMyId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!id) return;
    try {
      const session = await getSession();
      setMyId(session?.user.id ?? null);
      const [d, list] = await Promise.all([getGroupDetail(id), getGroupEntries(id)]);
      setDetail(d);
      setEntries(list);
      setPhotoUrls(await entryPhotoUrls(list.map((e) => e.photoPath ?? '')));
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const isAdmin = detail?.myRole === 'owner' || detail?.myRole === 'admin';
  const pending = useMemo(() => entries.filter((e) => e.status === 'pending'), [entries]);
  const feed = useMemo(
    () => entries.filter((e) => e.status === 'approved' || e.userId === myId),
    [entries, myId],
  );
  const board = useMemo(() => rankScoreboard(entries), [entries]);

  async function run(key: string, fn: () => Promise<string>) {
    setBusyId(key); setErr(null); setMsg(null);
    try {
      setMsg(await fn());
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  function confirm(title: string, body: string, action: () => void) {
    if (Platform.OS === 'web') { action(); return; }
    Alert.alert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes', style: 'destructive', onPress: action },
    ]);
  }

  async function shareInvite() {
    if (!detail?.inviteCode) return;
    try {
      await Share.share({ message: inviteShareMessage(detail.name, detail.inviteCode) });
    } catch { /* user dismissed the share sheet */ }
  }

  if (loading && !detail) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <Card><Dim>Loading group…</Dim></Card>
      </ScrollView>
    );
  }

  if (!detail) {
    return (
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <Card style={{ borderColor: C.warn }}>
          <H>Group unavailable</H>
          <Text style={{ color: C.warn, fontSize: 16 }}>{err ?? 'Could not load that group.'}</Text>
          <Button title="Back to Groups" kind="ghost" onPress={() => router.replace('/groups')} />
        </Card>
      </ScrollView>
    );
  }

  const entryCard = (e: GroupEntry, opts: { rank?: number; showReview?: boolean } = {}) => (
    <Card key={e.id} style={{ padding: 10 }}>
      {e.photoPath && photoUrls.get(e.photoPath) ? (
        <Image
          source={{ uri: photoUrls.get(e.photoPath) }}
          style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 10, backgroundColor: C.cardHi }}
        />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 8 }}>
        {opts.rank != null ? (
          <Text style={{ color: C.accent, fontSize: 20, fontWeight: '900' }}>#{opts.rank}</Text>
        ) : null}
        <Text style={{ color: C.text, fontSize: 17, fontWeight: '800', flex: 1 }}>
          {e.displayName}{e.userId === myId ? ' (you)' : ''}
        </Text>
        <Text style={{ color: C.dim, fontSize: 13 }}>{formatEntryDate(e.takenAt ?? e.submittedAt)}</Text>
      </View>
      <Dim>
        {e.kind === 'harvest' ? 'Harvest' : e.kind === 'trailcam' ? 'Trail cam' : 'Sighting'}
        {e.deerClass ? ` · ${e.deerClass}` : ''}
        {e.countyName ? ` · ${e.countyName} County` : ''}
        {e.status === 'pending' ? ' · waiting on organizer approval' : ''}
        {e.status === 'rejected' ? ' · not approved' : ''}
      </Dim>
      {entryScoreLine(e) ? (
        <Text style={{ color: C.accent, fontSize: 16, fontWeight: '800', marginTop: 4 }}>
          {entryScoreLine(e)}
        </Text>
      ) : null}
      {opts.showReview ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button
              title={busyId === e.id ? 'Working…' : 'Approve'}
              disabled={busyId === e.id}
              onPress={() => void run(e.id, async () => {
                await reviewEntry(e.id, 'approved');
                return `Approved ${e.displayName}'s entry.`;
              })}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Reject"
              kind="danger"
              disabled={busyId === e.id}
              onPress={() => confirm('Reject entry?', `${e.displayName}'s entry will not count on the scoreboard.`, () =>
                void run(e.id, async () => {
                  await reviewEntry(e.id, 'rejected');
                  return `Rejected ${e.displayName}'s entry.`;
                }))}
            />
          </View>
        </View>
      ) : null}
      {e.userId !== myId ? (
        <View style={{ flexDirection: 'row', gap: 16, marginTop: 6 }}>
          <Pressable
            accessibilityRole="button"
            disabled={busyId === `report-${e.id}`}
            onPress={() => void run(`report-${e.id}`, async () => {
              await reportEntry(e.id, 'Reported from group feed');
              return 'Reported. Thanks — it will be reviewed.';
            })}
          >
            <Text style={{ color: C.dim, fontSize: 14, fontWeight: '700' }}>Report</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busyId === `block-${e.userId}`}
            onPress={() => confirm(`Block ${e.displayName}?`, 'Their entries and photos will be hidden from you.', () =>
              void run(`block-${e.userId}`, async () => {
                await blockUser(e.userId);
                return `Blocked ${e.displayName}.`;
              }))}
          >
            <Text style={{ color: C.dim, fontSize: 14, fontWeight: '700' }}>Block hunter</Text>
          </Pressable>
        </View>
      ) : null}
    </Card>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <HeroCard>
        <H>{detail.name}</H>
        <Dim>
          {detail.kind === 'tournament' ? 'Tournament' : 'Buddy group'}
          {detail.seasonLabel ? ` · ${detail.seasonLabel}` : ''}
          {` · ${detail.members.filter((m) => m.status === 'active').length} members`}
          {detail.myStatus === 'pending' ? ' · your join is waiting on organizer approval' : ''}
        </Dim>
        {detail.description ? <Dim style={{ marginTop: 6 }}>{detail.description}</Dim> : null}
        {detail.inviteCode ? (
          <>
            <Text style={{ color: C.text, fontSize: 22, fontWeight: '900', letterSpacing: 2, marginTop: 12 }}>
              {formatInviteCode(detail.inviteCode)}
            </Text>
            <Dim>Invite code — buddies enter it on the Groups tab after signing in.</Dim>
            <Button title="Share invite" onPress={() => void shareInvite()} />
          </>
        ) : (
          <Dim style={{ marginTop: 10 }}>No live invite code for this group right now.</Dim>
        )}
      </HeroCard>

      {err ? <Card style={{ borderColor: C.warn }}><Text style={{ color: C.warn, fontSize: 15 }}>{err}</Text></Card> : null}
      {msg ? <Card style={{ borderColor: C.ok }}><Text style={{ color: C.ok, fontSize: 15 }}>{msg}</Text></Card> : null}

      <Card>
        <H>Scoreboard</H>
        {board.length === 0 ? (
          <Dim>No approved scored entries yet. Share a buck from Trail Cam or your harvest log to get on the board.</Dim>
        ) : board.map(({ entry, rank }) => (
          <View key={entry.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 }}>
            <Text style={{ color: C.accent, fontSize: 18, fontWeight: '900', width: 36 }}>#{rank}</Text>
            {entry.photoPath && photoUrls.get(entry.photoPath) ? (
              <Image source={{ uri: photoUrls.get(entry.photoPath) }} style={{ width: 64, height: 48, borderRadius: 6, backgroundColor: C.cardHi }} />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>
                {entry.displayName}{entry.userId === myId ? ' (you)' : ''}
              </Text>
              <Dim>{entryScoreLine(entry)}</Dim>
            </View>
          </View>
        ))}
        <Dim style={{ marginTop: 10 }}>Best entry per hunter counts, ranked by Class Score. Photo scores are estimates — confidence is shown, never hidden.</Dim>
        <ScoreHelpLink />
      </Card>

      {isAdmin && pending.length ? (
        <>
          <H>Waiting on your approval ({pending.length})</H>
          {pending.map((e) => entryCard(e, { showReview: true }))}
        </>
      ) : null}

      <H>Feed</H>
      {feed.length === 0 ? (
        <Card><Dim>Nothing shared yet. Trail cam bucks and logged harvests can be shared from their tabs.</Dim></Card>
      ) : feed.map((e) => entryCard(e))}

      <Card>
        <H>Members</H>
        {detail.members.map((m) => (
          <View key={m.userId} style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 8 }}>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>
              {m.displayName}{m.isMe ? ' (you)' : ''}
            </Text>
            <Dim>{m.status === 'pending' ? 'pending approval' : m.role}</Dim>
          </View>
        ))}
      </Card>

      {detail.myRole !== 'owner' ? (
        <Button
          title="Leave group"
          kind="danger"
          disabled={busyId === 'leave'}
          onPress={() => confirm(`Leave ${detail.name}?`, 'You will stop seeing this group and its scoreboard.', () =>
            void run('leave', async () => {
              await leaveGroup(detail.id);
              router.replace('/groups');
              return 'Left the group.';
            }))}
        />
      ) : (
        <Dim>You own this group. Ownership transfer and group deletion are coming in a later update.</Dim>
      )}
    </ScrollView>
  );
}
