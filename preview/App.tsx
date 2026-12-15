// Web preview shell: phone-sized frame, header, and bottom tabs around the real screens.
import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Check from '../src/app/index';
import Estimate from '../src/app/estimate';
import Log from '../src/app/log';
import Rules from '../src/app/rules';
import Trailcam from '../src/app/trailcam';
import { C } from '../src/ui/theme';
import { setTab, useNav, type Tab } from './router-shim';

const TABS: { id: Tab; label: string; title: string; glyph: string }[] = [
  { id: 'index', label: 'Check', title: 'Field Check', glyph: '◎' },
  { id: 'estimate', label: 'Spread', title: 'Spread Aid', glyph: '⟷' },
  { id: 'trailcam', label: 'Trail Cam', title: 'Trail Cam', glyph: '▣' },
  { id: 'log', label: 'Log', title: 'Scouting & Harvest Log', glyph: '✎' },
  { id: 'rules', label: 'Rules', title: 'Rules & Sources', glyph: '§' },
];
const SCREENS: Record<Tab, React.ComponentType> = { index: Check, estimate: Estimate, trailcam: Trailcam, log: Log, rules: Rules };

export default function App() {
  // (the browser preview always uses the built-in rules)
  const { tab, n } = useNav();
  const Screen = SCREENS[tab];
  const t = TABS.find((x) => x.id === tab)!;
  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: '#050705', alignItems: 'center' }}>
        <View style={{ flex: 1, width: '100%', maxWidth: 480, backgroundColor: C.bg, borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.line }}>
          <View style={{ backgroundColor: '#2A1A08', paddingVertical: 6, paddingHorizontal: 12 }}>
            <Text style={{ color: C.accent, fontSize: 13, fontWeight: '700', textAlign: 'center' }}>
              Browser preview · GPS uses sample spots · data stays in this browser
            </Text>
          </View>
          <View style={{ paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.line }}>
            <Text style={{ color: C.text, fontSize: 20, fontWeight: '800' }}>{t.title}</Text>
          </View>
          <View style={{ flex: 1 }}>
            {/* key remounts the screen on every navigation, matching focus behaviour on the phone */}
            <Screen key={`${tab}-${n}`} />
          </View>
          <View style={{ flexDirection: 'row', borderTopWidth: 1, borderTopColor: C.line, backgroundColor: C.bg }}>
            {TABS.map((x) => {
              const on = x.id === tab;
              return (
                <Pressable key={x.id} onPress={() => setTab(x.id)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                  style={{ flex: 1, alignItems: 'center', paddingVertical: 10, minHeight: 56 }}>
                  <Text style={{ color: on ? C.accent : C.dim, fontSize: 20 }}>{x.glyph}</Text>
                  <Text style={{ color: on ? C.accent : C.dim, fontSize: 12, fontWeight: '700' }}>{x.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </SafeAreaProvider>
  );
}

