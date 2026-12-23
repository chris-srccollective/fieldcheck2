import React, { useEffect, useRef, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { buildMapHtml, parsePinMessage } from '../engine/geocode';
import { C } from './theme';

// react-native-webview's prop types collapse to `never` against this RN
// version's JSX types; the runtime component is fine, so type it loosely.
const WV = WebView as React.ComponentType<Record<string, unknown>>;

/**
 * Interactive satellite/streets map for dropping a lease pin (Leaflet in a
 * WebView; no Google Maps key). Tap the map or drag the pin; every move
 * reports coordinates up. When `center` changes from outside (search result
 * picked, GPS fix), the map recenters without remounting.
 */
export function MapPinPicker({
  center, zoom = 15, height = 300, onPin,
}: {
  center: { lat: number; lon: number };
  zoom?: number;
  height?: number;
  onPin: (lat: number, lon: number) => void;
}) {
  const webRef = useRef<{ injectJavaScript: (js: string) => void } | null>(null);
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  // The HTML is built once from the first center; later centers are pushed
  // in via setPin so the user's pan/zoom isn't reset on every pin move.
  const [initial] = useState({ center, zoom });
  const lastSent = useRef<string>('');

  useEffect(() => {
    const key = `${center.lat.toFixed(5)},${center.lon.toFixed(5)}`;
    if (key === lastSent.current) return; // echo of our own pin move
    lastSent.current = key;
    const js = `window.setPin && window.setPin(${center.lat}, ${center.lon}, ${zoom}); true;`;
    if (Platform.OS === 'web') {
      const win = frameRef.current?.contentWindow as (Window & { setPin?: (a: number, b: number, z: number) => void }) | null;
      win?.setPin?.(center.lat, center.lon, zoom);
    } else {
      webRef.current?.injectJavaScript(js);
    }
  }, [center, zoom]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handler = (e: MessageEvent) => {
      if (typeof e.data !== 'string') return;
      const pin = parsePinMessage(e.data);
      if (pin) {
        lastSent.current = `${pin.lat.toFixed(5)},${pin.lon.toFixed(5)}`;
        onPin(pin.lat, pin.lon);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [onPin]);

  const [html] = useState(() => buildMapHtml(initial.center, initial.zoom));

  return (
    <View>
      <View style={{
        height, borderRadius: 12, overflow: 'hidden',
        borderWidth: 1, borderColor: C.line, backgroundColor: C.cardHi,
      }}>
        {Platform.OS === 'web'
          ? React.createElement('iframe', {
              ref: frameRef,
              srcDoc: html,
              style: { border: 0, width: '100%', height: '100%' },
              title: 'Lease pin map',
            })
          : (
            <WV
              ref={webRef}
              source={{ html }}
              style={{ flex: 1, backgroundColor: C.cardHi }}
              javaScriptEnabled
              domStorageEnabled
              // The map needs its own pan/zoom gestures inside the scroll view.
              nestedScrollEnabled
              onMessage={(e: { nativeEvent: { data: string } }) => {
                const pin = parsePinMessage(e.nativeEvent.data);
                if (pin) {
                  lastSent.current = `${pin.lat.toFixed(5)},${pin.lon.toFixed(5)}`;
                  onPin(pin.lat, pin.lon);
                }
              }}
            />
          )}
      </View>
      <Text style={{ color: C.dim, fontSize: 12, marginTop: 6 }}>
        Tap the map or drag the pin. Satellite: Esri, Maxar, Earthstar Geographics ·
        Streets: © OpenStreetMap contributors
      </Text>
    </View>
  );
}
