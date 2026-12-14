// Offline county lookup: point-in-polygon over the bundled Census county outlines,
// plus distance to the nearest county line so the UI can warn near borders.

export interface CountyShape {
  fips: string;
  name: string;
  bbox: [number, number, number, number];
  polygons: number[][][][]; // polygon -> rings -> [lon, lat]
}

export interface CountyHit {
  fips: string;
  name: string;
  /** Approximate distance (meters) to the nearest county line. */
  edgeMeters: number;
}

/** Boundary data is 1:10m scale, accurate to a few hundred meters. Warn inside this distance. */
export const BORDER_WARNING_METERS = 1500;

function inRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPolygon(lon: number, lat: number, rings: number[][][]): boolean {
  if (!inRing(lon, lat, rings[0])) return false;
  for (let k = 1; k < rings.length; k++) if (inRing(lon, lat, rings[k])) return false; // holes
  return true;
}

/** Meters from point to segment, using a local equirectangular projection (fine at county scale). */
function segMeters(lon: number, lat: number, a: number[], b: number[]): number {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180);
  const ky = 110540;
  const ax = (a[0] - lon) * kx, ay = (a[1] - lat) * ky;
  const bx = (b[0] - lon) * kx, by = (b[1] - lat) * ky;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  const px = ax + t * dx, py = ay + t * dy;
  return Math.sqrt(px * px + py * py);
}

function edgeDistance(lon: number, lat: number, polygons: number[][][][]): number {
  let best = Infinity;
  for (const rings of polygons)
    for (const ring of rings)
      for (let i = 1; i < ring.length; i++) best = Math.min(best, segMeters(lon, lat, ring[i - 1], ring[i]));
  return best;
}

export function locateCounty(counties: CountyShape[], lon: number, lat: number): CountyHit | null {
  for (const c of counties) {
    const [x0, y0, x1, y1] = c.bbox;
    if (lon < x0 || lon > x1 || lat < y0 || lat > y1) continue;
    if (c.polygons.some((p) => inPolygon(lon, lat, p))) {
      return { fips: c.fips, name: c.name, edgeMeters: Math.round(edgeDistance(lon, lat, c.polygons)) };
    }
  }
  return null;
}
