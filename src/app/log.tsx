import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Image, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Button, Card, Chips, Dim, H, Label } from '../ui/components';
import { C } from '../ui/theme';
import { todayISO } from '../lib/pack';
import { usePack } from '../lib/packStore';
import { useLocate } from '../lib/useLocate';
import { useSession } from '../state/session';
import { findUnit, fmtDate } from '../engine/rules';
import { addEntry, bagStatus, deleteEntry, listEntries, loadSettings, persistPhoto, type EntryKind, type LogEntry } from '../db/store';
import type { TriState } from '../engine/types';

const KINDS: { value: EntryKind; label: string }[] = [{ value: 'sighting', label: 'Sighting' }, { value: 'sign', label: 'Sign / rub / scrape' }, { value: 'harvest', label: 'Harvest' }];
const TRI: { value: TriState; label: string }[] = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unsure', label: 'Not sure' }];
const asTri = (v?: string): TriState | undefined => (v === 'yes' || v === 'no' || v === 'unsure' ? v : undefined);

export default function LogScreen() {
  const PACK = usePack();
  const params = useLocalSearchParams<{ harvest?: string; unbranched?: string; spread13?: string }>();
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
  const tell = (title: string, body: string) => (Platform.OS === 'web' ? setMsg(body) : Alert.alert(title, body));

  const refresh = useCallback(() => setEntries(listEntries()), []);
  useFocusEffect(refresh);

  // Prefill when arriving from "Log harvest" on the Check screen.
  useEffect(() => {
    if (params.harvest === 'buck' || params.harvest === 'antlerless') {
      setKind('harvest'); setDeerKind(params.harvest);
      setUnbranched(asTri(params.unbranched) ?? 'unsure'); setSpread13(asTri(params.spread13) ?? 'unsure');
    }
  }, [params.harvest, params.unbranched, params.spread13]);

  async function addPhoto(camera: boolean) {
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return;
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.7 };
    const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!r.canceled && r.assets?.[0]) setPhoto(r.assets[0].uri);
  }

  const unit = s.fips ? findUnit(PACK, s.fips, s.unitId) : undefined;
  const needsUnit = !!(s.fips && PACK.counties[s.fips] && !unit);

  function save() {
    if (kind === 'harvest' && !s.fips) { tell('Location needed', 'Set your county first so the harvest counts toward the right bag limit.'); return; }
    if (kind === 'harvest' && needsUnit) { tell('Pick the area', 'This county has different rules by area. Pick it on the Check screen first.'); return; }
    let photoUri: string | null = null;
    try { photoUri = photo ? persistPhoto(photo) : null; } catch { photoUri = photo; }
    addEntry({
      kind, date: todayISO(), lat: s.lat ?? null, lon: s.lon ?? null,
      fips: s.fips ?? null, countyName: s.countyName ?? null, unitId: unit?.id ?? null,
      deerKind: kind === 'harvest' ? deerKind : null,
      unbranched: kind === 'harvest' && deerKind === 'buck' ? unbranched : null,
      spread13: kind === 'harvest' && deerKind === 'buck' ? spread13 : null,
      onMldp: kind === 'harvest' && loadSettings().onMldpProperty ? 1 : 0,
      photoUri, notes: notes.trim(),
    });
    setPhoto(null); setNotes(''); setKind('sighting'); setMsg(null);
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
          {e.notes ? <Text style={{ color: C.text, marginTop: 6, fontSize: 15 }}>{e.notes}</Text> : null}
          <Button title="Delete" kind="danger" onPress={() => remove(e)} />
        </Card>
      ))}
    </ScrollView>
  );
}
