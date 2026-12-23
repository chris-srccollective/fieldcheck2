// Command Post conditions: moon phase, wind compass, pressure trend and unit
// formatting. Pure math, no network — weather fetching lives in lib/weather.ts.

export interface MoonPhase {
  /** 0 = new, 0.25 = first quarter, 0.5 = full, 0.75 = last quarter. */
  phase: number;
  /** Days since the last new moon. */
  ageDays: number;
  /** Percent of the disc lit, 0-100. */
  illuminationPct: number;
  name: string;
  waxing: boolean;
  daysToFull: number;
  daysToNew: number;
}

const SYNODIC_DAYS = 29.530588853;
// A known new moon: 2000-01-06 18:14 UTC.
const KNOWN_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14);

const PHASE_NAMES = [
  'New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous',
  'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent',
];

export function moonPhase(date: Date): MoonPhase {
  const age = (((date.getTime() - KNOWN_NEW_MOON_MS) / 86400000) % SYNODIC_DAYS + SYNODIC_DAYS) % SYNODIC_DAYS;
  const phase = age / SYNODIC_DAYS;
  const illuminationPct = Math.round(((1 - Math.cos(2 * Math.PI * phase)) / 2) * 100);
  const name = PHASE_NAMES[Math.round(phase * 8) % 8];
  const half = SYNODIC_DAYS / 2;
  return {
    phase,
    ageDays: age,
    illuminationPct,
    name,
    waxing: phase < 0.5,
    daysToFull: age <= half ? half - age : SYNODIC_DAYS - age + half,
    daysToNew: SYNODIC_DAYS - age,
  };
}

const COMPASS_16 = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
];

/** 16-point compass label for a bearing in degrees (0 = north, clockwise). */
export function compassPoint(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  return COMPASS_16[Math.round(norm / 22.5) % 16];
}

export type PressureTrendKind = 'rising' | 'falling' | 'steady';

export interface PressureTrend {
  kind: PressureTrendKind;
  /** Change over the window, in inches of mercury (signed). */
  deltaInHg: number;
  /** Hours the delta spans. */
  hours: number;
}

export const HPA_TO_INHG = 0.029529983071445;

/**
 * Trend from an hourly pressure series (hPa). Compares the latest
 * reading at or before `nowMs` with the one closest to 3 hours earlier —
 * the window hunters watch. Under ~0.03 inHg of movement reads as steady.
 */
export function pressureTrend(
  hourly: { timeMs: number; pressureHpa: number }[],
  nowMs: number,
): PressureTrend | null {
  const pts = hourly.filter((p) => Number.isFinite(p.pressureHpa) && p.timeMs <= nowMs + 30 * 60000)
    .sort((a, b) => a.timeMs - b.timeMs);
  if (pts.length < 2) return null;
  const latest = pts[pts.length - 1];
  const target = latest.timeMs - 3 * 3600000;
  let earlier = pts[0];
  for (const p of pts) if (Math.abs(p.timeMs - target) < Math.abs(earlier.timeMs - target)) earlier = p;
  const hours = (latest.timeMs - earlier.timeMs) / 3600000;
  if (hours < 1) return null;
  const deltaInHg = (latest.pressureHpa - earlier.pressureHpa) * HPA_TO_INHG;
  const kind: PressureTrendKind = deltaInHg >= 0.03 ? 'rising' : deltaInHg <= -0.03 ? 'falling' : 'steady';
  return { kind, deltaInHg, hours };
}

export interface Conditions {
  tempF: number;
  humidityPct: number | null;
  weatherCode: number | null;
  /** Mean-sea-level pressure, hPa — the number hunters recognize (~29.9 inHg). */
  pressureHpa: number;
  windMph: number;
  /** Direction the wind blows FROM, degrees. */
  windDirDeg: number;
  gustMph: number | null;
  /** Local ISO strings at the location, e.g. 2026-12-22T07:24. */
  sunrise: string | null;
  sunset: string | null;
  hourlyPressure: { timeMs: number; pressureHpa: number }[];
}

/** WMO weather-code label (the codes Open-Meteo returns). */
export function weatherCodeLabel(code: number | null): string {
  if (code == null) return '—';
  if (code === 0) return 'Clear';
  if (code <= 2) return 'Mostly clear';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorm';
  return '—';
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Parses an Open-Meteo forecast response; null when the shape is unusable. */
export function parseOpenMeteo(json: unknown): Conditions | null {
  const root = json as Record<string, any> | null;
  const cur = root?.current;
  if (!cur) return null;
  const tempF = num(cur.temperature_2m);
  const pressureHpa = num(cur.pressure_msl);
  const windMph = num(cur.wind_speed_10m);
  const windDirDeg = num(cur.wind_direction_10m);
  if (tempF == null || pressureHpa == null || windMph == null || windDirDeg == null) return null;

  const hourlyPressure: Conditions['hourlyPressure'] = [];
  const times: unknown[] = root.hourly?.time ?? [];
  const pressures: unknown[] = root.hourly?.pressure_msl ?? [];
  for (let i = 0; i < Math.min(times.length, pressures.length); i++) {
    const t = typeof times[i] === 'string' ? Date.parse(times[i] as string) : NaN;
    const p = num(pressures[i]);
    if (Number.isFinite(t) && p != null) hourlyPressure.push({ timeMs: t, pressureHpa: p });
  }

  // Daily arrays may start yesterday (past_days=1); pick the row matching
  // the current observation's local date.
  const today = typeof cur.time === 'string' ? cur.time.slice(0, 10) : null;
  const days: unknown[] = root.daily?.time ?? [];
  const idx = today ? days.indexOf(today) : -1;
  const sunrise = idx >= 0 && typeof root.daily?.sunrise?.[idx] === 'string' ? root.daily.sunrise[idx] : null;
  const sunset = idx >= 0 && typeof root.daily?.sunset?.[idx] === 'string' ? root.daily.sunset[idx] : null;

  return {
    tempF,
    humidityPct: num(cur.relative_humidity_2m),
    weatherCode: num(cur.weather_code),
    pressureHpa,
    windMph,
    windDirDeg,
    gustMph: num(cur.wind_gusts_10m),
    sunrise,
    sunset,
    hourlyPressure,
  };
}

// ---------------- formatting (US hunter units) ----------------

export const fmtTempF = (f: number) => `${Math.round(f)}°F`;
export const fmtPressureInHg = (hpa: number) => `${(hpa * HPA_TO_INHG).toFixed(2)} inHg`;
export const fmtWind = (mph: number, dirDeg: number, gustMph?: number | null) =>
  `${compassPoint(dirDeg)} ${Math.round(mph)} mph${gustMph != null && gustMph >= mph + 5 ? `, gusts ${Math.round(gustMph)}` : ''}`;

export function fmtTrend(t: PressureTrend | null): string {
  if (!t) return 'trend —';
  const arrow = t.kind === 'rising' ? '▲' : t.kind === 'falling' ? '▼' : '→';
  const sign = t.deltaInHg > 0 ? '+' : '';
  return `${arrow} ${t.kind} (${sign}${t.deltaInHg.toFixed(2)} in ${Math.round(t.hours)}h)`;
}

/** "7:24 AM" from a local ISO string like 2026-12-22T07:24 (no timezone math). */
export function fmtLocalTime(iso: string | null): string {
  if (!iso) return '—';
  const m = /T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return '—';
  const h24 = Number(m[1]);
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${m[2]} ${suffix}`;
}

/** How old a cached reading is, for the stale/offline label. */
export function fmtAge(fetchedAtMs: number, nowMs: number): string {
  const mins = Math.max(0, Math.round((nowMs - fetchedAtMs) / 60000));
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  return `${Math.round(hrs / 24)} d ago`;
}

/** Validates manual coordinate entry; returns an error string or null. */
export function coordError(lat: number, lon: number): string | null {
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return 'Latitude must be between -90 and 90.';
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) return 'Longitude must be between -180 and 180.';
  return null;
}
