import React, { useRef, useState } from 'react';
import { Image, ScrollView, Text, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Button, Card, HeroCard, Dim, Disclaimer, H } from '../ui/components';
import { C } from '../ui/theme';
import { estimateSpread, nearestDot, type Pt } from '../engine/spread';
import { pointsText, type MarksResult } from '../engine/trailcam';
import { setSession } from '../state/session';
import { usePack } from '../lib/packStore';
import { autoMarkPhoto, IS_SAMPLE } from '../lib/trailcamClient';

const NAMES = ['left ear tip', 'right ear tip', 'inside of the left antler', 'inside of the right antler'];
const SHORT = ['L ear', 'R ear', 'L antler', 'R antler'];
const DOT_COLORS = [C.info, C.info, C.accent, C.accent];
/** How close (screen points) a touch must be to grab a dot. Big enough for a thumb. */
const GRAB = 36;

type Img = { uri: string; w: number; h: number };

export default function EstimateScreen() {
  const PACK = usePack();
  const [photo, setPhoto] = useState<Img | null>(null);
  const [view, setView] = useState<Img | null>(null);
  /** Dots in normalized image coordinates (0-1), so they survive layout changes. */
  const [dots, setDots] = useState<(Pt | null)[]>([null, null, null, null]);
  const [auto, setAuto] = useState<MarksResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [box, setBox] = useState({ w: 1, h: 1 });
  const [dragging, setDragging] = useState(false);
  const grabbed = useRef(-1);

  async function pick(camera: boolean) {
    setErr(null);
    if (camera) {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) { setErr('Camera permission was not granted.'); return; }
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false };
    const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    const img = { uri: a.uri, w: a.width || 4, h: a.height || 3 };
    setPhoto(img); setView(img); setAuto(null); setDots([null, null, null, null]);
  }

  async function runAuto() {
    if (!photo) return;
    setBusy(true); setErr(null);
    try {
      const r = await autoMarkPhoto(photo.uri, photo.w, photo.h);
      setView({ uri: r.imageUri, w: r.width || photo.w, h: r.height || photo.h });
      setAuto(r.marks);
      const m = r.marks;
      setDots([m.earTipLeft, m.earTipRight, m.antlerLeft, m.antlerRight].map((d) => (d.visible ? { x: d.x, y: d.y } : null)));
      if (!m.found) setErr('No antlered head found. Mark the dots by hand.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Auto-mark failed. Mark the dots by hand.');
    } finally {
      setBusy(false);
    }
  }

  // Touch handling: grab the nearest dot and drag it, or place the next missing dot.
  const toNorm = (e: GestureResponderEvent): Pt => ({
    x: Math.min(1, Math.max(0, e.nativeEvent.locationX / box.w)),
    y: Math.min(1, Math.max(0, e.nativeEvent.locationY / box.h)),
  });
  const toScreen = (p: Pt): Pt => ({ x: p.x * box.w, y: p.y * box.h });
  function onGrant(e: GestureResponderEvent) {
    const p = toNorm(e);
    const near = nearestDot(dots.map((d) => (d ? toScreen(d) : null)), toScreen(p), GRAB);
    const idx = near >= 0 ? near : dots.findIndex((d) => !d);
    grabbed.current = idx;
    if (idx >= 0) { setDragging(true); setDots((ds) => ds.map((d, i) => (i === idx ? p : d))); }
  }
  function onMove(e: GestureResponderEvent) {
    const idx = grabbed.current;
    if (idx < 0) return;
    const p = toNorm(e);
    setDots((ds) => ds.map((d, i) => (i === idx ? p : d)));
  }
  function onRelease() { grabbed.current = -1; setDragging(false); }

  const placed = dots.filter(Boolean).length;
  const next = dots.findIndex((d) => !d);
  const px = (p: Pt): Pt => ({ x: p.x * (view?.w ?? 1), y: p.y * (view?.h ?? 1) });
  const est = placed === 4 && view ? estimateSpread(px(dots[0]!), px(dots[1]!), px(dots[2]!), px(dots[3]!)) : null;
  const angled = auto && (!auto.headOn || !auto.earsAlert);

  function apply() {
    if (!est) return;
    const call = angled ? 'unsure' : est.call === 'likely_13_plus' ? 'yes' : est.call === 'likely_under_13' ? 'no' : 'unsure';
    setSession({ spreadSuggestion: call });
    router.navigate('/');
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} scrollEnabled={!dragging}>
      <HeroCard>
        <H>Spread aid</H>
        <Dim>{PACK.statewide.definitions.spreadTip}</Dim>
        <Dim style={{ marginTop: 6 }}>Works only on a head-on photo with the ears up. Angled heads, distance, brush and low light all throw it off.</Dim>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Button title="Take photo" onPress={() => pick(true)} /></View>
          <View style={{ flex: 1 }}><Button title="From library" kind="ghost" onPress={() => pick(false)} /></View>
        </View>
      </HeroCard>

      {photo && view ? (
        <Card style={{ padding: 10 }}>
          <Button title={busy ? 'Finding the head…' : auto ? 'Auto-mark again' : 'Auto-mark the dots'} onPress={runAuto} disabled={busy} />
          <Dim style={{ textAlign: 'center', marginTop: 4 }}>
            {IS_SAMPLE ? 'Preview: auto-mark places SAMPLE dots. ' : 'Uses signal. '}Or tap the photo to place dots yourself.
          </Dim>
          {err ? <Text style={{ color: C.warn, marginTop: 8, textAlign: 'center' }}>{err}</Text> : null}
          <Text style={{ color: placed < 4 ? C.accent : C.ok, fontSize: 17, fontWeight: '800', marginVertical: 8, textAlign: 'center' }}>
            {placed < 4 ? `Tap the ${NAMES[next]}` : 'Drag any dot to fix it'}
          </Text>
          <View
            onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={onGrant}
            onResponderMove={onMove}
            onResponderRelease={onRelease}
            onResponderTerminate={onRelease}
            style={{ width: '100%', aspectRatio: view.w / view.h, borderRadius: 10, overflow: 'hidden' }}
          >
            <Image source={{ uri: view.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" pointerEvents="none" />
            {dots[0] && dots[1] ? <Line a={toScreen(dots[0])} b={toScreen(dots[1])} color={C.info} /> : null}
            {dots[2] && dots[3] ? <Line a={toScreen(dots[2])} b={toScreen(dots[3])} color={C.accent} /> : null}
            {dots.map((d, i) => (d ? (
              <View key={i} pointerEvents="none" style={{ position: 'absolute', left: toScreen(d).x - 13, top: toScreen(d).y - 13, width: 26, height: 26, borderRadius: 13, borderWidth: 3, borderColor: DOT_COLORS[i], backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: '#fff' }} />
              </View>
            ) : null))}
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8, justifyContent: 'center' }}>
            {SHORT.map((n, i) => (
              <Text key={n} style={{ color: dots[i] ? DOT_COLORS[i] : C.dim, fontSize: 13, fontWeight: '700' }}>{dots[i] ? '●' : '○'} {n}</Text>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Button title="Clear dots" kind="ghost" onPress={() => setDots([null, null, null, null])} /></View>
            {view.uri !== photo.uri ? <View style={{ flex: 1 }}><Button title="Whole photo" kind="ghost" onPress={() => { setView(photo); setAuto(null); setDots([null, null, null, null]); }} /></View> : null}
          </View>
        </Card>
      ) : null}

      {auto ? (
        <Card>
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{pointsText(auto)} <Text style={{ color: C.dim, fontWeight: '400' }}>(AI count)</Text></Text>
          {angled ? <Text style={{ color: C.warn, marginTop: 6, fontSize: 15 }}>The AI thinks the head is turned or the ears are down, so the spread check is unreliable on this photo.</Text> : null}
          <Dim style={{ marginTop: 6 }}>The dots were placed by AI. Check each one and drag it if it's off.</Dim>
        </Card>
      ) : null}

      {est ? (
        <Card style={{ borderColor: est.call === 'too_close' || angled ? C.warn : C.accent }}>
          <Text style={{ color: C.text, fontSize: 19, fontWeight: '800' }}>{est.text}</Text>
          <Dim style={{ marginTop: 6 }}>Rough visual aid only, not a measurement. If it is close, treat it as "Not sure".</Dim>
          <Button title={angled ? 'Use on Check (as Not sure)' : 'Use on Check'} onPress={apply} />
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
