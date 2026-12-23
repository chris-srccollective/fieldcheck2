// Pure parsing/formatting for address & place search results. Two free,
// no-key sources: OpenStreetMap Nominatim (real street addresses) and
// Open-Meteo geocoding (town/place names only — verified 2026-12-22 that it
// returns nothing for a street address). Network calls live in lib/geocode.

export interface GeoResult {
  /** Short name, e.g. "10960 East Crystal Falls Parkway" or "Leander". */
  label: string;
  /** Longer context line, e.g. "Leander, Williamson County, Texas 78641". */
  detail: string;
  lat: number;
  lon: number;
  source: 'osm' | 'open-meteo';
}

function validLatLon(lat: unknown, lon: unknown): lat is number {
  return (
    typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
    typeof lon === 'number' && Number.isFinite(lon) && lon >= -180 && lon <= 180
  );
}

/** Parse Nominatim /search?format=jsonv2 output. Unknown shapes -> []. */
export function parseNominatim(json: unknown): GeoResult[] {
  if (!Array.isArray(json)) return [];
  const out: GeoResult[] = [];
  for (const row of json) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const lat = Number(r.lat);
    const lon = Number(r.lon);
    if (!validLatLon(lat, lon)) continue;
    const display = typeof r.display_name === 'string' ? r.display_name : '';
    const name = typeof r.name === 'string' && r.name ? r.name : '';
    const parts = display.split(',').map((s) => s.trim()).filter(Boolean);
    // display_name starts with the most specific bit (house number, building,
    // road). Label = name if present, else first two parts joined when the
    // first is just a house number.
    let label = name;
    if (!label && parts.length) {
      label = /^\d+$/.test(parts[0]) && parts[1] ? `${parts[0]} ${parts[1]}` : parts[0];
    }
    if (!label) continue;
    const detailParts = parts.filter((p) => p !== label && !label.includes(p));
    out.push({
      label,
      detail: detailParts.slice(0, 4).join(', '),
      lat,
      lon,
      source: 'osm',
    });
  }
  return out;
}

/** Parse Open-Meteo geocoding /v1/search output. Unknown shapes -> []. */
export function parseOpenMeteoGeo(json: unknown): GeoResult[] {
  if (!json || typeof json !== 'object') return [];
  const results = (json as Record<string, unknown>).results;
  if (!Array.isArray(results)) return [];
  const out: GeoResult[] = [];
  for (const row of results) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const lat = Number(r.latitude);
    const lon = Number(r.longitude);
    if (!validLatLon(lat, lon)) continue;
    const name = typeof r.name === 'string' ? r.name : '';
    if (!name) continue;
    const detail = [r.admin2, r.admin1, r.country]
      .filter((v): v is string => typeof v === 'string' && v.length > 0)
      .join(', ');
    out.push({ label: name, detail, lat, lon, source: 'open-meteo' });
  }
  return out;
}

/** Drop near-duplicates (same spot within ~100 m, e.g. buildings at one address). */
export function dedupeResults(results: GeoResult[]): GeoResult[] {
  const kept: GeoResult[] = [];
  for (const r of results) {
    const dup = kept.some(
      (k) => Math.abs(k.lat - r.lat) < 0.001 && Math.abs(k.lon - r.lon) < 0.001,
    );
    if (!dup) kept.push(r);
  }
  return kept;
}

export function fmtCoords(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(5)}° ${ns}, ${Math.abs(lon).toFixed(5)}° ${ew}`;
}

/**
 * Leaflet map page for the pin picker (loaded in a WebView / iframe).
 * Satellite (Esri World Imagery) is the default layer — hunters read brush
 * and terrain — with OpenStreetMap streets as the toggle. Both are free
 * with attribution, which is shown on the map and under it in the app.
 * Pin moves post {type:'pin', lat, lon} back to React Native.
 */
export function buildMapHtml(center: { lat: number; lon: number }, zoom: number): string {
  const lat = center.lat.toFixed(6);
  const lon = center.lon.toFixed(6);
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css">
<style>
  html,body,#map{height:100%;margin:0;padding:0;background:#0E120F}
  .leaflet-container{font-family:-apple-system,Roboto,sans-serif}
  .pin{font-size:34px;line-height:1;text-align:center;filter:drop-shadow(0 2px 3px rgba(0,0,0,.6))}
</style></head><body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
  var map = L.map('map', { zoomControl: true }).setView([${lat}, ${lon}], ${zoom});
  var satellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Esri, Maxar, Earthstar Geographics, and the GIS User Community'
  });
  var streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  });
  satellite.addTo(map);
  L.control.layers({ 'Satellite': satellite, 'Streets': streets }, null, { position: 'topright' }).addTo(map);
  var icon = L.divIcon({ className: '', html: '<div class="pin">\\u{1F4CD}</div>', iconSize: [34, 34], iconAnchor: [17, 32] });
  var marker = L.marker([${lat}, ${lon}], { draggable: true, icon: icon }).addTo(map);
  function send() {
    var p = marker.getLatLng();
    var msg = JSON.stringify({ type: 'pin', lat: p.lat, lon: p.lng });
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(msg);
    else if (window.parent) window.parent.postMessage(msg, '*');
  }
  marker.on('dragend', send);
  map.on('click', function (e) { marker.setLatLng(e.latlng); send(); });
  window.setPin = function (la, lo, z) {
    marker.setLatLng([la, lo]);
    map.setView([la, lo], z || Math.max(map.getZoom(), 15));
  };
  send();
</script></body></html>`;
}

/** Parse a pin message coming back from the map WebView. */
export function parsePinMessage(data: string): { lat: number; lon: number } | null {
  try {
    const parsed = JSON.parse(data) as { type?: unknown; lat?: unknown; lon?: unknown };
    if (parsed.type !== 'pin') return null;
    const lat = Number(parsed.lat);
    const lon = Number(parsed.lon);
    if (!validLatLon(lat, lon)) return null;
    return { lat, lon };
  } catch {
    return null;
  }
}
