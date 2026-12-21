import { Platform } from 'react-native';

import { apiFetchRaw } from '@/lib/api';
import {
  getPendingMatchSegments,
  isFootprintDeleting,
  matchPointsExist,
  saveMatchResults,
} from '@/lib/footprints';
import { getCachedSessionToken } from '@/lib/session';

type MatchResult =
  | { status: 'matched'; geometry: [number, number][] }
  | { status: 'unmatched' };

let syncing = false;

export async function syncFootprintMatches(): Promise<void> {
  if (syncing) return;
  syncing = true;
  try {
    if (Platform.OS === 'web' || !getCachedSessionToken() || await isFootprintDeleting()) return;

    const runs = await getPendingMatchSegments();
    if (!runs.length) return;
    const segments = runs.map((run) => ({
      points: run.map(({ lng, lat }) => [lng, lat]),
      timestamps: run.map(({ ts }) => Math.floor(ts / 1000)),
      radiuses: run.every(({ accuracy }) => accuracy != null)
        ? run.map(({ accuracy }) => Math.min(50, Math.max(5, accuracy!)))
        : undefined,
    }));

    if (!(await matchPointsExist(runs)) || await isFootprintDeleting() || !getCachedSessionToken()) return;
    const response = await apiFetchRaw<{ status: string; results: MatchResult[] }>(
      '/api/footprint_match.php',
      { method: 'POST', json: { segments } }
    );
    const results = response.data?.results;
    if (!response.ok || response.status !== 200 || response.data?.status !== 'ok' ||
        !Array.isArray(results) || results.length !== runs.length) {
      console.warn('[footprints] matching failed:', response.status);
      return;
    }

    const geometries = results.map((result) => {
      if (result.status === 'unmatched') return null;
      if (result.status !== 'matched' || !Array.isArray(result.geometry) ||
          result.geometry.length < 2 || !result.geometry.every((pair) =>
            Array.isArray(pair) && pair.length === 2 && pair.every(Number.isFinite)
          )) {
        throw new Error('Invalid footprint match geometry');
      }
      return result.geometry;
    });
    await saveMatchResults(runs, geometries);
  } catch (err) {
    console.warn('[footprints] syncFootprintMatches error:', err);
  } finally {
    syncing = false;
  }
}
