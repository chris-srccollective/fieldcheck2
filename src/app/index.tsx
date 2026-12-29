import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Button, LinkButton, Card, Chips, Dim, Disclaimer, H, HeroCard, Label, ToggleRow, VerdictCard } from '../ui/components';
import { F } from '../ui/theme';
import { CountyPicker } from '../ui/CountyPicker';
import { C } from '../ui/theme';
import { addDays, todayISO } from '../lib/pack';
import { usePackState } from '../lib/packStore';
import { useLocate } from '../lib/useLocate';
import { setSession, useSession } from '../state/session';
import { evaluate, fmtDate, findUnit } from '../engine/rules';
import { BORDER_WARNING_METERS } from '../engine/geo';
import { bagStatus, loadSettings, saveSettings, type Settings } from '../db/store';
import type { DeerSubject, TriState, Weapon } from '../engine/types';

const WEAPONS: { value: Weapon; label: string }[] = [
  { value: 'rifle', label: 'Rifle' }, { value: 'shotgun', label: 'Shotgun' }, { value: 'handgun', label: 'Handgun' },
  { value: 'muzzleloader', label: 'Muzzleloader' }, { value: 'archery', label: 'Bow' }, { value: 'crossbow', label: 'Crossbow' },
];
const TRI: { value: TriState; label: string }[] = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unsure', label: 'Not sure' }];

export default function CheckScreen() {
  const { pack: PACK, source } = usePackState();
  const s = useSession();
  const { locate, busy, error } = useLocate();
  const [picker, setPicker] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [date, setDate] = useState(todayISO());
  // True once the hunter moves the date off today by hand; a manually picked
  // date is never auto-advanced, but the default "today" follows the calendar
  // when the screen regains focus after midnight.
  const dateManual = useRef(false);
  const changeDate = (delta: number) => {
    const next = addDays(date, delta);
    dateManual.current = next !== todayISO();
    setDate(next);
  };
  const [deer, setDeer] = useState<DeerSubject>({ kind: 'buck', unbranched: 'unsure', spread13: 'unsure' });
  const [bagTick, setBagTick] = useState(0);

  // Refresh bag counts when returning from the log; pick up a spread-aid result.
  useFocusEffect(useCallback(() => {
    if (!dateManual.current) setDate(todayISO());
    setBagTick((t) => t + 1);
    if (s.spreadSuggestion) { setDeer((d) => ({ ...d, kind: 'buck', spread13: s.spreadSuggestion })); setSession({ spreadSuggestion: undefined }); }
  }, [s.spreadSuggestion]));

  useEffect(() => { saveSettings(settings); }, [settings]);
  const set = (p: Partial<Settings>) => setSettings((x) => ({ ...x, ...p }));

  const county = s.fips ? PACK.counties[s.fips] : undefined;
  const unit = s.fips ? findUnit(PACK, s.fips, s.unitId) : undefined;

  const ev = useMemo(() => {
    if (!s.fips) return null;
    const bag = bagStatus(PACK.licenseYear, s.fips, unit?.id);
    return evaluate(PACK, s.fips, unit?.id, {
      date, weapon: settings.weapon, isYouth: settings.isYouth, onMldpProperty: settings.onMldpProperty, hasArcheryEndorsement: settings.hasArcheryEndorsement,
    }, deer, bag);
  }, [PACK, s.fips, unit?.id, date, settings, deer, bagTick]);

  const nearLine = s.locSource === 'gps' && s.edgeMeters !== undefined && s.edgeMeters < BORDER_WARNING_METERS;

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Pressable onPress={() => router.push('/rules')} style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 20, paddingVertical: 6, paddingHorizontal: 14 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: PACK.reviewStatus === 'draft' ? C.warn : C.ok }} />
        <Text style={{ color: C.dim, fontSize: 13, fontWeight: '600' }}>
          {PACK.stateName} whitetail {PACK.seasonYear} · {fmtDate(PACK.builtAt)}{source === 'downloaded' ? ' · downloaded' : ''}{PACK.reviewStatus === 'draft' ? ' · draft' : ''}
        </Text>
      </Pressable>

      <HeroCard>
        <H step={1}>Where & when</H>
        {s.countyName ? (
          <Text style={{ color: C.text, fontSize: 38, fontFamily: F.display, fontWeight: '400', lineHeight: 46, letterSpacing: 0.5 }}>
            {s.countyName.toUpperCase()} <Text style={{ color: C.accent }}>COUNTY</Text>
          </Text>
        ) : (
          <Dim>No location yet. GPS works offline; no cell signal needed.</Dim>
        )}
        {s.locSource === 'gps' && s.lat !== undefined ? (
          <Dim>GPS {s.lat.toFixed(4)}, {s.lon!.toFixed(4)}{s.edgeMeters !== undefined ? ` · ~${(s.edgeMeters / 1000).toFixed(1)} km from county line` : ''}</Dim>
        ) : s.locSource === 'manual' ? <Dim>Picked by hand</Dim> : null}
        {s.locSource === 'gps' && s.locNote ? <Text style={{ color: C.info, fontSize: 14, marginTop: 4 }}>Preview GPS: {s.locNote}. Tap again for the next sample spot.</Text> : null}
        {nearLine ? (
          <Text style={{ color: C.warn, fontSize: 15, fontWeight: '700', marginTop: 6 }}>
            ⚠ You are close to a county line. The offline map is approximate here; confirm which county you are in.
          </Text>
        ) : null}
        {error ? <Text style={{ color: C.warn, marginTop: 6, fontSize: 15 }}>{error}</Text> : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Button title={busy ? 'Locating…' : 'Use GPS'} onPress={locate} disabled={busy} /></View>
          <View style={{ flex: 1 }}><Button title="Pick county" kind="ghost" onPress={() => setPicker(true)} /></View>
        </View>

        {county && county.units.length > 1 ? (
          <>
            <Label>Which part of {county.name} County?</Label>
            <Chips options={county.units.map((u) => ({ value: u.id, label: u.label }))} value={s.unitId} onChange={(v) => setSession({ unitId: v })} />
          </>
        ) : null}

        <Label>Date</Label>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Chips options={[{ value: 'prev', label: '‹' }]} value={undefined} onChange={() => changeDate(-1)} />
          <Text style={{ color: C.text, fontSize: 18, fontWeight: '700', flex: 1, textAlign: 'center' }}>{fmtDate(date)}{date === todayISO() ? ' (today)' : ''}</Text>
          <Chips options={[{ value: 'next', label: '›' }]} value={undefined} onChange={() => changeDate(1)} />
        </View>
      </HeroCard>

      <Card>
        <H step={2}>You</H>
        <Label>Weapon</Label>
        <Chips options={WEAPONS} value={settings.weapon} onChange={(weapon) => set({ weapon })} />
        <View style={{ marginTop: 8 }}>
          <ToggleRow label="Youth hunter (under 17)" value={settings.isYouth} onChange={(isYouth) => set({ isYouth })} />
          <ToggleRow label="I have an Archery Endorsement" value={settings.hasArcheryEndorsement} onChange={(hasArcheryEndorsement) => set({ hasArcheryEndorsement })} />
          <ToggleRow label="On an MLDP property" hint="Managed Land Deer Permit tags change the rules." value={settings.onMldpProperty} onChange={(onMldpProperty) => set({ onMldpProperty })} />
        </View>
      </Card>

      <Card>
        <H step={3}>The deer</H>
        <Chips options={[{ value: 'buck', label: 'Buck' }, { value: 'antlerless', label: 'Antlerless' }]} value={deer.kind} onChange={(kind) => setDeer((d) => ({ ...d, kind }))} />
        {deer.kind === 'buck' ? (
          <>
            <Label>At least one antler with 1 point or fewer?</Label>
            <Dim>A point is 1 inch or longer; the beam tip counts. A spike side is unbranched.</Dim>
            <View style={{ height: 8 }} />
            <Chips options={TRI} value={deer.unbranched} onChange={(unbranched) => setDeer((d) => ({ ...d, unbranched }))} />
            <Label>Inside spread 13 inches or more?</Label>
            <Dim>Wider than ear tip to ear tip (ears alert) usually means 13"+.</Dim>
            <View style={{ height: 8 }} />
            <Chips options={TRI} value={deer.spread13} onChange={(spread13) => setDeer((d) => ({ ...d, spread13 }))} />
            <Button title="Judge spread from a photo" kind="ghost" onPress={() => router.push('/estimate')} />
          </>
        ) : null}
      </Card>

      {ev ? (
        <>
          <VerdictCard ev={ev} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><LinkButton title="County page" url={ev.sourceUrl} /></View>
            <View style={{ flex: 1 }}><Button title="Log harvest" onPress={() => router.push({ pathname: '/log', params: { harvest: deer.kind, unbranched: deer.unbranched ?? '', spread13: deer.spread13 ?? '', nonce: String(Date.now()) } })} /></View>
          </View>
        </>
      ) : (
        <Card><Dim>Set your location to see the rules that apply.</Dim></Card>
      )}

      <Disclaimer />
      <CountyPicker
        visible={picker}
        onClose={() => setPicker(false)}
        onPick={(fips, name) => { setSession({ fips, countyName: name, unitId: undefined, locSource: 'manual', locNote: undefined, edgeMeters: undefined, lat: undefined, lon: undefined }); setPicker(false); }}
      />
    </ScrollView>
  );
}
