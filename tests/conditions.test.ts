/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compassPoint, coordError, fmtAge, fmtLocalTime, fmtPressureInHg, fmtTempF, fmtTrend, fmtWind,
  moonPhase, parseOpenMeteo, pressureTrend, weatherCodeLabel,
} from '../src/engine/conditions.ts';

test('moon phase: known new and full moons', () => {
  const newMoon = moonPhase(new Date(Date.UTC(2000, 0, 6, 18, 14)));
  assert.equal(newMoon.name, 'New moon');
  assert.ok(newMoon.illuminationPct <= 1, String(newMoon.illuminationPct));
  assert.ok(Math.abs(newMoon.daysToFull - 14.77) < 0.1);

  // Total lunar eclipse 2000-01-21: full moon.
  const full = moonPhase(new Date(Date.UTC(2000, 0, 21, 4, 40)));
  assert.equal(full.name, 'Full moon');
  assert.ok(full.illuminationPct >= 99, String(full.illuminationPct));
  assert.ok(full.daysToFull < 1 || full.daysToNew < 15);

  // Solar eclipse 2024-04-08: new moon again, decades later.
  const eclipse = moonPhase(new Date(Date.UTC(2024, 3, 8, 18, 17)));
  assert.equal(eclipse.name, 'New moon');
  assert.ok(eclipse.illuminationPct <= 2, String(eclipse.illuminationPct));
});

test('moon phase: quarters and waning', () => {
  const firstQ = moonPhase(new Date(Date.UTC(2000, 0, 14, 2, 0))); // ~7.4 d after new
  assert.equal(firstQ.name, 'First quarter');
  assert.ok(Math.abs(firstQ.illuminationPct - 50) <= 3, String(firstQ.illuminationPct));
  const waning = moonPhase(new Date(Date.UTC(2000, 0, 28, 12, 0)));
  assert.equal(waning.waxing, false);
  assert.ok(waning.daysToNew < waning.daysToFull);
});

test('compass points, including wrap and negatives', () => {
  assert.equal(compassPoint(0), 'N');
  assert.equal(compassPoint(45), 'NE');
  assert.equal(compassPoint(90), 'E');
  assert.equal(compassPoint(180), 'S');
  assert.equal(compassPoint(270), 'W');
  assert.equal(compassPoint(315), 'NW');
  assert.equal(compassPoint(360), 'N');
  assert.equal(compassPoint(-45), 'NW');
  assert.equal(compassPoint(11), 'N');
  assert.equal(compassPoint(12), 'NNE');
});

test('pressure trend over 3 hours', () => {
  const t0 = Date.UTC(2026, 11, 22, 12, 0);
  const series = (vals: number[]) => vals.map((p, i) => ({ timeMs: t0 + i * 3600000, pressureHpa: p }));
  const rising = pressureTrend(series([1010, 1010.5, 1011, 1012]), t0 + 3 * 3600000)!;
  assert.equal(rising.kind, 'rising');
  assert.ok(Math.abs(rising.deltaInHg - 2 * 0.02953) < 0.001);
  assert.equal(rising.hours, 3);

  const falling = pressureTrend(series([1015, 1014, 1013, 1012]), t0 + 3 * 3600000)!;
  assert.equal(falling.kind, 'falling');

  const steady = pressureTrend(series([1013, 1013.1, 1013.2, 1013.3]), t0 + 3 * 3600000)!;
  assert.equal(steady.kind, 'steady');

  assert.equal(pressureTrend([], t0), null);
  assert.equal(pressureTrend(series([1013]), t0), null);
});

test('formatting in US hunter units', () => {
  assert.equal(fmtTempF(54.6), '55°F');
  assert.equal(fmtPressureInHg(1013.25), '29.92 inHg');
  assert.equal(fmtWind(8.4, 315), 'NW 8 mph');
  assert.equal(fmtWind(8, 315, 20), 'NW 8 mph, gusts 20');
  assert.equal(fmtWind(8, 315, 10), 'NW 8 mph');
  assert.equal(fmtLocalTime('2026-12-22T07:24'), '7:24 AM');
  assert.equal(fmtLocalTime('2026-12-22T17:31'), '5:31 PM');
  assert.equal(fmtLocalTime('2026-12-22T00:05'), '12:05 AM');
  assert.equal(fmtLocalTime(null), '—');
  assert.equal(fmtTrend({ kind: 'falling', deltaInHg: -0.06, hours: 3 }), '▼ falling (-0.06 in 3h)');
  assert.equal(fmtTrend(null), 'trend —');
  assert.equal(fmtAge(1000000, 1000000 + 30 * 60000), '30 min ago');
  assert.equal(fmtAge(1000000, 1000000 + 3 * 3600000), '3 hr ago');
});

test('weather code labels', () => {
  assert.equal(weatherCodeLabel(0), 'Clear');
  assert.equal(weatherCodeLabel(3), 'Overcast');
  assert.equal(weatherCodeLabel(61), 'Rain');
  assert.equal(weatherCodeLabel(95), 'Thunderstorm');
  assert.equal(weatherCodeLabel(null), '—');
});

test('parseOpenMeteo picks today sunrise/sunset when past_days included', () => {
  const parsed = parseOpenMeteo({
    current: {
      time: '2026-12-22T18:30', temperature_2m: 54.2, relative_humidity_2m: 61,
      weather_code: 2, pressure_msl: 1016.4, wind_speed_10m: 7.8,
      wind_direction_10m: 320, wind_gusts_10m: 15.1,
    },
    hourly: {
      time: ['2026-12-22T15:00', '2026-12-22T16:00', '2026-12-22T17:00', '2026-12-22T18:00'],
      pressure_msl: [1015.0, 1015.5, 1016.0, 1016.4],
    },
    daily: {
      time: ['2026-12-21', '2026-12-22', '2026-12-23'],
      sunrise: ['2026-12-21T07:23', '2026-12-22T07:24', '2026-12-23T07:24'],
      sunset: ['2026-12-21T17:30', '2026-12-22T17:31', '2026-12-23T17:31'],
    },
  })!;
  assert.equal(parsed.tempF, 54.2);
  assert.equal(parsed.sunrise, '2026-12-22T07:24');
  assert.equal(parsed.sunset, '2026-12-22T17:31');
  assert.equal(parsed.hourlyPressure.length, 4);
  assert.equal(parseOpenMeteo(null), null);
  assert.equal(parseOpenMeteo({ current: { temperature_2m: 50 } }), null);
});

test('coordinate validation', () => {
  assert.equal(coordError(30.578, -97.853), null);
  assert.ok(coordError(91, 0));
  assert.ok(coordError(0, -181));
  assert.ok(coordError(NaN, 0));
});
