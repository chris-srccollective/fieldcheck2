// Browser stand-in for location.ts (web preview only). Browsers in the preview frame can't
// read GPS, so each tap of "Use GPS" steps through sample spots, run through the real
// offline county lookup.
import { locateCounty, type CountyHit } from '../engine/geo';
import { COUNTIES } from './pack';

export interface Fix { lat: number; lon: number; accuracy: number | null; hit: CountyHit | null; demoLabel?: string }

export const DEMO_SPOTS = [
  { label: 'Llano ranch country', lat: 30.70, lon: -98.62 },
  { label: 'Brush country south of Laredo', lat: 27.35, lon: -99.30 },
  { label: 'East of Austin', lat: 30.30, lon: -97.62 },
  { label: 'Right by the Jack–Wise county line', lat: 33.20, lon: -97.925 },
  { label: 'Houston (county not loaded)', lat: 29.76, lon: -95.37 },
];
let i = 0;

export async function getFix(): Promise<Fix> {
  const s = DEMO_SPOTS[i++ % DEMO_SPOTS.length];
  await new Promise((r) => setTimeout(r, 350));
  return { lat: s.lat, lon: s.lon, accuracy: 10, hit: locateCounty(COUNTIES, s.lon, s.lat), demoLabel: s.label };
}
