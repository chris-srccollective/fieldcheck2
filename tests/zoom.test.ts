/// <reference types="node" />
// Run: npm test   (uses Node's built-in test runner with TypeScript type stripping)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  IDENTITY_ZOOM, MAX_SCALE, boxToNorm, clampZoom, normToBox, panZoom, pinchZoom, zoomAt,
} from '../src/engine/zoom.ts';

const box = { w: 400, h: 300 };
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

test('identity zoom maps normalized points straight onto the box', () => {
  assert.deepEqual(normToBox({ x: 0.25, y: 0.5 }, IDENTITY_ZOOM, box), { x: 100, y: 150 });
  assert.deepEqual(boxToNorm({ x: 100, y: 150 }, IDENTITY_ZOOM, box), { x: 0.25, y: 0.5 });
});

test('box <-> norm round-trips under zoom and pan', () => {
  const z = { scale: 2.5, tx: -60, ty: 40 };
  for (const p of [{ x: 0.1, y: 0.9 }, { x: 0.5, y: 0.5 }, { x: 0.83, y: 0.17 }]) {
    const back = boxToNorm(normToBox(p, z, box), z, box);
    assert.ok(near(back.x, p.x) && near(back.y, p.y), JSON.stringify({ p, back }));
  }
});

test('boxToNorm clamps touches outside the image to 0-1', () => {
  assert.deepEqual(boxToNorm({ x: -50, y: 999 }, IDENTITY_ZOOM, box), { x: 0, y: 1 });
});

test('clampZoom bounds scale and keeps the photo covering the box', () => {
  assert.deepEqual(clampZoom({ scale: 0.5, tx: 30, ty: -30 }, box), { scale: 1, tx: 0, ty: 0 });
  const z = clampZoom({ scale: 99, tx: 9999, ty: -9999 }, box);
  assert.equal(z.scale, MAX_SCALE);
  assert.equal(z.tx, ((MAX_SCALE - 1) * box.w) / 2);
  assert.equal(z.ty, -((MAX_SCALE - 1) * box.h) / 2);
});

test('zoomAt keeps the focused image point under the focus', () => {
  const focus = { x: 300, y: 90 };
  const before = boxToNorm(focus, IDENTITY_ZOOM, box);
  const z = zoomAt(IDENTITY_ZOOM, box, focus, 3);
  const after = normToBox(before, z, box);
  assert.ok(near(after.x, focus.x) && near(after.y, focus.y), JSON.stringify(after));
  assert.equal(z.scale, 3);
});

test('zoomAt back to 1x resets pan', () => {
  const z = zoomAt({ scale: 3, tx: -100, ty: 50 }, box, { x: 200, y: 150 }, 1);
  assert.deepEqual(z, { scale: 1, tx: 0, ty: 0 });
});

test('pinchZoom scales with finger distance and pans with the midpoint', () => {
  // Fingers spread from 100 to 200 apart around a fixed midpoint: 2x zoom,
  // midpoint image point stays put.
  const mid = { x: 260, y: 120 };
  const z = pinchZoom(IDENTITY_ZOOM, box, mid, 100, mid, 200);
  assert.equal(z.scale, 2);
  const pinned = normToBox(boxToNorm(mid, IDENTITY_ZOOM, box), z, box);
  assert.ok(near(pinned.x, mid.x) && near(pinned.y, mid.y));

  // Same spread, midpoint slides right: the photo follows the fingers.
  const z2 = pinchZoom(IDENTITY_ZOOM, box, mid, 100, { x: mid.x + 40, y: mid.y }, 200);
  assert.ok(z2.tx > z.tx);
});

test('panZoom moves within bounds and is a no-op at 1x', () => {
  assert.deepEqual(panZoom(IDENTITY_ZOOM, box, 50, 50), IDENTITY_ZOOM);
  const z = panZoom({ scale: 2, tx: 0, ty: 0 }, box, 9999, -9999);
  assert.equal(z.tx, box.w / 2);
  assert.equal(z.ty, -box.h / 2);
});
