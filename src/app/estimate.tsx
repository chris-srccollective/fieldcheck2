import React, { useState } from 'react';
import { Image, Pressable, ScrollView, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Button, Card, Dim, Disclaimer, H } from '../ui/components';
import { C } from '../ui/theme';
import { estimateSpread, type Pt } from '../engine/spread';
import { setSession } from '../state/session';
import { usePack } from '../lib/packStore';

const STEPS = ['Tap the LEFT ear tip', 'Tap the RIGHT ear tip', 'Tap the inside of the LEFT antler at its widest', 'Tap the inside of the RIGHT antler at its widest'];
const DOT_COLORS = [C.info, C.info, C.accent, C.accent];

export default function EstimateScreen() {
  const PACK = usePack();
  const [photo, setPhoto] = useState<{ uri: string; w: number; h: number } | null>(null);
  const [pts, setPts] = useState<Pt[]>([]);
  const [err, setErr] = useState<string | null>(null);

  async function pick(camera: boolean) {
    setErr(null);
    if (camera) {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) { setErr('Camera permission was not granted.'); return; }
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, exif: false };
    const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    setPhoto({ uri: a.uri, w: a.width || 4, h: a.height || 3 });
    setPts([]);
  }

  const est = pts.length === 4 ? estimateSpread(pts[0], pts[1], pts[2], pts[3]) : null;

  function apply() {
    if (!est) return;
    setSession({ spreadSuggestion: est.call === 'likely_13_plus' ? 'yes' : est.call === 'likely_under_13' ? 'no' : 'unsure' });
    router.navigate('/');
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Card>
        <H>Spread aid</H>
        <Dim>{PACK.statewide.definitions.spreadTip}</Dim>
        <Dim style={{ marginTop: 6 }}>Works only on a head-on photo with the ears up. Angled heads, distance, brush and low light all throw it off.</Dim>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Button title="Take photo" onPress={() => pick(true)} /></View>
          <View style={{ flex: 1 }}><Button title="From library" kind="ghost" onPress={() => pick(false)} /></View>
        </View>
        {err ? <Text style={{ color: C.warn, marginTop: 8 }}>{err}</Text> : null}
      </Card>

      {photo ? (
        <Card style={{ padding: 10 }}>
          <Text style={{ color: pts.length < 4 ? C.accent : C.ok, fontSize: 17, fontWeight: '800', marginBottom: 8, textAlign: 'center' }}>
            {pts.length < 4 ? `${pts.length + 1}/4 · ${STEPS[pts.length]}` : 'All four points marked'}
          </Text>
          <Pressable
            onPress={(e) => { if (pts.length < 4) setPts([...pts, { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY }]); }}
            style={{ width: '100%', aspectRatio: photo.w / photo.h, borderRadius: 10, overflow: 'hidden' }}
          >
            <Image source={{ uri: photo.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
            {pts.map((p, i) => (
              <View key={i} pointerEvents="none" style={{ position: 'absolute', left: p.x - 9, top: p.y - 9, width: 18, height: 18, borderRadius: 9, borderWidth: 3, borderColor: DOT_COLORS[i], backgroundColor: 'rgba(0,0,0,0.35)' }} />
            ))}
            {pts.length >= 2 ? <Line a={pts[0]} b={pts[1]} color={C.info} /> : null}
            {pts.length >= 4 ? <Line a={pts[2]} b={pts[3]} color={C.accent} /> : null}
          </Pressable>
          <Button title="Start over" kind="ghost" onPress={() => setPts([])} />
        </Card>
      ) : null}

      {est ? (
        <Card style={{ borderColor: est.call === 'too_close' ? C.warn : C.accent }}>
          <Text style={{ color: C.text, fontSize: 19, fontWeight: '800' }}>{est.text}</Text>
          <Dim style={{ marginTop: 6 }}>Rough visual aid only, not a measurement. If it is close, treat it as "Not sure".</Dim>
          <Button title="Use on Field Check" onPress={apply} />
        </Card>
      ) : null}

      <Card>
        <H>Counting points</H>
        <Dim>{PACK.statewide.definitions.point}</Dim>
        <Dim style={{ marginTop: 6 }}>{PACK.statewide.definitions.unbranched}</Dim>
      </Card>
      <Disclaimer />
    </ScrollView>
  );
}

function Line({ a, b, color }: { a: Pt; b: Pt; color: string }) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  return (
    <View pointerEvents="none" style={{
      position: 'absolute', left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - 1.5, width: len, height: 3,
      backgroundColor: color, transform: [{ rotate: `${ang}rad` }],
    }} />
  );
}
