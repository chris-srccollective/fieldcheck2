import { useCallback, useState } from 'react';
import { getFix } from './location';
import { setSession } from '../state/session';

/** Takes one GPS fix, resolves the county offline, and stores it in the session. */
export function useLocate() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locate = useCallback(async () => {
    setBusy(true); setError(null);
    try {
      const fix = await getFix();
      const locNote = (fix as { demoLabel?: string }).demoLabel;
      if (!fix.hit) {
        setSession({ lat: fix.lat, lon: fix.lon, fips: undefined, countyName: undefined, unitId: undefined, edgeMeters: undefined, locSource: 'gps', locAt: Date.now(), locNote });
        setError('Your position is outside Texas county lines in the offline map. Pick a county by hand.');
      } else {
        setSession({ lat: fix.lat, lon: fix.lon, fips: fix.hit.fips, countyName: fix.hit.name, unitId: undefined, edgeMeters: fix.hit.edgeMeters, locSource: 'gps', locAt: Date.now(), locNote });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not get a GPS fix.');
    } finally {
      setBusy(false);
    }
  }, []);
  return { locate, busy, error };
}
