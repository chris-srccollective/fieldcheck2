// Address / place search for Command Post leases. Free, no API key.
//
// Primary: OpenStreetMap Nominatim — the only one of the two that resolves
// real street addresses (verified live 2026-12-22). Its usage policy asks
// for identification, no bulk use, and no per-keystroke autocomplete, so the
// UI searches on an explicit tap and we identify the app in headers.
// Fallback: Open-Meteo geocoding (town/place names only) when Nominatim
// finds nothing, e.g. a small town name with no street address.
//
// Privacy: the typed search text goes to the lookup service. The saved pin
// itself stays on-device in SQLite, same as before.
import {
  dedupeResults, parseNominatim, parseOpenMeteoGeo, type GeoResult,
} from '../engine/geocode';

const HEADERS = {
  Accept: 'application/json',
  // Nominatim policy: identify the application. React Native may override
  // User-Agent on some platforms; Referer is the other accepted identifier.
  'User-Agent': 'Brushline/0.9 (com.srccollective.fieldcheck)',
  Referer: 'https://brushline.app/',
};

async function searchNominatim(query: string): Promise<GeoResult[]> {
  const url =
    'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6' +
    '&countrycodes=us&accept-language=en&q=' +
    encodeURIComponent(query);
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`Address lookup returned ${res.status}.`);
  return parseNominatim(await res.json());
}

async function searchOpenMeteo(query: string): Promise<GeoResult[]> {
  // Open-Meteo matches place names, so try the part before the first comma
  // ("Leander, TX" -> "Leander") when the full string finds nothing.
  const attempts = [query, query.split(',')[0].trim()].filter(
    (v, i, a) => v.length >= 2 && a.indexOf(v) === i,
  );
  for (const name of attempts) {
    const url =
      'https://geocoding-api.open-meteo.com/v1/search?count=5&language=en&format=json&name=' +
      encodeURIComponent(name);
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) continue;
    const results = parseOpenMeteoGeo(await res.json());
    if (results.length) return results;
  }
  return [];
}

export async function searchPlaces(query: string): Promise<GeoResult[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  let results: GeoResult[] = [];
  try {
    results = await searchNominatim(q);
  } catch {
    results = [];
  }
  if (!results.length) {
    try {
      results = await searchOpenMeteo(q);
    } catch {
      results = [];
    }
  }
  return dedupeResults(results).slice(0, 6);
}
