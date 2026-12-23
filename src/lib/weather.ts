// Current conditions from Open-Meteo (free, no API key). The only thing that
// leaves the phone is the coordinate pair in the weather request itself;
// saved properties and the cache stay on-device in SQLite.
import { parseOpenMeteo, type Conditions } from '../engine/conditions';
import { getKv, setKv } from '../db/store';

export interface ConditionsResult {
  conditions: Conditions;
  fetchedAt: number;
  /** True when this came from cache because the fetch failed or was skipped. */
  fromCache: boolean;
}

const TTL_MS = 30 * 60000;
const cacheKey = (lat: number, lon: number) => `wx:${lat.toFixed(3)},${lon.toFixed(3)}`;

function readCache(lat: number, lon: number): ConditionsResult | null {
  try {
    const raw = getKv(cacheKey(lat, lon));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { fetchedAt: number; conditions: Conditions };
    if (!parsed.conditions || typeof parsed.fetchedAt !== 'number') return null;
    return { conditions: parsed.conditions, fetchedAt: parsed.fetchedAt, fromCache: true };
  } catch {
    return null;
  }
}

/** Last cached reading without touching the network (instant first paint). */
export function cachedConditions(lat: number, lon: number): ConditionsResult | null {
  return readCache(lat, lon);
}

export async function fetchConditions(
  lat: number,
  lon: number,
  opts: { force?: boolean } = {},
): Promise<ConditionsResult> {
  const cached = readCache(lat, lon);
  if (cached && !opts.force && Date.now() - cached.fetchedAt < TTL_MS) return cached;
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    '&current=temperature_2m,relative_humidity_2m,weather_code,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m' +
    '&hourly=pressure_msl&daily=sunrise,sunset' +
    '&temperature_unit=fahrenheit&wind_speed_unit=mph&timezone=auto&past_days=1&forecast_days=2';
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Weather service returned ${res.status}.`);
    const conditions = parseOpenMeteo(await res.json());
    if (!conditions) throw new Error('Weather service sent something unreadable.');
    const fetchedAt = Date.now();
    try { setKv(cacheKey(lat, lon), JSON.stringify({ fetchedAt, conditions })); } catch { /* cache is best-effort */ }
    return { conditions, fetchedAt, fromCache: false };
  } catch (e) {
    // Offline at the lease is the normal case, not an error state: serve the
    // last reading and let the UI label how old it is.
    if (cached) return cached;
    throw e instanceof Error ? e : new Error('Could not load conditions.');
  }
}
