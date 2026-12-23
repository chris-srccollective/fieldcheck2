import React, { useCallback, useRef, useState } from 'react';
import { Alert, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Button, Card, Dim, H, HeroCard, Label } from '../ui/components';
import { C, F } from '../ui/theme';
import {
  coordError, fmtAge, fmtLocalTime, fmtPressureInHg, fmtTempF, fmtTrend, fmtWind,
  moonPhase, pressureTrend, weatherCodeLabel, type MoonPhase,
} from '../engine/conditions';
import { getCoords } from '../lib/location';
import { cachedConditions, fetchConditions, type ConditionsResult } from '../lib/weather';
import { addProperty, deleteProperty, listProperties, type Property } from '../db/store';

const inputStyle = {
  color: C.text, fontSize: 17, borderWidth: 1, borderColor: C.line,
  borderRadius: 10, padding: 12, marginTop: 8, backgroundColor: C.cardHi,
} as const;

/** Moon disc: lit fraction shown by sliding a shadow circle across. */
function MoonDisc({ moon, size = 54 }: { moon: MoonPhase; size?: number }) {
  const lit = moon.illuminationPct / 100;
  // Shadow covers the unlit part; it enters from the left while waxing
  // (right side lit) and leaves to the right while waning.
  const offset = (moon.waxing ? -1 : 1) * lit * size * 0.92;
  return (
    <View style={{
      width: size, height: size, borderRadius: size / 2, backgroundColor: '#E8E4D2',
      overflow: 'hidden', borderWidth: 1, borderColor: C.line,
    }}>
      <View style={{
        position: 'absolute', width: size, height: size, borderRadius: size / 2,
        backgroundColor: '#232A24', left: offset,
      }} />
    </View>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <View style={{ flex: 1, minWidth: '44%' }}>
      <Text style={{ color: C.dim, fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>{label}</Text>
      <Text style={{ color: C.text, fontSize: 19, fontWeight: '800', marginTop: 2 }}>{value}</Text>
      {sub ? <Dim style={{ fontSize: 13 }}>{sub}</Dim> : null}
    </View>
  );
}

function ConditionsGrid({ result, moon, now }: { result: ConditionsResult; moon: MoonPhase; now: number }) {
  const c = result.conditions;
  const trend = pressureTrend(c.hourlyPressure, now);
  const stale = now - result.fetchedAt > 45 * 60000;
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Text style={{ color: C.text, fontSize: 56, fontFamily: F.display, lineHeight: 60 }}>{fmtTempF(c.tempF)}</Text>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>{weatherCodeLabel(c.weatherCode)}</Text>
          <Dim>{c.humidityPct != null ? `Humidity ${Math.round(c.humidityPct)}%` : ''}</Dim>
          <Dim style={stale ? { color: C.warn } : undefined}>
            {result.fromCache ? `Last update ${fmtAge(result.fetchedAt, now)}` : `Updated ${fmtAge(result.fetchedAt, now)}`}
            {stale ? ' — pull to refresh' : ''}
          </Dim>
        </View>
        <MoonDisc moon={moon} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 16 }}>
        <View style={{ flex: 1, minWidth: '44%' }}>
          <Text style={{ color: C.dim, fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>WIND</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
            {/* Arrow points where the wind is blowing toward; label names where it's from. */}
            <Text style={{
              color: C.accent, fontSize: 22, fontWeight: '900',
              transform: [{ rotate: `${(c.windDirDeg + 180) % 360}deg` }],
            }}>↑</Text>
            <Text style={{ color: C.text, fontSize: 19, fontWeight: '800' }}>{fmtWind(c.windMph, c.windDirDeg, c.gustMph)}</Text>
          </View>
        </View>
        <Stat label="PRESSURE" value={fmtPressureInHg(c.pressureHpa)} sub={fmtTrend(trend)} />
        <Stat
          label="MOON"
          value={`${moon.name} · ${moon.illuminationPct}%`}
          sub={moon.daysToFull < 1 ? 'Full tonight' : `Full in ${Math.ceil(moon.daysToFull)} d · new in ${Math.ceil(moon.daysToNew)} d`}
        />
        <Stat label="SUN" value={`↑ ${fmtLocalTime(c.sunrise)}`} sub={`↓ ${fmtLocalTime(c.sunset)}`} />
      </View>
    </View>
  );
}

export default function CommandPostScreen() {
  const [properties, setProperties] = useState<Property[]>([]);
  const [results, setResults] = useState<Record<string, ConditionsResult>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [gpsErr, setGpsErr] = useState<string | null>(null);
  const [gpsReady, setGpsReady] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [latText, setLatText] = useState('');
  const [lonText, setLonText] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const gpsRef = useRef<{ lat: number; lon: number } | null>(null);

  const loadOne = useCallback(async (key: string, lat: number, lon: number, force: boolean) => {
    const cached = cachedConditions(lat, lon);
    if (cached) setResults((r) => ({ ...r, [key]: cached }));
    try {
      const res = await fetchConditions(lat, lon, { force });
      setResults((r) => ({ ...r, [key]: res }));
      setErrors((e) => ({ ...e, [key]: '' }));
    } catch (e) {
      if (!cached) setErrors((er) => ({ ...er, [key]: (e as Error).message }));
    }
  }, []);

  const load = useCallback(async (force: boolean) => {
    setNow(Date.now());
    const props = listProperties();
    setProperties(props);
    const jobs: Promise<void>[] = props.map((p) => loadOne(`p${p.id}`, p.lat, p.lon, force));
    try {
      const coords = gpsRef.current && !force ? gpsRef.current : await getCoords();
      gpsRef.current = coords;
      setGpsErr(null);
      setGpsReady(true);
      jobs.push(loadOne('gps', coords.lat, coords.lon, force));
    } catch {
      setGpsErr('Location is off or not allowed, so no “right here” conditions. Your saved leases below still work — or turn location on for Brushline in Settings.');
    }
    await Promise.all(jobs);
  }, [loadOne]);

  useFocusEffect(useCallback(() => { void load(false); }, [load]));

  const onRefresh = async () => {
    setRefreshing(true);
    gpsRef.current = null;
    await load(true);
    setRefreshing(false);
  };

  const useMyLocation = async () => {
    setFormErr(null);
    try {
      const coords = gpsRef.current ?? (await getCoords());
      gpsRef.current = coords;
      setLatText(coords.lat.toFixed(5));
      setLonText(coords.lon.toFixed(5));
    } catch {
      setFormErr('Could not get your location. Type the coordinates in by hand instead.');
    }
  };

  const saveProperty = () => {
    const lat = Number(latText);
    const lon = Number(lonText);
    if (!name.trim()) { setFormErr('Give the lease a name first.'); return; }
    if (!latText.trim() || !lonText.trim() || coordError(lat, lon)) {
      setFormErr(coordError(lat, lon) ?? 'Enter latitude and longitude, or tap “Use my current location”.');
      return;
    }
    const id = addProperty(name.trim(), lat, lon);
    setName(''); setLatText(''); setLonText(''); setFormErr(null); setShowForm(false);
    setProperties(listProperties());
    void loadOne(`p${id}`, lat, lon, true);
  };

  const removeProperty = (p: Property) => {
    const doDelete = () => { deleteProperty(p.id); setProperties(listProperties()); };
    if (Platform.OS === 'web') { doDelete(); return; }
    Alert.alert(`Delete ${p.name}?`, 'This removes the saved lease from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: doDelete },
    ]);
  };

  const moon = moonPhase(new Date(now));

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.accent} />}
    >
      <HeroCard>
        <H>Right here</H>
        {results.gps ? (
          <ConditionsGrid result={results.gps} moon={moon} now={now} />
        ) : gpsErr ? (
          <Dim>{gpsErr}</Dim>
        ) : errors.gps ? (
          <Dim>No conditions yet and no saved reading — check your connection and pull to refresh.</Dim>
        ) : (
          <Dim>{gpsReady ? 'Loading conditions…' : 'Finding you…'}</Dim>
        )}
      </HeroCard>

      <H>Your leases</H>
      {properties.length === 0 && !showForm ? (
        <Card>
          <Dim>
            Save a deer lease or ranch and Brushline shows the conditions there — temp, wind,
            pressure trend, moon — before you ever leave the house.
          </Dim>
        </Card>
      ) : null}

      {properties.map((p) => {
        const key = `p${p.id}`;
        const open = expanded === p.id;
        return (
          <Card key={p.id}>
            <Pressable accessibilityRole="button" onPress={() => setExpanded(open ? null : p.id)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={{ flex: 1, color: C.text, fontSize: 20, fontFamily: F.display, letterSpacing: 0.4 }}>
                  {p.name.toUpperCase()}
                </Text>
                <Text style={{ color: C.dim, fontSize: 16 }}>{open ? '▾' : '▸'}</Text>
              </View>
              {results[key] && !open ? (
                <Dim style={{ marginTop: 4 }}>
                  {fmtTempF(results[key].conditions.tempF)} · {weatherCodeLabel(results[key].conditions.weatherCode)} ·{' '}
                  wind {fmtWind(results[key].conditions.windMph, results[key].conditions.windDirDeg, results[key].conditions.gustMph)} ·{' '}
                  {fmtPressureInHg(results[key].conditions.pressureHpa)}{' '}
                  {fmtTrend(pressureTrend(results[key].conditions.hourlyPressure, now))}
                </Dim>
              ) : null}
            </Pressable>
            {open ? (
              <View style={{ marginTop: 10 }}>
                {results[key] ? (
                  <ConditionsGrid result={results[key]} moon={moon} now={now} />
                ) : (
                  <Dim>{errors[key] ? 'No reading yet — pull to refresh when you have service.' : 'Loading conditions…'}</Dim>
                )}
                <Dim style={{ marginTop: 10 }}>{p.lat.toFixed(5)}, {p.lon.toFixed(5)}</Dim>
                <Button title="Refresh conditions" kind="ghost" onPress={() => void loadOne(key, p.lat, p.lon, true)} />
                <Button title={`Delete ${p.name}`} kind="danger" onPress={() => removeProperty(p)} />
              </View>
            ) : null}
          </Card>
        );
      })}

      {showForm ? (
        <Card>
          <H>Add a lease</H>
          <Label>Name</Label>
          <TextInput style={inputStyle} value={name} onChangeText={setName} placeholder="e.g. Robs Lease" placeholderTextColor={C.dim} />
          <Button title="Use my current location" kind="ghost" onPress={() => void useMyLocation()} />
          <Label>Latitude</Label>
          <TextInput style={inputStyle} value={latText} onChangeText={setLatText} placeholder="30.57800" placeholderTextColor={C.dim} keyboardType="numbers-and-punctuation" />
          <Label>Longitude</Label>
          <TextInput style={inputStyle} value={lonText} onChangeText={setLonText} placeholder="-97.85300" placeholderTextColor={C.dim} keyboardType="numbers-and-punctuation" />
          {formErr ? <Text style={{ color: C.block, marginTop: 10, fontSize: 15 }}>{formErr}</Text> : null}
          <Button title="Save lease" onPress={saveProperty} />
          <Button title="Cancel" kind="ghost" onPress={() => { setShowForm(false); setFormErr(null); }} />
          <Dim style={{ marginTop: 10 }}>
            Coordinates stay on this phone. They are only sent to the weather service to look up conditions.
          </Dim>
        </Card>
      ) : (
        <Button title="+ Add a lease / ranch" onPress={() => setShowForm(true)} />
      )}
    </ScrollView>
  );
}
