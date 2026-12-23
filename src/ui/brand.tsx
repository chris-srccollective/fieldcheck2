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

export type TabIconName = keyof typeof TAB_ICONS | 'command';

/** Command Post compass, drawn in code — no binary asset to upload. */
function CompassIcon({ color }: { color: string }) {
  return (
    <View style={{ width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: color, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ transform: [{ rotate: '45deg' }], alignItems: 'center' }}>
        <View style={{
          width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderBottomWidth: 9,
          borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: color,
        }} />
        <View style={{
          width: 0, height: 0, borderLeftWidth: 4, borderRightWidth: 4, borderTopWidth: 9,
          borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: color, opacity: 0.45,
        }} />
      </View>
    </View>
  );
}

export function TabIcon({ name, color, focused }: { name: TabIconName; color: string; focused?: boolean }) {
  return (
    <View style={{ alignItems: 'center' }}>
      {name === 'command'
        ? <CompassIcon color={color} />
        : <Image source={TAB_ICONS[name]} style={{ width: 24, height: 24, tintColor: color }} />}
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
