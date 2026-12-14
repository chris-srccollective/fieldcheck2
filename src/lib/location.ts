// One-shot GPS fix (no continuous polling, to save battery) resolved to a county offline.
import * as Location from 'expo-location';
import { locateCounty, type CountyHit } from '../engine/geo';
import { COUNTIES } from './pack';

export interface Fix { lat: number; lon: number; accuracy: number | null; hit: CountyHit | null }

export async function getFix(): Promise<Fix> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Location permission was not granted. You can pick your county by hand.');
  // A recent cached fix is instant and costs no battery; otherwise take one balanced reading.
  let pos = await Location.getLastKnownPositionAsync({ maxAge: 2 * 60 * 1000, requiredAccuracy: 200 });
  if (!pos) pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const { latitude: lat, longitude: lon, accuracy } = pos.coords;
  return { lat, lon, accuracy: accuracy ?? null, hit: locateCounty(COUNTIES, lon, lat) };
}
