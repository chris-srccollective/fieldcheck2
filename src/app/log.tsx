import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Button, Card, Chips, Dim, H, Label, ToggleRow } from '../ui/components';
import { C } from '../ui/theme';
import { todayISO } from '../lib/pack';
import { usePack } from '../lib/packStore';
import { useLocate } from '../lib/useLocate';
import { useSession } from '../state/session';
import { findUnit, fmtDate } from '../engine/rules';
import { addEntry, bagStatus, deleteEntry, listEntries, loadSettings, persistPhoto, type EntryKind, type LogEntry } from '../db/store';
import type { TriState } from '../engine/types';
import { measuredScore } from '../engine/score';
import { ShareToGroup, type SharePayload } from '../ui/ShareToGroup';

const KINDS: { value: EntryKind; label: string }[] = [{ value: 'sighting', label: 'Sighting' }, { value: 'sign', label: 'Sign / rub / scrape' }, { value: 'harvest', label: 'Harvest' }];
const TRI: { value: TriState; label: string }[] = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unsure', label: 'Not sure' }];
const asTri = (v?: string): TriState | undefined => (v === 'yes' || v === 'no' || v === 'unsure' ? v : undefined);

export default function LogScreen() {
  const PACK = usePack();
  const params = useLocalSearchParams<{ harvest?: string; unbranched?: string; spread13?: string; nonce?: string }>();
  const s = useSession();
  const { locate, busy, error } = useLocate();
  const [entries, setEntries] = useState<LogEntry[]>([]);
  const [kind, setKind] = useState<EntryKind>('sighting');
  const [deerKind, setDeerKind] = useState<'buck' | 'antlerless'>('buck');
  const [unbranched, setUnbranched] = useState<TriState>('unsure');
  const [spread13, setSpread13] = useState<TriState>('unsure');
  const [photo, setPhoto] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [sharing, setSharing] = useState<SharePayload | null>(null);
  // "Measure your buck"
  const [spreadIn, setSpreadIn] = useState('');
  const [ptsL, setPtsL] = useState('');
  const [ptsR, setPtsR] = useState('');
  const [sidePhoto, setSidePhoto] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const tell = (title: string, body: string) => (Platform.OS === 'web' ? setMsg(body) : Alert.alert(title, body));

  const refresh = useCallback(() => setEntries(listEntries()), []);
  useFocusEffect(refresh);

  // Prefill when arriving from "Log harvest" on the Check screen. The nonce
  // changes on every tap, so repeating the same harvest values still re-runs
  // this and overwrites any stale unbranched/spread13 left in the form.
  useEffect(() => {
    if (params.harvest === 'buck' || params.harvest === 'antlerless') {
      setKind('harvest'); setDeerKind(params.harvest);
      setUnbranched(asTri(params.unbranched) ?? 'unsure'); setSpread13(asTri(params.spread13) ?? 'unsure');
    }
  }, [params.harvest, params.unbranched, params.spread13, params.nonce]);

  async function addPhoto(camera: boolean, which: 'main' | 'side' = 'main') {
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return;
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8 };
    const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!r.canceled && r.assets?.[0]) (which === 'main' ? setPhoto : setSidePhoto)(r.assets[0].uri);
  }

  // A tape-measured spread settles the 13-inch question.
  const spreadNum = /^\d{1,2}(\.\d{1,2})?$/.test(spreadIn.trim()) ? Number(spreadIn.trim()) : null;
  const ptsNum = (t: string) => (/^\d{1,2}$/.test(t.trim()) ? Number(t.trim()) : null);
  useEffect(() => { if (spreadNum !== null && spreadNum > 0) setSpread13(spreadNum >= 13 ? 'yes' : 'no'); }, [spreadNum]);
  useEffect(() => {
    const l = ptsNum(ptsL), r = ptsNum(ptsR);
    if (l !== null && r !== null) setUnbranched(l <= 1 || r <= 1 ? 'yes' : 'no');
  }, [ptsL, ptsR]);

  const unit = s.fips ? findUnit(PACK, s.fips, s.unitId) : undefined;
  const needsUnit = !!(s.fips && PACK.counties[s.fips] && !unit);

  function save() {
    if (kind === 'harvest' && !s.fips) { tell('Location needed', 'Set your county first so the harvest counts toward the right bag limit.'); return; }
    if (kind === 'harvest' && needsUnit) { tell('Pick the area', 'This county has different rules by area. Pick it on the Check screen first.'); return; }
    if (spreadIn.trim() && (spreadNum === null || spreadNum < 3 || spreadNum > 35)) { tell('Check the spread', 'Enter the inside spread in inches, like 14.5.'); return; }
    const keep = (u: string | null) => { if (!u) return null; try { return persistPhoto(u); } catch { return u; } };
    const photoUri = keep(photo);
    const isBuck = kind === 'harvest' && deerKind === 'buck';
    addEntry({
      kind, date: todayISO(), lat: s.lat ?? null, lon: s.lon ?? null,
      fips: s.fips ?? null, countyName: s.countyName ?? null, unitId: unit?.id ?? null,
      deerKind: kind === 'harvest' ? deerKind : null,
      unbranched: kind === 'harvest' && deerKind === 'buck' ? unbranched : null,
      spread13: kind === 'harvest' && deerKind === 'buck' ? spread13 : null,
      onMldp: kind === 'harvest' && loadSettings().onMldpProperty ? 1 : 0,
      photoUri, notes: notes.trim(),
      measuredSpreadIn: isBuck ? spreadNum : null,
      pointsLeft: isBuck ? ptsNum(ptsL) : null,
      pointsRight: isBuck ? ptsNum(ptsR) : null,
      sidePhotoUri: isBuck ? keep(sidePhoto) : null,
      trainingConsent: isBuck && consent ? 1 : 0,
    });
    setPhoto(null); setNotes(''); setKind('sighting'); setMsg(null);
    setSpreadIn(''); setPtsL(''); setPtsR(''); setSidePhoto(null); setConsent(false);
    refresh();
  }

  function remove(e: LogEntry) {
    if (Platform.OS === 'web') { deleteEntry(e.id); refresh(); return; }
    Alert.alert('Delete entry?', `${e.kind} on ${fmtDate(e.date)}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => { deleteEntry(e.id); refresh(); } },
    ]);
  }

  const bag = bagStatus(PACK.licenseYear);
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <Card>
        <H>Bag this license year</H>
        <Text style={{ color: C.text, fontSize: 18, fontWeight: '700' }}>
          {bag.totalStatewide} of {PACK.statewide.annualLimit} deer · {bag.bucksStatewide} of {PACK.statewide.annualBuckLimit} bucks
        </Text>
        <Dim>Counted from harvests logged here (MLDP-tagged deer excluded). Your license tags are the official record.</Dim>
      </Card>

      <Card>
        <H>New entry</H>
        <Chips options={KINDS} value={kind} onChange={setKind} />
        <Label>Location</Label>
        <Text style={{ color: C.text, fontSize: 16 }}>
          {s.countyName ? `${s.countyName} County${unit && unit.id !== 'all' ? ` (${unit.label})` : ''}` : 'Not set'}
          {s.lat !== undefined ? ` · ${s.lat.toFixed(4)}, ${s.lon!.toFixed(4)}` : ''}
        </Text>
        {error ? <Text style={{ color: C.warn }}>{error}</Text> : null}
        <Button title={busy ? 'Locating…' : 'Update GPS'} kind="ghost" onPress={locate} disabled={busy} />

        {kind === 'harvest' ? (
          <>
            <Label>Deer</Label>
            <Chips options={[{ value: 'buck', label: 'Buck' }, { value: 'antlerless', label: 'Antlerless' }]} value={deerKind} onChange={setDeerKind} />
            {deerKind === 'buck' ? (
              <>
                <Label>At least one unbranched antler?</Label>
                <Chips options={TRI} value={unbranched} onChange={setUnbranched} />
                <Label>Inside spread 13" or more?</Label>
                <Chips options={TRI} value={spread13} onChange={setSpread13} />
                <View style={{ marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: C.cardHi }}>
                  <Text style={{ color: C.text, fontSize: 17, fontWeight: '800' }}>Measure your buck</Text>
                  <Dim>Optional. A tape measurement and two photos of the rack are the best way to make Brushline's photo checks more accurate.</Dim>
                  <Label>Inside spread (inches)</Label>
                  <TextInput value={spreadIn} onChangeText={setSpreadIn} keyboardType="decimal-pad" placeholder="e.g. 14.5" placeholderTextColor={C.dim}
                    style={{ color: C.text, backgroundColor: C.card, borderRadius: 10, minHeight: 44, paddingHorizontal: 12, fontSize: 16 }} />
                  <Dim>Widest distance between the main beams, measured on the inside.</Dim>
                  <Label>Points (deer&apos;s left / deer&apos;s right)</Label>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    {[[ptsL, setPtsL, 'Left'], [ptsR, setPtsR, 'Right']].map(([v, set, ph]) => (
                      <TextInput key={ph as string} value={v as string} onChangeText={set as (t: string) => void} keyboardType="number-pad" placeholder={ph as string} placeholderTextColor={C.dim}
                        style={{ color: C.text, backgroundColor: C.card, borderRadius: 10, minHeight: 44, paddingHorizontal: 12, fontSize: 16, flex: 1, minWidth: 0, width: 0 }} />
                    ))}
                  </View>
                  <Dim>Count points 1 inch or longer, including the beam tip.</Dim>
                  <Label>Photos of the rack</Label>
                  <Dim>Use the main Photo below for a head-on shot with the ears up. Add a side view here.</Dim>
                  {sidePhoto ? <Image source={{ uri: sidePhoto }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 10, marginTop: 8 }} /> : null}
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1 }}><Button title="Side photo" kind="ghost" onPress={() => addPhoto(true, 'side')} /></View>
                    <View style={{ flex: 1 }}><Button title="From library" kind="ghost" onPress={() => addPhoto(false, 'side')} /></View>
                  </View>
                  <ToggleRow label="Share this buck to improve Brushline" hint="Rack photos and measurements only, never your location. Kept on your phone until sharing goes live in an update. You can say no and still log the harvest." value={consent} onChange={setConsent} />
                </View>
              </>
            ) : null}
          </>
        ) : null}

        <Label>Photo</Label>
        {photo ? <Image source={{ uri: photo }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 10 }} /> : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Button title="Camera" kind="ghost" onPress={() => addPhoto(true)} /></View>
          <View style={{ flex: 1 }}><Button title="Library" kind="ghost" onPress={() => addPhoto(false)} /></View>
        </View>

        <Label>Notes</Label>
        <TextInput
          value={notes} onChangeText={setNotes} multiline placeholder="Wind, light, travel direction, stand…" placeholderTextColor={C.dim}
          style={{ minHeight: 80, color: C.text, backgroundColor: C.cardHi, borderRadius: 10, padding: 12, fontSize: 16, textAlignVertical: 'top' }}
        />
        {msg ? <Text style={{ color: C.warn, marginTop: 8, fontSize: 15 }}>{msg}</Text> : null}
        <Button title="Save entry" onPress={save} />
      </Card>

      <H>Entries</H>
      {entries.length === 0 ? <Dim>Nothing logged yet. Entries are stored on this phone and work offline.</Dim> : null}
      {entries.map((e) => (
        <Card key={e.id}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: e.kind === 'harvest' ? C.accent : C.text, fontSize: 17, fontWeight: '800', textTransform: 'capitalize' }}>
              {e.kind}{e.deerKind ? ` · ${e.deerKind}` : ''}
            </Text>
            <Text style={{ color: C.dim }}>{fmtDate(e.date)}</Text>
          </View>
          <Dim>{e.countyName ? `${e.countyName} County` : 'No county'}{e.lat != null ? ` · ${e.lat.toFixed(4)}, ${e.lon!.toFixed(4)}` : ''}</Dim>
          {e.photoUri ? <Image source={{ uri: e.photoUri }} style={{ width: '100%', aspectRatio: 4 / 3, borderRadius: 10, marginTop: 8 }} /> : null}
          {e.measuredSpreadIn || e.pointsLeft != null ? (
            <Text style={{ color: C.text, marginTop: 6, fontSize: 15 }}>
              {e.measuredSpreadIn ? `Spread ${e.measuredSpreadIn}"` : ''}{e.measuredSpreadIn && e.pointsLeft != null ? ' · ' : ''}
              {e.pointsLeft != null && e.pointsRight != null ? `${e.pointsLeft + e.pointsRight} points (${e.pointsLeft}+${e.pointsRight})` : ''}
              {e.trainingConsent ? ' · shared to improve Brushline' : ''}
            </Text>
          ) : null}
          {e.notes ? <Text style={{ color: C.text, marginTop: 6, fontSize: 15 }}>{e.notes}</Text> : null}
          {e.kind === 'harvest' ? (
            <Button title="Share to group" kind="ghost" onPress={() => {
              const sc = e.deerKind === 'buck'
                ? measuredScore(e.pointsLeft ?? null, e.pointsRight ?? null, e.measuredSpreadIn ?? null)
                : null;
              setSharing({
                kind: 'harvest',
                photoUri: e.photoUri,
                deerClass: e.deerKind === 'buck' ? 'buck' : null,
                pointsLeft: e.pointsLeft ?? null,
                pointsRight: e.pointsRight ?? null,
                spreadIn: e.measuredSpreadIn ?? null,
                spreadSource: e.measuredSpreadIn ? 'tape' : null,
                classScore: sc?.classScore ?? null,
                confidenceScore: sc?.confidencePct ?? null,
                scoreConfidence: sc?.confidence ?? null,
                countyName: e.countyName,
                takenAt: `${e.date}T12:00:00.000Z`,
                clientEntryId: `log:${e.id}`,
                summary: `Harvest · ${e.deerKind ?? 'deer'} · ${fmtDate(e.date)}${sc ? ` · Class ${sc.classScore} · Confidence ${sc.confidencePct}%` : ''}`,
              });
            }} />
          ) : null}
          <Button title="Delete" kind="danger" onPress={() => remove(e)} />
        </Card>
      ))}
      {sharing ? <ShareToGroup payload={sharing} onClose={() => setSharing(null)} /> : null}
    </ScrollView>
  );
}
