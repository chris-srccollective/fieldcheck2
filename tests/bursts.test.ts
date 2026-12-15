/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exifTime, groupBursts } from '../src/engine/bursts.ts';

test('EXIF time parsing', () => {
  assert.equal(exifTime({ DateTimeOriginal: '2026:11:14 06:32:10' }), new Date(2026, 10, 14, 6, 32, 10).getTime());
  assert.equal(exifTime({ DateTime: '2026-11-14 06:32:10' }), new Date(2026, 10, 14, 6, 32, 10).getTime());
  assert.equal(exifTime({ DateTimeOriginal: '0000:00:00 00:00:00' }), null);
  assert.equal(exifTime(null), null);
});

test('bursts: shots within 15 s group, gaps split, untimed stay alone', () => {
  const t = (s: number) => 1_800_000_000_000 + s * 1000;
  const g = groupBursts([
    { id: 1, takenAt: t(0) }, { id: 2, takenAt: t(2) }, { id: 3, takenAt: t(4) },   // burst
    { id: 4, takenAt: t(300) },                                                       // 5 min later
    { id: 5, takenAt: null },
    { id: 6, takenAt: t(301) },                                                       // joins 4
  ]);
  assert.deepEqual(g, [[1, 2, 3], [4, 6], [5]]);
});

test('a long run is split at the burst cap', () => {
  const items = Array.from({ length: 23 }, (_, i) => ({ id: i + 1, takenAt: i * 1000 }));
  assert.deepEqual(groupBursts(items).map((g) => g.length), [10, 10, 3]);
});
