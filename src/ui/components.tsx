import React from 'react';
import { ImageBackground, Linking, Platform, Pressable, StyleSheet, Switch, Text, View, type ViewStyle } from 'react-native';
import { C, F, S } from './theme';
import { TOPO } from './brand';
import type { Evaluation, Finding } from '../engine/types';

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[st.card, style]}>{children}</View>;
}

/** A card with the faint topo-map texture and a warm edge, for the main thing on a screen. */
export function HeroCard({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return (
    <View style={[st.card, st.hero, style]}>
      <ImageBackground source={TOPO} resizeMode="cover" style={StyleSheet.absoluteFill} imageStyle={{ opacity: 0.9 }} />
      {children}
    </View>
  );
}

/** Section heading in the display face; `step` adds a numbered badge. */
export function H({ children, step }: { children: React.ReactNode; step?: number }) {
  return (
    <View style={st.hRow}>
      {step ? <View style={st.step}><Text style={st.stepText}>{step}</Text></View> : null}
      <Text style={st.h}>{typeof children === 'string' ? children.toUpperCase() : children}</Text>
    </View>
  );
}

export function Label({ children }: { children: React.ReactNode }) {
  return <Text style={st.label}>{children}</Text>;
}

export function Dim({ children, style }: { children: React.ReactNode; style?: object }) {
  return <Text style={[st.dim, style]}>{children}</Text>;
}

export function Button({ title, onPress, kind = 'primary', disabled }: {
  title: string; onPress: () => void; kind?: 'primary' | 'ghost' | 'danger'; disabled?: boolean;
}) {
  const bg = kind === 'primary' ? C.accent : 'transparent';
  const fg = kind === 'primary' ? C.accentText : kind === 'danger' ? C.block : C.text;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [st.btn, kind === 'primary' && !disabled && st.btnGlow, { transform: [{ scale: pressed ? 0.98 : 1 }], backgroundColor: bg, borderColor: kind === 'primary' ? C.accent : C.line, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Text style={[st.btnText, { color: fg }]}>{title}</Text>
    </Pressable>
  );
}

/** Opens an outside page. On web it is a real link, since scripted window.open is often blocked. */
export function LinkButton({ title, url }: { title: string; url: string }) {
  if (Platform.OS === 'web') {
    const webProps = { href: url, hrefAttrs: { target: '_blank', rel: 'noopener' } } as object;
    return (
      <View style={[st.btn, { borderColor: C.line }]}>
        <Text {...webProps} style={[st.btnText, { color: C.text }]}>{title} ↗</Text>
      </View>
    );
  }
  return <Button title={title} kind="ghost" onPress={() => Linking.openURL(url)} />;
}

export function Chips<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]; value: T | undefined; onChange: (v: T) => void;
}) {
  return (
    <View style={st.chips}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={[st.chip, on && { backgroundColor: C.accent, borderColor: C.accent }]}
          >
            <Text style={[st.chipText, on && { color: C.accentText }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ToggleRow({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <View style={st.toggle}>
      <View style={{ flex: 1 }}>
        <Text style={st.toggleText}>{label}</Text>
        {hint ? <Dim>{hint}</Dim> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: C.accent, false: C.line }} thumbColor={C.text} />
    </View>
  );
}

const VERDICT_STYLE = {
  no_conflict: { fg: C.ok, bg: C.okBg, icon: '✓' },
  conflict: { fg: C.block, bg: C.blockBg, icon: '✕' },
  uncertain: { fg: C.warn, bg: C.warnBg, icon: '?' },
  no_data: { fg: C.none, bg: C.noneBg, icon: '–' },
} as const;

const FINDING_STYLE: Record<Finding['level'], { fg: string; icon: string }> = {
  ok: { fg: C.ok, icon: '✓' },
  block: { fg: C.block, icon: '✕' },
  warn: { fg: C.warn, icon: '!' },
  info: { fg: C.info, icon: 'i' },
};

export function VerdictCard({ ev }: { ev: Evaluation }) {
  const v = VERDICT_STYLE[ev.verdict];
  return (
    <View style={[st.card, st.verdictCard, { backgroundColor: v.bg, borderColor: v.fg, shadowColor: v.fg }]} accessibilityLiveRegion="polite">
      <View style={[st.verdictStripe, { backgroundColor: v.fg }]} />
      <Text style={[st.verdictKicker, { color: v.fg }]}>RESULT</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={[st.badge, { backgroundColor: v.fg }]}><Text style={[st.badgeText, { color: v.bg }]}>{v.icon}</Text></View>
        <Text style={[st.verdict, { color: v.fg }]}>{ev.headline}</Text>
      </View>
      <View style={{ marginTop: 12, gap: 8 }}>
        {ev.findings.map((f, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
            <Text style={[st.fIcon, { color: FINDING_STYLE[f.level].fg }]}>{FINDING_STYLE[f.level].icon}</Text>
            <View style={{ flex: 1 }}>
              <Text style={st.fText}>{f.text}</Text>
              {f.cite ? <Text style={st.cite}>{f.cite}</Text> : null}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

export const Disclaimer = () => (
  <Text style={st.disclaimer}>
    Decision support only. Brushline is not affiliated with or endorsed by TPWD, does not issue legal rulings, and does not
    change your responsibility under the law. Verify current regulations and positively identify your target before you shoot.
  </Text>
);

const st = StyleSheet.create({
  card: {
    backgroundColor: C.card, borderRadius: S.r, padding: S.pad, borderWidth: 1, borderColor: C.line, borderTopColor: C.cardEdge,
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 3,
  },
  hero: { overflow: 'hidden', borderColor: C.accentSoft, borderTopColor: '#5A3414' },
  hRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  h: { color: C.text, fontSize: 22, fontFamily: F.display, fontWeight: '400', letterSpacing: 0.6, lineHeight: 28 },
  step: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  stepText: { color: C.accentText, fontSize: 15, fontWeight: '900' },
  btnGlow: { shadowColor: C.accent, shadowOpacity: 0.45, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 4 },
  verdictCard: { borderWidth: 1.5, paddingLeft: S.pad + 6, overflow: 'hidden', shadowOpacity: 0.35, shadowRadius: 16 },
  verdictStripe: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 6 },
  verdictKicker: { fontSize: 12, fontWeight: '900', letterSpacing: 2, marginBottom: 8 },
  label: { color: C.dim, fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 14, marginBottom: 8 },
  dim: { color: C.dim, fontSize: 14, lineHeight: 20 },
  btn: { minHeight: S.tap, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, marginTop: 10 },
  btnText: { fontSize: 17, fontWeight: '800' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1.5, borderColor: C.line, justifyContent: 'center', backgroundColor: C.cardHi },
  chipText: { color: C.text, fontSize: 16, fontWeight: '700' },
  toggle: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, gap: 12 },
  toggleText: { color: C.text, fontSize: 16, fontWeight: '600' },
  badge: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 26, fontWeight: '900' },
  verdict: { flex: 1, fontSize: 26, fontFamily: F.display, fontWeight: '400', letterSpacing: 0.4, lineHeight: 32 },
  fIcon: { width: 16, fontSize: 16, fontWeight: '900', textAlign: 'center', lineHeight: 22 },
  fText: { color: C.text, fontSize: 16, lineHeight: 22 },
  cite: { color: C.dim, fontSize: 13, lineHeight: 18, marginTop: 2, fontStyle: 'italic' },
  disclaimer: { color: C.dim, fontSize: 12, lineHeight: 17, marginTop: 18, textAlign: 'center' },
});
