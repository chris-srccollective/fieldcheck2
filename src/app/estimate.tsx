import React, { useRef, useState } from 'react';
import { Image, ScrollView, Text, TextInput, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Button, Card, HeroCard, Dim, Disclaimer, H } from '../ui/components';
import { C } from '../ui/theme';
import { estimateSpread, nearestDot, type Pt } from '../engine/spread';
import { IDENTITY_ZOOM, boxToNorm, panZoom, pinchZoom, zoomAt, type Zoom } from '../engine/zoom';
import { pointsText, type MarksResult } from '../engine/trailcam';
import { scoreText } from '../engine/score';
import { analyzeFromMarks, spreadEstimateText } from '../engine/analyze';
import { weightFromGirth } from '../engine/weight';
import { ScoreHelpLink } from '../ui/ScoreHelpLink';
import { setSession } from '../state/session';
import { usePack } from '../lib/packStore';
import { autoMarkPhoto, IS_SAMPLE } from '../lib/trailcamClient';

// Left/right are the deer's own everywhere in Brushline: facing the camera, his
// left ear/antler are on the right side of the photo.
const NAMES = ["deer's left ear tip", "deer's right ear tip", "inside of the deer's left antler", "inside of the deer's right antler"];
const SHORT = ['Deer L ear', 'Deer R ear', 'Deer L antler', 'Deer R antler'];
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
  const [zoom, setZoomState] = useState<Zoom>(IDENTITY_ZOOM);
  const zoomRef = useRef<Zoom>(IDENTITY_ZOOM);
  const boxRef = useRef(box);
  const gesture = useRef<{
    mode: 'none' | 'dot' | 'pan' | 'pinch';
    idx: number;
    placedNew: boolean;
    start: Pt;
    startZoom: Zoom;
    pinchMid: Pt;
    pinchDist: number;
    offsetX: number;
    offsetY: number;
    moved: boolean;
    startedAt: number;
  }>({ mode: 'none', idx: -1, placedNew: false, start: { x: 0, y: 0 }, startZoom: IDENTITY_ZOOM, pinchMid: { x: 0, y: 0 }, pinchDist: 0, offsetX: 0, offsetY: 0, moved: false, startedAt: 0 });
  const lastTap = useRef<{ at: number; p: Pt }>({ at: 0, p: { x: 0, y: 0 } });

  function setZoom(z: Zoom) { zoomRef.current = z; setZoomState(z); }
  function resetZoom() { setZoom(IDENTITY_ZOOM); }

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
    setPhoto(img); setView(img); setAuto(null); setDots([null, null, null, null]); resetZoom();
  }

  async function runAuto() {
    if (!photo) return;
    setBusy(true); setErr(null);
    try {
      const r = await autoMarkPhoto(photo.uri, photo.w, photo.h);
      setView({ uri: r.imageUri, w: r.width || photo.w, h: r.height || photo.h }); resetZoom();
      setAuto(r.marks);
      const m = r.marks;
      setDots([m.earTipLeft, m.earTipRight, m.antlerLeft, m.antlerRight].map((d) => (d.visible ? { x: d.x, y: d.y } : null)));
      if (!m.found) setErr('No antlered head found. Mark the dots by hand.');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Analyze failed. Mark the dots by hand.');
    } finally {
      setBusy(false);
    }
  }

  // Touch handling. One finger: grab the nearest dot and drag it, or place
  // the next missing dot; with all dots placed, drag pans a zoomed photo and
  // double-tap toggles zoom. Two fingers: pinch to zoom and pan. Dots live in
  // normalized image coordinates, converted through the current zoom, so
  // placement stays exact at any magnification.
  const toNorm = (p: Pt): Pt => boxToNorm(p, zoomRef.current, boxRef.current);
  /** Dot position in untransformed box coordinates (inside the zoomed view). */
  const toContent = (p: Pt): Pt => ({ x: p.x * box.w, y: p.y * box.h });
  /** Dot position in on-screen box coordinates (for grab distance). */
  const toScreen = (p: Pt): Pt => {
    const c = toContent(p);
    return {
      x: box.w / 2 + zoom.tx + zoom.scale * (c.x - box.w / 2),
      y: box.h / 2 + zoom.ty + zoom.scale * (c.y - box.h / 2),
    };
  };
  const touchPt = (t: { pageX: number; pageY: number }): Pt => ({
    x: t.pageX - gesture.current.offsetX,
    y: t.pageY - gesture.current.offsetY,
  });

  function startPinch(e: GestureResponderEvent) {
    const g = gesture.current;
    // A dot placed by the first finger of this gesture was probably the start
    // of a pinch, not a placement — take it back.
    if (g.mode === 'dot' && g.placedNew && g.idx >= 0) {
      const idx = g.idx;
      setDots((ds) => ds.map((d, i) => (i === idx ? null : d)));
    }
    const [a, b] = e.nativeEvent.touches;
    const pa = touchPt(a);
    const pb = touchPt(b);
    g.mode = 'pinch';
    g.idx = -1;
    g.placedNew = false;
    g.startZoom = zoomRef.current;
    g.pinchMid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
    g.pinchDist = Math.hypot(pb.x - pa.x, pb.y - pa.y);
  }

  function onGrant(e: GestureResponderEvent) {
    const g = gesture.current;
    const t = e.nativeEvent.touches[0];
    g.offsetX = t.pageX - e.nativeEvent.locationX;
    g.offsetY = t.pageY - e.nativeEvent.locationY;
    g.start = { x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
    g.startZoom = zoomRef.current;
    g.moved = false;
    g.startedAt = Date.now();
    g.placedNew = false;
    setDragging(true);
    if (e.nativeEvent.touches.length >= 2) { startPinch(e); return; }
    const near = nearestDot(dots.map((d) => (d ? toScreen(d) : null)), g.start, GRAB);
    const missing = dots.findIndex((d) => !d);
    if (near >= 0 || missing >= 0) {
      const idx = near >= 0 ? near : missing;
      g.mode = 'dot';
      g.idx = idx;
      g.placedNew = near < 0;
      const p = toNorm(g.start);
      setDots((ds) => ds.map((d, i) => (i === idx ? p : d)));
    } else {
      g.mode = 'pan';
      g.idx = -1;
    }
  }

  function onMove(e: GestureResponderEvent) {
    const g = gesture.current;
    if (e.nativeEvent.touches.length >= 2) {
      if (g.mode !== 'pinch') startPinch(e);
      const [a, b] = e.nativeEvent.touches;
      const pa = touchPt(a);
      const pb = touchPt(b);
      const mid = { x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2 };
      const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y);
      setZoom(pinchZoom(g.startZoom, boxRef.current, g.pinchMid, g.pinchDist, mid, dist));
      g.moved = true;
      return;
    }
    if (g.mode === 'pinch') return; // one finger lifted mid-pinch; wait for release
    const p = touchPt(e.nativeEvent.touches[0]);
    if (Math.hypot(p.x - g.start.x, p.y - g.start.y) > 6) g.moved = true;
    if (g.mode === 'dot' && g.idx >= 0) {
      const n = toNorm(p);
      const idx = g.idx;
      setDots((ds) => ds.map((d, i) => (i === idx ? n : d)));
    } else if (g.mode === 'pan') {
      setZoom(panZoom(g.startZoom, boxRef.current, p.x - g.start.x, p.y - g.start.y));
    }
  }

  function onRelease() {
    const g = gesture.current;
    // Double-tap (all dots placed, tap away from a dot) toggles zoom.
    if (g.mode === 'pan' && !g.moved && Date.now() - g.startedAt < 300) {
      const now = Date.now();
      const prev = lastTap.current;
      if (now - prev.at < 350 && Math.hypot(g.start.x - prev.p.x, g.start.y - prev.p.y) < 40) {
        setZoom(zoomRef.current.scale > 1
          ? IDENTITY_ZOOM
          : zoomAt(zoomRef.current, boxRef.current, g.start, 2.5));
        lastTap.current = { at: 0, p: { x: 0, y: 0 } };
      } else {
        lastTap.current = { at: now, p: g.start };
      }
    }
    g.mode = 'none';
    g.idx = -1;
    setDragging(false);
  }

  function zoomStep(factor: number) {
    setZoom(zoomAt(zoomRef.current, boxRef.current, { x: box.w / 2, y: box.h / 2 }, zoomRef.current.scale * factor));
  }

  const placed = dots.filter(Boolean).length;
  const next = dots.findIndex((d) => !d);
  const px = (p: Pt): Pt => ({ x: p.x * (view?.w ?? 1), y: p.y * (view?.h ?? 1) });
  const angled = auto && (!auto.headOn || !auto.earsAlert);
  // Angled head / ears down widens the too-close band instead of discarding the estimate.
  const est = placed === 4 && view ? estimateSpread(px(dots[0]!), px(dots[1]!), px(dots[2]!), px(dots[3]!), angled ? 0.18 : undefined) : null;

  function apply() {
    if (!est) return;
    const call = est.call === 'likely_13_plus' ? 'yes' : est.call === 'likely_under_13' ? 'no' : 'unsure';
    setSession({ spreadSuggestion: call });
    router.navigate('/');
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }} scrollEnabled={!dragging}>
      <HeroCard>
        <H>Spread aid</H>
        <Dim>{PACK.statewide.definitions.spreadTip}</Dim>
        <Dim style={{ marginTop: 6 }}>Pick a photo and tap Analyze: it places the dots, estimates inside spread and points, and gives a Class Score (gross inches) plus a Confidence Score. Works best head-on with the ears up — angled heads, distance, brush and low light all throw it off. Left and right mean the deer's own left and right, so facing you, his left side is on the right of the photo.</Dim>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}><Button title="Take photo" onPress={() => pick(true)} /></View>
          <View style={{ flex: 1 }}><Button title="From library" kind="ghost" onPress={() => pick(false)} /></View>
        </View>
      </HeroCard>

      {photo && view ? (
        <Card style={{ padding: 10 }}>
          <Button title={busy ? 'Analyzing…' : auto ? 'Analyze again' : 'Analyze'} onPress={runAuto} disabled={busy} />
          <Dim style={{ textAlign: 'center', marginTop: 4 }}>
            {IS_SAMPLE ? 'Preview: Analyze places SAMPLE dots. ' : 'One tap: spread estimate, points, Class + Confidence scores. Uses signal. '}Or tap the photo to place dots yourself.
          </Dim>
          {err ? <Text style={{ color: C.warn, marginTop: 8, textAlign: 'center' }}>{err}</Text> : null}
          <Text style={{ color: placed < 4 ? C.accent : C.ok, fontSize: 17, fontWeight: '800', marginVertical: 8, textAlign: 'center' }}>
            {placed < 4 ? `Tap the ${NAMES[next]}` : 'Drag any dot to fix it'}
          </Text>
          <View
            onLayout={(e: LayoutChangeEvent) => {
              const b = { w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height };
              boxRef.current = b;
              setBox(b);
            }}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={onGrant}
            onResponderMove={onMove}
            onResponderRelease={onRelease}
            onResponderTerminate={onRelease}
            style={{ width: '100%', aspectRatio: view.w / view.h, borderRadius: 10, overflow: 'hidden' }}
          >
            <View
              pointerEvents="none"
              style={{
                width: '100%', height: '100%',
                transform: [{ translateX: zoom.tx }, { translateY: zoom.ty }, { scale: zoom.scale }],
              }}
            >
              <Image source={{ uri: view.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              {dots[0] && dots[1] ? <Line a={toContent(dots[0])} b={toContent(dots[1])} color={C.info} thickness={3 / zoom.scale} /> : null}
              {dots[2] && dots[3] ? <Line a={toContent(dots[2])} b={toContent(dots[3])} color={C.accent} thickness={3 / zoom.scale} /> : null}
              {dots.map((d, i) => (d ? (
                <View key={i} style={{ position: 'absolute', left: toContent(d).x - 13 / zoom.scale, top: toContent(d).y - 13 / zoom.scale, width: 26 / zoom.scale, height: 26 / zoom.scale, borderRadius: 13 / zoom.scale, borderWidth: 3 / zoom.scale, borderColor: DOT_COLORS[i], backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' }}>
                  <View style={{ width: 4 / zoom.scale, height: 4 / zoom.scale, borderRadius: 2 / zoom.scale, backgroundColor: '#fff' }} />
                </View>
              ) : null))}
            </View>
          </View>
          <Dim style={{ textAlign: 'center', marginTop: 6 }}>
            Pinch to zoom in on the head for finer dot placement{zoom.scale > 1 ? ` · ${zoom.scale.toFixed(1)}x` : ''}.
          </Dim>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
            <View style={{ flex: 1 }}><Button title="Zoom in" kind="ghost" onPress={() => zoomStep(1.5)} /></View>
            <View style={{ flex: 1 }}><Button title="Zoom out" kind="ghost" onPress={() => zoomStep(1 / 1.5)} disabled={zoom.scale <= 1} /></View>
            <View style={{ flex: 1 }}><Button title="Reset zoom" kind="ghost" onPress={resetZoom} disabled={zoom.scale <= 1} /></View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8, justifyContent: 'center' }}>
            {SHORT.map((n, i) => (
              <Text key={n} style={{ color: dots[i] ? DOT_COLORS[i] : C.dim, fontSize: 13, fontWeight: '700' }}>{dots[i] ? '●' : '○'} {n}</Text>
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Button title="Clear dots" kind="ghost" onPress={() => setDots([null, null, null, null])} /></View>
            {view.uri !== photo.uri ? <View style={{ flex: 1 }}><Button title="Whole photo" kind="ghost" onPress={() => { setView(photo); setAuto(null); setDots([null, null, null, null]); resetZoom(); }} /></View> : null}
          </View>
        </Card>
      ) : null}

      {auto ? (() => {
        const r = analyzeFromMarks(auto, est);
        return (
          <Card style={{ borderColor: C.accentSoft }}>
            <H>Analyze</H>
            {r.score ? (
              <Text style={{ color: C.accent, fontSize: 26, fontWeight: '900' }}>{scoreText(r.score)}</Text>
            ) : null}
            <Text style={{ color: C.text, fontSize: 18, fontWeight: '800', marginTop: 6 }}>{spreadEstimateText(r)}</Text>
            <Text style={{ color: C.text, fontSize: 16, fontWeight: '700', marginTop: 4 }}>
              {pointsText(auto)} <Text style={{ color: C.dim, fontWeight: '400' }}>(AI count)</Text>
            </Text>
            {angled ? <Text style={{ color: C.warn, marginTop: 6, fontSize: 15 }}>The AI thinks the head is turned or the ears are down, so treat this as a low-confidence estimate. The too-close band is widened on angled photos.</Text> : null}
            <ScoreHelpLink />
            <Dim style={{ marginTop: 6 }}>
              Photo estimate, not a tape measurement. The dots were placed by AI — check each one and drag it if it's off; the numbers update as you move them.
            </Dim>
          </Card>
        );
      })() : null}

      {est ? (
        <Card style={{ borderColor: est.call === 'too_close' || angled ? C.warn : C.accent }}>
          <Text style={{ color: C.text, fontSize: 19, fontWeight: '800' }}>{est.text}</Text>
          <Dim style={{ marginTop: 6 }}>Rough visual aid only, not a measurement. If it is close, treat it as "Not sure".</Dim>
          <Button title={angled ? 'Use on Check (low-confidence estimate)' : 'Use on Check'} onPress={apply} />
        </Card>
      ) : null}

      <WeightCard />

      <Card>
        <H>Counting points</H>
        <Dim>{PACK.statewide.definitions.point}</Dim>
        <Dim style={{ marginTop: 6 }}>{PACK.statewide.definitions.unbranched}</Dim>
      </Card>
      <Disclaimer />
    </ScrollView>
  );
}

function WeightCard() {
  const [girth, setGirth] = useState('');
  const w = weightFromGirth(parseFloat(girth));
  return (
    <Card>
      <H>Weight estimator</H>
      <Dim>Wrap a tape around the chest just behind the front legs and enter the girth. Works for does and bucks. Northern-deer chart, so Texas deer may run a little lighter — treat it as a range.</Dim>
      <TextInput
        value={girth} onChangeText={setGirth} keyboardType="decimal-pad" placeholder="Chest girth (inches)"
        placeholderTextColor={C.dim}
        style={{ color: C.text, fontSize: 17, borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 12, marginTop: 10 }}
      />
      {w ? (
        <Text style={{ color: C.text, fontSize: 16, marginTop: 10, lineHeight: 23 }}>
          Live weight about <Text style={{ fontWeight: '800' }}>{w.liveLb} lb</Text> ({w.lowLb}–{w.highLb}){'\n'} Field dressed about {w.dressedLb} lb · boneless meat about {w.edibleLb} lb
        </Text>
      ) : girth ? <Dim style={{ marginTop: 8 }}>Enter a girth between 20 and 48 inches.</Dim> : null}
    </Card>
  );
}

function Line({ a, b, color, thickness = 3 }: { a: Pt; b: Pt; color: string; thickness?: number }) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  return (
    <View pointerEvents="none" style={{
      position: 'absolute', left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - thickness / 2, width: len, height: thickness,
      backgroundColor: color, transform: [{ rotate: `${ang}rad` }],
    }} />
  );
}
