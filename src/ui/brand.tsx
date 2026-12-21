// Brand pieces shared by the app and the browser preview: logo, tab icons and the display font.
import React from 'react';
import { Image, View } from 'react-native';
import { useFonts } from 'expo-font';

export const TAB_ICONS = {
  index: require('../../assets/ui/tab-check.png'),
  estimate: require('../../assets/ui/tab-spread.png'),
  trailcam: require('../../assets/ui/tab-cam.png'),
  log: require('../../assets/ui/tab-log.png'),
  groups: require('../../assets/ui/tab-log.png'),
  rules: require('../../assets/ui/tab-rules.png'),
} as const;

export const TOPO = require('../../assets/ui/topo.png');
const LOGO = require('../../assets/ui/header-logo.png');
const LOGO_RATIO = 388 / 70;

export function TabIcon({ name, color, focused }: { name: keyof typeof TAB_ICONS; color: string; focused?: boolean }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Image source={TAB_ICONS[name]} style={{ width: 24, height: 24, tintColor: color }} />
      <View style={{ width: focused ? 18 : 0, height: 3, borderRadius: 2, backgroundColor: color, marginTop: 3 }} />
    </View>
  );
}

export function HeaderLogo({ height = 26 }: { height?: number }) {
  return <Image source={LOGO} accessibilityLabel="Brushline" style={{ height, width: height * LOGO_RATIO }} resizeMode="contain" />;
}

/** Loads the Anton display font. Text falls back to the system font until (or if) it loads. */
export function useBrandFonts(): boolean {
  const [loaded, error] = useFonts({ Anton: require('../../assets/fonts/Anton-Regular.ttf') });
  return loaded || !!error;
}
