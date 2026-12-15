import { Tabs } from 'expo-router/js-tabs';
import { StatusBar } from 'expo-status-bar';
import { Text } from 'react-native';
import { useEffect } from 'react';
import { C } from '../ui/theme';
import { checkForPackUpdate, loadCachedPack } from '../lib/packStore';

loadCachedPack();

const icon = (glyph: string) => ({ color }: { color?: unknown }) => <Text style={{ color: String(color ?? ''), fontSize: 20 }}>{glyph}</Text>;

export default function Layout() {
  useEffect(() => { checkForPackUpdate(); }, []);
  return (
    <>
      <StatusBar style="light" />
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: C.bg },
          headerTintColor: C.text,
          headerTitleStyle: { fontWeight: '800' },
          tabBarStyle: { backgroundColor: C.bg, borderTopColor: C.line },
          tabBarActiveTintColor: C.accent,
          tabBarInactiveTintColor: C.dim,
          tabBarLabelStyle: { fontSize: 12, fontWeight: '700' },
          sceneStyle: { backgroundColor: C.bg },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Field Check', tabBarLabel: 'Check', tabBarIcon: icon('◎') }} />
        <Tabs.Screen name="estimate" options={{ title: 'Spread Aid', tabBarLabel: 'Spread', tabBarIcon: icon('⟷') }} />
        <Tabs.Screen name="trailcam" options={{ title: 'Trail Cam', tabBarLabel: 'Trail Cam', tabBarIcon: icon('▣') }} />
        <Tabs.Screen name="log" options={{ title: 'Scouting & Harvest Log', tabBarLabel: 'Log', tabBarIcon: icon('✎') }} />
        <Tabs.Screen name="rules" options={{ title: 'Rules & Sources', tabBarLabel: 'Rules', tabBarIcon: icon('§') }} />
      </Tabs>
    </>
  );
}
