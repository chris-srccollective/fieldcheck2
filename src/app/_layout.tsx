import { Tabs } from 'expo-router/js-tabs';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, F } from '../ui/theme';
import { HeaderLogo, TabIcon, useBrandFonts, type TabIconName } from '../ui/brand';
import * as Linking from 'expo-linking';
import { checkForPackUpdate, loadCachedPack } from '../lib/packStore';
import { completeAuthFromUrl, isAuthCallbackUrl } from '../lib/groups';

// Command Post is the home screen (Rob's ask): first tab and first thing seen.
export const unstable_settings = { initialRouteName: 'command' };

loadCachedPack();
SplashScreen.preventAutoHideAsync().catch(() => {});

const icon = (name: TabIconName) => ({ color, focused }: { color?: unknown; focused?: boolean }) => (
  <TabIcon name={name} color={String(color ?? C.dim)} focused={focused} />
);

export default function Layout() {
  const fontsReady = useBrandFonts();
  // Leave room for the phone's own navigation or gesture bar (Android draws edge to edge).
  const bottom = useSafeAreaInsets().bottom;
  useEffect(() => { checkForPackUpdate(); }, []);
  // Magic-link / OAuth redirects can arrive while the app is already open
  // (not just as the launch URL the auth-callback route sees). Complete the
  // session here too; completeAuthFromUrl dedupes single-use PKCE codes.
  useEffect(() => {
    const handle = (url: string | null) => {
      if (url && isAuthCallbackUrl(url)) {
        completeAuthFromUrl(url).catch(() => { /* route screen shows the error */ });
      }
    };
    void Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener('url', (e) => handle(e.url));
    return () => sub.remove();
  }, []);
  useEffect(() => { if (fontsReady) SplashScreen.hideAsync().catch(() => {}); }, [fontsReady]);
  if (!fontsReady) return null;
  return (
    <>
      <StatusBar style="light" />
      <Tabs
        screenOptions={{
          headerStyle: { backgroundColor: C.bg },
          headerShadowVisible: false,
          headerTintColor: C.text,
          headerTitleStyle: { fontFamily: F.display, fontWeight: '400', fontSize: 24, letterSpacing: 0.6 },
          tabBarStyle: { backgroundColor: '#0A0D0B', borderTopColor: C.line, height: 62 + bottom, paddingTop: 6, paddingBottom: bottom + 4 },
          tabBarActiveTintColor: C.accent,
          tabBarInactiveTintColor: C.dim,
          tabBarLabelStyle: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
          sceneStyle: { backgroundColor: C.bg },
        }}
      >
        <Tabs.Screen name="command" options={{ title: 'COMMAND POST', headerTitle: () => <HeaderLogo />, tabBarLabel: 'Command', tabBarIcon: icon('command') }} />
        <Tabs.Screen name="index" options={{ title: 'Brushline', tabBarLabel: 'Check', tabBarIcon: icon('index') }} />
        <Tabs.Screen name="estimate" options={{ title: 'SPREAD AID', tabBarLabel: 'Spread', tabBarIcon: icon('estimate') }} />
        <Tabs.Screen name="trailcam" options={{ title: 'TRAIL CAM', tabBarLabel: 'Trail Cam', tabBarIcon: icon('trailcam') }} />
        <Tabs.Screen name="log" options={{ title: 'SCOUTING & HARVEST', tabBarLabel: 'Log', tabBarIcon: icon('log') }} />
        <Tabs.Screen name="groups" options={{ title: 'GROUPS', tabBarLabel: 'Groups', tabBarIcon: icon('groups') }} />
        <Tabs.Screen name="rules" options={{ title: 'RULES & SOURCES', tabBarLabel: 'Rules', tabBarIcon: icon('rules') }} />
        <Tabs.Screen name="group/[id]" options={{ title: 'GROUP', href: null }} />
        <Tabs.Screen name="auth-callback" options={{ title: 'SIGN IN', href: null }} />
        <Tabs.Screen name="faq" options={{ title: 'HOW SCORING WORKS', href: null }} />
      </Tabs>
    </>
  );
}
