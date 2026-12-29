import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from 'expo-router';
import { Button, Card, HeroCard, Chips, Dim, H, Label } from '../ui/components';
import { C } from '../ui/theme';
import { correctionClassOf, correctionLabel, isCantJudge, mainDeer, summarize, type DeerClass } from '../engine/trailcam';
import { photoScore } from '../engine/score';
import { spreadInchesFromVsEars } from '../engine/groups';
import { ShareToGroup, type SharePayload } from '../ui/ShareToGroup';
import { ScoreHelpLink } from '../ui/ScoreHelpLink';
import type { TriState } from '../engine/types';
import { analyzerConfigured, fetchUsage, IS_SAMPLE, testConnection, type UsageInfo } from '../lib/trailcamClient';
import { clearLimit, isAnalyzing, pumpQueue, queueLimit, subscribeQueue } from '../lib/trailcamQueue';
import { exifTime, groupBursts } from '../engine/bursts';
import {
  addTrailcamPhoto, deleteTrailcam, listTrailcam, persistPhoto, setBurst, setTrailcamLabel, setTrailcamPending, type TrailcamPhoto,
} from '../db/store';

type Filter = 'all' | 'bucks' | 'may' | 'unjudged' | 'other';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' }, { value: 'bucks', label: 'Bucks' }, { value: 'may', label: 'May meet AR' },
  { value: 'unjudged', label: "Can't judge" }, { value: 'other', label: 'Other' },
];
const TRI: { value: TriState; label: string }[] = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unsure', label: 'Not sure' }];
const CLASSES: { value: DeerClass | 'none'; label: string }[] = [
  { value: 'buck', label: 'Buck' }, { value: 'doe', label: 'Doe' }, { value: 'button buck', label: 'Button buck' }, { value: 'none', label: 'Not a deer' },
];

export default function TrailcamScreen() {
  const [photos, setPhotos] = useState<TrailcamPhoto[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [conn, setConn] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  const [limit, setLimit] = useState<string | null>(queueLimit());
  const [sharing, setSharing] = useState<SharePayload | null>(null);

  const refresh = useCallback(() => { setPhotos(listTrailcam()); setLimit(queueLimit()); }, []);
  const loadUsage = useCallback(async () => {
    const u = await fetchUsage();
    setUsage(u);
    // A new month or an upgrade frees up checks: resume anything left waiting.
    if (u && u.used < u.limit && queueLimit()) { clearLimit(); pumpQueue(); }
  }, []);
  // Re-read whenever the background queue finishes a photo, and restart any waiting work.
  useEffect(() => subscribeQueue(() => { refresh(); }), [refresh]);
  useFocusEffect(useCallback(() => { refresh(); pumpQueue(); loadUsage(); }, [refresh, loadUsage]));
  // Refresh the allowance line after each finished photo (cheap: one small request).
  const doneCount = photos.filter((p) => p.status === 'done').length;
  useEffect(() => { if (doneCount) loadUsage(); }, [doneCount, loadUsage]);

  async function addPhotos() {
    setMsg(null);
    if (!analyzerConfigured()) { setMsg('Photo analysis is not set up in this build yet.'); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 60, quality: 1, exif: true });
    if (r.canceled) return;
    const added: { id: number; takenAt: number | null }[] = [];
    for (const a of r.assets) {
      let uri = a.uri;
      try { uri = persistPhoto(a.uri); } catch { /* keep the picker's copy */ }
      const takenAt = exifTime(a.exif);
      added.push({ id: addTrailcamPhoto(uri, takenAt), takenAt });
    }
    // Shots seconds apart are one burst: analyze the first, reuse its answer for the rest.
    const groups = groupBursts(added);
    for (const g of groups) if (g.length > 1) setBurst(g[0], g.slice(1));
    const saved = added.length - groups.length;
    if (saved > 0) setMsg(`${saved} burst shot${saved > 1 ? 's' : ''} grouped: ${groups.length} photo check${groups.length > 1 ? 's' : ''} instead of ${added.length}.`);
    refresh();
    pumpQueue();
  }

  async function runTest() {
    setConn('Testing…');
    setConn(await testConnection());
  }

  // Burst shots show once, on the shot that was analyzed.
  const burstSize = useMemo(() => {
    const m = new Map<number, number>();
    for (const p of photos) if (p.burstOf) m.set(p.burstOf, (m.get(p.burstOf) ?? 0) + 1);
    return m;
  }, [photos]);
  const rows = useMemo(() => photos.filter((p) => !p.burstOf).map((p) => ({ p, s: p.result ? summarize(p.result, p.label ?? undefined) : null })), [photos]);
  const shown = rows.filter(({ p, s }) => {
    if (filter === 'all') return true;
    if (!s) return filter === 'unjudged' && p.status === 'error';
    if (filter === 'bucks') return s.isBuck;
    if (filter === 'may') return s.antlerRestriction === 'may_meet';
    if (filter === 'unjudged') return isCantJudge(s);
    return !s.isBuck;
  });
  const pending = photos.filter((p) => p.status === 'pending' && !p.burstOf).length;
  const counts = useMemo(() => {
    const done = rows.filter((r) => r.s);
    return {
      bucks: done.filter((r) => r.s!.isBuck).length,
      may: done.filter((r) => r.s!.antlerRestriction === 'may_meet').length,
      empty: done.filter((r) => r.s!.headline === 'Nothing detected').length,
    };
  }, [rows]);

  function clearEmpty() {
    rows.filter((r) => r.s?.headline === 'Nothing detected').forEach((r) => deleteTrailcam(r.p.id));
    refresh();
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      {IS_SAMPLE ? (
        <Card style={{ borderColor: C.warn }}>
          <Text style={{ color: C.warn, fontSize: 15, fontWeight: '700' }}>Preview: results here are built-in SAMPLES and do not describe your photos. The phone app sends photos to the analysis server.</Text>
        </Card>
      ) : null}
      <HeroCard>
        <H>Trail cam sorter</H>
        <Dim>Pick photos from your trail cams. Brushline finds the deer, tells bucks from does, counts points and flags bucks that may meet antler restrictions.</Dim>
        <Button title="Add trail cam photos" onPress={addPhotos} />
        {msg ? <Text style={{ color: C.warn, marginTop: 8 }}>{msg}</Text> : null}
        {photos.length ? (
          <Text style={{ color: C.text, fontSize: 16, marginTop: 10 }}>
            {photos.length} photos · {counts.bucks} bucks · {counts.may} may meet AR{pending ? ` · ${pending} to go…` : ''}
          </Text>
        ) : null}
        {usage && usage.plan !== 'unmetered' ? (
          <Text style={{ color: usage.used >= usage.limit ? C.warn : C.dim, fontSize: 15, marginTop: 6 }}>
            Photo checks this month: {usage.used} of {usage.limit}{usage.plan === 'pro' ? ' (Pro)' : usage.plan === 'free' ? ' (Free)' : ''}{IS_SAMPLE ? ' · sample' : ''}
          </Text>
        ) : null}
        {limit ? (
          <View style={{ marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: C.warnBg }}>
            <Text style={{ color: C.warn, fontSize: 15, fontWeight: '700' }}>{limit}</Text>
            <Dim>Photos still waiting stay in the list and are checked when your allowance resets next month. Brushline Pro is coming soon.</Dim>
          </View>
        ) : null}
        <Button title="Test connection" kind="ghost" onPress={runTest} />
        {conn ? <Text style={{ color: conn.startsWith('Connected') ? C.ok : C.warn, marginTop: 6, fontSize: 15 }}>{conn}</Text> : null}
        <Dim style={{ marginTop: 8 }}>Photos are shrunk on your phone, then sent to Brushline's server and analyzed by Anthropic's Claude AI. Brushline does not keep them on the server. Photo checks are a guide only; confirm every buck in the field.</Dim>
      </HeroCard>

      {(() => {
        const board = rows
          .map(({ p }) => {
            if (!p.result) return null;
            const m = mainDeer(p.result, p.label ?? undefined);
            const sc = m?.deer ? photoScore(m.deer, p.result.imageQuality) : null;
            return sc ? { p, sc } : null;
          })
          .filter((x): x is NonNullable<typeof x> => !!x)
          .sort((a, b) => b.sc.score - a.sc.score)
          .slice(0, 10);
        return board.length ? (
          <Card>
            <H>Personal scoreboard</H>
            <Dim>Your bucks ranked by Class Score (gross inches), best first. Confidence shows how much to trust each photo read; correct a photo to sharpen it.</Dim>
            <ScoreHelpLink />
            {board.map(({ p, sc }, i) => (
              <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 }}>
                <Text style={{ color: C.accent, fontSize: 17, fontWeight: '800', width: 28 }}>#{i + 1}</Text>
                <Image source={{ uri: p.photoUri }} style={{ width: 64, height: 48, borderRadius: 6, backgroundColor: C.cardHi }} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: C.text, fontSize: 16, fontWeight: '800' }}>Class {sc.classScore} <Text style={{ color: C.dim, fontWeight: '400' }}>· Confidence {sc.confidencePct}% ({sc.low}–{sc.high})</Text></Text>
                  <Text style={{ color: C.dim, fontSize: 13 }}>{sc.label}</Text>
                </View>
              </View>
            ))}
          </Card>
        ) : null;
      })()}

      {photos.length ? (
        <>
          <Chips options={FILTERS} value={filter} onChange={setFilter} />
          {counts.empty ? <Button title={`Remove ${counts.empty} empty photo${counts.empty > 1 ? 's' : ''}`} kind="ghost" onPress={clearEmpty} /> : null}
        </>
      ) : null}

      {shown.map(({ p, s }) => (
        <Card key={p.id} style={{ padding: 10 }}>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <Image source={{ uri: p.photoUri }} style={{ width: 120, height: 90, borderRadius: 8, backgroundColor: C.cardHi }} />
            <View style={{ flex: 1 }}>
              {p.status === 'pending' ? <Text style={{ color: C.dim, fontSize: 16 }}>{isAnalyzing(p.id) ? 'Analyzing…' : 'Waiting…'}</Text> : null}
              {p.status === 'error' ? <Text style={{ color: C.warn, fontSize: 15 }}>{p.error}</Text> : null}
              {s ? (
                <>
                  <Text style={{ color: s.isBuck ? C.accent : C.text, fontSize: 17, fontWeight: '800' }}>{s.headline}</Text>
                  {p.label ? <Text style={{ color: C.info, fontSize: 12, fontWeight: '700' }}>CORRECTED BY YOU</Text> : null}
                  {burstSize.get(p.id) ? <Text style={{ color: C.dim, fontSize: 12, fontWeight: '700' }}>+{burstSize.get(p.id)} MORE SHOT{burstSize.get(p.id)! > 1 ? 'S' : ''} IN THIS BURST</Text> : null}
                  {s.lines.map((l, i) => <Text key={i} style={{ color: l.includes('NOT') ? C.block : l.includes('may meet') ? C.ok : C.dim, fontSize: 14, lineHeight: 19 }}>{l}</Text>)}
                </>
              ) : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {p.status === 'error' ? <View style={{ flex: 1 }}><Button title="Retry" kind="ghost" onPress={() => { setTrailcamPending(p.id); refresh(); pumpQueue(); }} /></View> : null}
            {p.status === 'done' ? <View style={{ flex: 1 }}><Button title={editing === p.id ? 'Close' : 'Correct'} kind="ghost" onPress={() => setEditing(editing === p.id ? null : p.id)} /></View> : null}
            {p.status === 'done' && s?.isBuck && p.result ? (
              <View style={{ flex: 1 }}>
                <Button title="Share to group" kind="ghost" onPress={() => {
                  const m = mainDeer(p.result!, p.label ?? undefined);
                  const d = m?.deer;
                  const sc = d ? photoScore(d, p.result!.imageQuality) : null;
                  setSharing({
                    kind: 'trailcam',
                    photoUri: p.photoUri,
                    deerClass: 'buck',
                    pointsLeft: d?.pointsLeft ?? null,
                    pointsRight: d?.pointsRight ?? null,
                    spreadIn: spreadInchesFromVsEars(d?.spreadVsEars),
                    spreadSource: 'photo',
                    classScore: sc?.classScore ?? null,
                    confidenceScore: sc?.confidencePct ?? null,
                    scoreConfidence: sc?.confidence ?? null,
                    takenAt: p.takenAt ? new Date(p.takenAt).toISOString() : null,
                    clientEntryId: `trailcam:${p.id}`,
                    summary: `${s.headline}${sc ? ` · Class ${sc.classScore} · Confidence ${sc.confidencePct}%` : ''}`,
                  });
                }} />
              </View>
            ) : null}
            <View style={{ flex: 1 }}><Button title="Delete" kind="danger" onPress={() => { deleteTrailcam(p.id); if (editing === p.id) setEditing(null); refresh(); }} /></View>
          </View>
          {editing === p.id && s ? <Correction photo={p} onSaved={() => { setEditing(null); refresh(); }} /> : null}
        </Card>
      ))}
      {!photos.length ? <Dim>No photos yet. Tip: pick a week of photos from one camera to see who's using a stand.</Dim> : null}
      {sharing ? <ShareToGroup payload={sharing} onClose={() => setSharing(null)} /> : null}
    </ScrollView>
  );
}


/** Lets the hunter fix what the photo check got wrong. Corrections become training data. */
function Correction({ photo, onSaved }: { photo: TrailcamPhoto; onSaved: () => void }) {
  const s = summarize(photo.result!, photo.label ?? undefined);
  const m = mainDeer(photo.result!, photo.label ?? undefined);
  const d = m?.deer;
  // Non-deer photos default to "Not a deer", not Buck.
  const [cls, setCls] = useState<DeerClass | 'none'>(correctionClassOf(photo.result!, photo.label ?? undefined));
  const [unb, setUnb] = useState<TriState>(photo.label?.unbranchedAntler ?? s.unbranched);
  const [sp, setSp] = useState<TriState>(photo.label?.spread13 ?? (s.spreadCall === 'likely_13_plus' ? 'yes' : s.spreadCall === 'likely_under_13' ? 'no' : 'unsure'));
  const [pl, setPl] = useState(String(photo.label?.pointsLeft ?? d?.pointsLeft ?? ''));
  const [pr, setPr] = useState(String(photo.label?.pointsRight ?? d?.pointsRight ?? ''));
  const n = (t: string) => (/^\d{1,2}$/.test(t.trim()) ? Number(t.trim()) : null);

  function save() {
    // Preserves the existing species: correcting an axis/mule deer must not
    // silently turn it into a white-tailed deer.
    const label = correctionLabel(cls, m?.species, { unbranchedAntler: unb, spread13: sp, pointsLeft: n(pl), pointsRight: n(pr) });
    setTrailcamLabel(photo.id, label);
    onSaved();
  }
  const input = { color: C.text, backgroundColor: C.cardHi, borderRadius: 10, minHeight: 44, paddingHorizontal: 12, fontSize: 16, width: 70 } as const;
  return (
    <View style={{ marginTop: 8, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 4 }}>
      <Label>What is it?</Label>
      <Chips options={CLASSES} value={cls} onChange={setCls} />
      {cls === 'buck' ? (
        <>
          <Label>Points (deer&apos;s left / deer&apos;s right)</Label>
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
            <TextInput value={pl} onChangeText={setPl} keyboardType="number-pad" style={input} placeholder="L" placeholderTextColor={C.dim} />
            <TextInput value={pr} onChangeText={setPr} keyboardType="number-pad" style={input} placeholder="R" placeholderTextColor={C.dim} />
          </View>
          <Label>At least one unbranched antler?</Label>
          <Chips options={TRI} value={unb} onChange={setUnb} />
          <Label>Inside spread 13" or more?</Label>
          <Chips options={TRI} value={sp} onChange={setSp} />
        </>
      ) : null}
      <Button title="Save correction" onPress={save} />
      {photo.label ? <Button title="Undo my correction" kind="ghost" onPress={() => { setTrailcamLabel(photo.id, null); onSaved(); }} /> : null}
    </View>
  );
}

