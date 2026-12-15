import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from 'expo-router';
import { Button, Card, Chips, Dim, H, Label } from '../ui/components';
import { C } from '../ui/theme';
import { summarize, type DeerClass, type TrailcamLabel } from '../engine/trailcam';
import type { TriState } from '../engine/types';
import { analyzerConfigured, IS_SAMPLE, testConnection } from '../lib/trailcamClient';
import { isAnalyzing, pumpQueue, subscribeQueue } from '../lib/trailcamQueue';
import {
  addTrailcamPhoto, deleteTrailcam, listTrailcam, persistPhoto, setTrailcamLabel, setTrailcamPending, type TrailcamPhoto,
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

  const refresh = useCallback(() => setPhotos(listTrailcam()), []);
  // Re-read whenever the background queue finishes a photo, and restart any waiting work.
  useEffect(() => subscribeQueue(refresh), [refresh]);
  useFocusEffect(useCallback(() => { refresh(); pumpQueue(); }, [refresh]));

  async function addPhotos() {
    setMsg(null);
    if (!analyzerConfigured()) { setMsg('Photo analysis is not set up in this build yet.'); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: 60, quality: 1 });
    if (r.canceled) return;
    for (const a of r.assets) {
      let uri = a.uri;
      try { uri = persistPhoto(a.uri); } catch { /* keep the picker's copy */ }
      addTrailcamPhoto(uri);
    }
    refresh();
    pumpQueue();
  }

  async function runTest() {
    setConn('Testing…');
    setConn(await testConnection());
  }

  const rows = useMemo(() => photos.map((p) => ({ p, s: p.result ? summarize(p.result, p.label ?? undefined) : null })), [photos]);
  const shown = rows.filter(({ p, s }) => {
    if (filter === 'all') return true;
    if (!s) return filter === 'unjudged' && p.status === 'error';
    if (filter === 'bucks') return s.isBuck;
    if (filter === 'may') return s.antlerRestriction === 'may_meet';
    if (filter === 'unjudged') return s.isBuck && s.spreadCall === 'cant_judge';
    return !s.isBuck;
  });
  const pending = photos.filter((p) => p.status === 'pending').length;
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
      <Card>
        <H>Trail cam sorter</H>
        <Dim>Pick photos from your trail cams. FieldCheck finds the deer, tells bucks from does, counts points and flags bucks that may meet antler restrictions.</Dim>
        <Button title="Add trail cam photos" onPress={addPhotos} />
        {msg ? <Text style={{ color: C.warn, marginTop: 8 }}>{msg}</Text> : null}
        {photos.length ? (
          <Text style={{ color: C.text, fontSize: 16, marginTop: 10 }}>
            {photos.length} photos · {counts.bucks} bucks · {counts.may} may meet AR{pending ? ` · analyzing ${pending}…` : ''}
          </Text>
        ) : null}
        <Button title="Test connection" kind="ghost" onPress={runTest} />
        {conn ? <Text style={{ color: conn.startsWith('Connected') ? C.ok : C.warn, marginTop: 6, fontSize: 15 }}>{conn}</Text> : null}
        <Dim style={{ marginTop: 8 }}>Photos are shrunk on your phone, then sent to FieldCheck's server and analyzed by Anthropic's Claude AI. FieldCheck does not keep them on the server. Photo checks are a guide only; confirm every buck in the field.</Dim>
      </Card>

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
                  {s.lines.map((l, i) => <Text key={i} style={{ color: l.includes('NOT') ? C.block : l.includes('may meet') ? C.ok : C.dim, fontSize: 14, lineHeight: 19 }}>{l}</Text>)}
                </>
              ) : null}
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {p.status === 'error' ? <View style={{ flex: 1 }}><Button title="Retry" kind="ghost" onPress={() => { setTrailcamPending(p.id); refresh(); pumpQueue(); }} /></View> : null}
            {p.status === 'done' ? <View style={{ flex: 1 }}><Button title={editing === p.id ? 'Close' : 'Correct'} kind="ghost" onPress={() => setEditing(editing === p.id ? null : p.id)} /></View> : null}
            <View style={{ flex: 1 }}><Button title="Delete" kind="danger" onPress={() => { deleteTrailcam(p.id); if (editing === p.id) setEditing(null); refresh(); }} /></View>
          </View>
          {editing === p.id && s ? <Correction photo={p} onSaved={() => { setEditing(null); refresh(); }} /> : null}
        </Card>
      ))}
      {!photos.length ? <Dim>No photos yet. Tip: pick a week of photos from one camera to see who's using a stand.</Dim> : null}
    </ScrollView>
  );
}


/** Lets the hunter fix what the photo check got wrong. Corrections become training data. */
function Correction({ photo, onSaved }: { photo: TrailcamPhoto; onSaved: () => void }) {
  const s = summarize(photo.result!, photo.label ?? undefined);
  const d = photo.result!.animals.find((a) => a.deer)?.deer;
  const [cls, setCls] = useState<DeerClass | 'none'>(photo.label?.species && photo.label.species !== 'white-tailed deer' ? 'none' : photo.label?.deerClass ?? d?.deerClass ?? 'buck');
  const [unb, setUnb] = useState<TriState>(photo.label?.unbranchedAntler ?? s.unbranched);
  const [sp, setSp] = useState<TriState>(photo.label?.spread13 ?? (s.spreadCall === 'likely_13_plus' ? 'yes' : s.spreadCall === 'likely_under_13' ? 'no' : 'unsure'));
  const [pl, setPl] = useState(String(photo.label?.pointsLeft ?? d?.pointsLeft ?? ''));
  const [pr, setPr] = useState(String(photo.label?.pointsRight ?? d?.pointsRight ?? ''));
  const n = (t: string) => (/^\d{1,2}$/.test(t.trim()) ? Number(t.trim()) : null);

  function save() {
    const label: TrailcamLabel = cls === 'none'
      ? { species: 'other' }
      : { species: 'white-tailed deer', deerClass: cls, ...(cls === 'buck' ? { unbranchedAntler: unb, spread13: sp, pointsLeft: n(pl), pointsRight: n(pr) } : {}) };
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
          <Label>Points (left / right)</Label>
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

