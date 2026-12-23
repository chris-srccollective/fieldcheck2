// "Share to group" picker: choose one of my groups, optional county opt-in,
// harvest attestation, then upload + insert via lib/groups. Used from the
// trail cam results and the harvest log. Nothing uploads until Share is tapped.
import React, { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Chips, Dim, H, ToggleRow } from './components';
import { C } from './theme';
import {
  getDefaultDivisionId,
  getMyGroups,
  getSession,
  shareEntryWithPhoto,
  supabaseConfigured,
  type GroupSummary,
} from '../lib/groups';

export interface SharePayload {
  kind: 'harvest' | 'trailcam' | 'sighting';
  photoUri: string | null;
  deerClass?: 'buck' | 'doe' | 'unknown' | null;
  pointsLeft?: number | null;
  pointsRight?: number | null;
  spreadIn?: number | null;
  spreadSource?: 'photo' | 'tape' | 'dots' | null;
  brushlineScore?: number | null;
  classScore?: number | null;
  confidenceScore?: number | null;
  scoreConfidence?: 'high' | 'medium' | 'low' | null;
  /** Only sent if the hunter flips the county toggle on. Never lat/lon. */
  countyName?: string | null;
  takenAt?: string | null;
  /** Local id for dedupe, e.g. "trailcam:12" or "log:34". */
  clientEntryId: string;
  /** Short description shown in the picker, e.g. "8-point buck · Class 114". */
  summary: string;
}

type Phase = 'loading' | 'unconfigured' | 'signedOut' | 'noGroups' | 'ready' | 'done';

export function ShareToGroup({ payload, onClose }: { payload: SharePayload; onClose: () => void }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [groupId, setGroupId] = useState<string | undefined>(undefined);
  const [shareCounty, setShareCounty] = useState(false);
  const [attested, setAttested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [doneGroupId, setDoneGroupId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabaseConfigured) { setPhase('unconfigured'); return; }
    try {
      const session = await getSession();
      if (!session) { setPhase('signedOut'); return; }
      const mine = (await getMyGroups()).filter((g) => g.status === 'active');
      setGroups(mine);
      if (!mine.length) { setPhase('noGroups'); return; }
      setGroupId(mine[0].id);
      setPhase('ready');
    } catch (e) {
      setErr((e as Error).message);
      setPhase('ready');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const needsAttestation = payload.kind === 'harvest';
  const canShare = phase === 'ready' && !!groupId && !busy && (!needsAttestation || attested);

  async function share() {
    if (!groupId) return;
    setBusy(true); setErr(null);
    try {
      const divisionId = await getDefaultDivisionId(groupId);
      const { entry, alreadyShared } = await shareEntryWithPhoto({
        groupId,
        divisionId,
        kind: payload.kind,
        photoUri: payload.photoUri,
        deerClass: payload.deerClass ?? null,
        pointsLeft: payload.pointsLeft ?? null,
        pointsRight: payload.pointsRight ?? null,
        spreadIn: payload.spreadIn ?? null,
        spreadSource: payload.spreadSource ?? null,
        brushlineScore: payload.brushlineScore ?? null,
        classScore: payload.classScore ?? null,
        confidenceScore: payload.confidenceScore ?? null,
        scoreConfidence: payload.scoreConfidence ?? null,
        countyName: shareCounty ? payload.countyName ?? null : null,
        takenAt: payload.takenAt ?? null,
        clientEntryId: payload.clientEntryId,
      });
      const group = groups.find((g) => g.id === groupId);
      setDoneGroupId(groupId);
      setDoneMsg(
        alreadyShared
          ? `Already shared to ${group?.name ?? 'that group'} — no duplicate made.`
          : entry.status === 'pending'
            ? `Sent to ${group?.name ?? 'the group'}. The organizer has to approve it before it hits the scoreboard.`
            : `Shared to ${group?.name ?? 'the group'}. It's on the scoreboard.`,
      );
      setPhase('done');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' }}>
        <ScrollView
          style={{ maxHeight: '88%' }}
          contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
          keyboardShouldPersistTaps="handled"
        >
          <Card>
            <H>Share to group</H>
            <Dim>{payload.summary}</Dim>
            <Dim style={{ marginTop: 6 }}>
              Only this photo and its score details are shared, only to the group you pick.
              Your exact spot never leaves your phone.
            </Dim>

            {err ? <Text style={{ color: C.warn, fontSize: 15, marginTop: 10 }}>{err}</Text> : null}

            {phase === 'loading' ? <Dim style={{ marginTop: 12 }}>Loading your groups…</Dim> : null}

            {phase === 'unconfigured' ? (
              <Dim style={{ marginTop: 12 }}>Groups are not switched on in this build yet.</Dim>
            ) : null}

            {phase === 'signedOut' ? (
              <>
                <Dim style={{ marginTop: 12 }}>Sign in on the Groups tab first, then come back and share.</Dim>
                <Button title="Go to Groups" onPress={() => { onClose(); router.push('/groups'); }} />
              </>
            ) : null}

            {phase === 'noGroups' ? (
              <>
                <Dim style={{ marginTop: 12 }}>You are not in any groups yet. Create one or join with an invite code on the Groups tab.</Dim>
                <Button title="Go to Groups" onPress={() => { onClose(); router.push('/groups'); }} />
              </>
            ) : null}

            {phase === 'ready' && groups.length ? (
              <>
                <Text style={{ color: C.dim, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 14, marginBottom: 8 }}>
                  Group
                </Text>
                <Chips
                  options={groups.map((g) => ({
                    value: g.id,
                    label: g.kind === 'tournament' ? `${g.name} (tournament)` : g.name,
                  }))}
                  value={groupId}
                  onChange={setGroupId}
                />
                {payload.countyName ? (
                  <ToggleRow
                    label={`Show county (${payload.countyName})`}
                    hint="County only, shown inside the group. Off by default."
                    value={shareCounty}
                    onChange={setShareCounty}
                  />
                ) : null}
                {needsAttestation ? (
                  <ToggleRow
                    label="This was a legal harvest"
                    hint="I attest this deer was legally taken by me and tagged/licensed as required."
                    value={attested}
                    onChange={setAttested}
                  />
                ) : null}
                <Button
                  title={busy ? 'Sharing…' : 'Share'}
                  disabled={!canShare}
                  onPress={() => void share()}
                />
              </>
            ) : null}

            {phase === 'done' ? (
              <>
                <Text style={{ color: C.ok, fontSize: 16, marginTop: 12 }}>{doneMsg}</Text>
                {doneGroupId ? (
                  <Button
                    title="View group"
                    onPress={() => { onClose(); router.push(`/group/${doneGroupId}`); }}
                  />
                ) : null}
              </>
            ) : null}

            <Pressable accessibilityRole="button" onPress={onClose} style={{ alignItems: 'center', paddingVertical: 14 }}>
              <Text style={{ color: C.dim, fontSize: 16, fontWeight: '700' }}>
                {phase === 'done' ? 'Done' : 'Cancel'}
              </Text>
            </Pressable>
          </Card>
        </ScrollView>
      </View>
    </Modal>
  );
}
