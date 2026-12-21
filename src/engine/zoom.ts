// Pinch-zoom math for the Spread Aid photo. Pure functions so the gesture
// handling in estimate.tsx stays thin and this stays unit-testable.
//
// The photo content is rendered in a box of box.w x box.h points and then
// transformed with translate(tx, ty) + scale about the box center (React
// Native transforms scale about the center). Dots are stored in normalized
// image coordinates (0-1); these helpers convert between a touch point in
// box coordinates and normalized image coordinates under any zoom, so dot
// placement stays accurate while zoomed in.

import type { Pt } from './spread';

export interface Zoom {
  scale: number;
  tx: number;
  ty: number;
}

export interface Box {
  w: number;
  h: number;
}

export const IDENTITY_ZOOM: Zoom = { scale: 1, tx: 0, ty: 0 };
export const MIN_SCALE = 1;
export const MAX_SCALE = 5;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v)) + 0;

/** Keep the scaled photo covering the box: pan can never reveal empty space. */
export function clampZoom(z: Zoom, box: Box): Zoom {
  const scale = clamp(z.scale, MIN_SCALE, MAX_SCALE);
  const maxTx = ((scale - 1) * box.w) / 2;
  const maxTy = ((scale - 1) * box.h) / 2;
  return { scale, tx: clamp(z.tx, -maxTx, maxTx), ty: clamp(z.ty, -maxTy, maxTy) };
}

/** Normalized image point (0-1) -> point in box coordinates under this zoom. */
export function normToBox(p: Pt, z: Zoom, box: Box): Pt {
  return {
    x: box.w / 2 + z.tx + z.scale * (p.x * box.w - box.w / 2),
    y: box.h / 2 + z.ty + z.scale * (p.y * box.h - box.h / 2),
  };
}

/** Point in box coordinates -> normalized image point (0-1, clamped). */
export function boxToNorm(p: Pt, z: Zoom, box: Box): Pt {
  return {
    x: clamp((box.w / 2 + (p.x - box.w / 2 - z.tx) / z.scale) / box.w, 0, 1),
    y: clamp((box.h / 2 + (p.y - box.h / 2 - z.ty) / z.scale) / box.h, 0, 1),
  };
}

/**
 * Zoom to newScale while keeping the image point currently under `focus`
 * (box coordinates) pinned under `focus` — what a pinch or double-tap expects.
 */
export function zoomAt(z: Zoom, box: Box, focus: Pt, newScale: number): Zoom {
  const scale = clamp(newScale, MIN_SCALE, MAX_SCALE);
  // Untransformed content point currently under the focus.
  const cx = box.w / 2 + (focus.x - box.w / 2 - z.tx) / z.scale;
  const cy = box.h / 2 + (focus.y - box.h / 2 - z.ty) / z.scale;
  return clampZoom(
    {
      scale,
      tx: focus.x - box.w / 2 - scale * (cx - box.w / 2),
      ty: focus.y - box.h / 2 - scale * (cy - box.h / 2),
    },
    box,
  );
}

/**
 * One pinch-move step: the fingers moved from (startMid, startDist) to
 * (mid, dist) since the pinch began at startZoom. Scaling about the moving
 * midpoint gives pinch-zoom and two-finger pan in one motion.
 */
export function pinchZoom(
  startZoom: Zoom,
  box: Box,
  startMid: Pt,
  startDist: number,
  mid: Pt,
  dist: number,
): Zoom {
  if (startDist <= 0) return startZoom;
  const scale = clamp((startZoom.scale * dist) / startDist, MIN_SCALE, MAX_SCALE);
  const cx = box.w / 2 + (startMid.x - box.w / 2 - startZoom.tx) / startZoom.scale;
  const cy = box.h / 2 + (startMid.y - box.h / 2 - startZoom.ty) / startZoom.scale;
  return clampZoom(
    {
      scale,
      tx: mid.x - box.w / 2 - scale * (cx - box.w / 2),
      ty: mid.y - box.h / 2 - scale * (cy - box.h / 2),
    },
    box,
  );
}

/** Pan by a delta in box coordinates. */
export function panZoom(z: Zoom, box: Box, dx: number, dy: number): Zoom {
  return clampZoom({ scale: z.scale, tx: z.tx + dx, ty: z.ty + dy }, box);
}
