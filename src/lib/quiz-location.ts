import * as Location from 'expo-location';

import { LOCATION_GET_TIMEOUT_MS } from '@/constants/map';
import type { Coordinates } from '@/types/map';

export interface QuizLocationResult {
  coords: Coordinates | null;
  source: 'fresh' | 'fallback' | 'none';
  permissionDenied: boolean;
  canAskAgain: boolean;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('LOCATION_TIMEOUT'));
    }, timeoutMs);

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

/**
 * Parses `lat` and `lng` query/route params into finite coordinates, matching
 * Web quiz.js `getFallbackUrlCoords` (lines 52-64).
 */
export function parseFallbackCoords(
  rawLat?: string,
  rawLng?: string
): Coordinates | null {
  if (
    rawLat === undefined ||
    rawLng === undefined ||
    rawLat.trim() === '' ||
    rawLng.trim() === ''
  ) {
    return null;
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180
  ) {
    return null;
  }
  return { lat, lng };
}

/**
 * Acquires a fresh high-accuracy GPS fix at quiz start via `expo-location`,
 * reproducing Web quiz.js `acquireUserCoords` (lines 19, 83-99):
 * - Always requests a fresh `Location.getCurrentPositionAsync({ accuracy: High })`
 *   with a 10-second timeout first.
 * - Falls back to the route `lat`/`lng` passed from the Map screen's live `expo-location`
 *   watch ONLY if fresh acquisition fails or times out.
 * - Never fabricates coordinates; if no fix is available, returns `coords: null`.
 */
export async function acquireQuizStartCoords(
  fallbackCoords: Coordinates | null,
  mockCoords: Coordinates | null = null
): Promise<QuizLocationResult> {
  // Staging debug mock location: return immediately without GPS or permissions.
  if (mockCoords) {
    return {
      coords: mockCoords,
      source: 'fresh',
      permissionDenied: false,
      canAskAgain: true,
    };
  }

  let permissionDenied = false;
  let canAskAgain = true;

  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (perm.status !== Location.PermissionStatus.GRANTED && perm.canAskAgain) {
      perm = await Location.requestForegroundPermissionsAsync();
    }

    canAskAgain = perm.canAskAgain;

    if (perm.status !== Location.PermissionStatus.GRANTED) {
      permissionDenied = true;
      if (fallbackCoords) {
        return {
          coords: fallbackCoords,
          source: 'fallback',
          permissionDenied,
          canAskAgain,
        };
      }
      return {
        coords: null,
        source: 'none',
        permissionDenied,
        canAskAgain,
      };
    }

    const position = await withTimeout(
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      }),
      LOCATION_GET_TIMEOUT_MS
    );

    const { latitude, longitude } = position.coords;
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      return {
        coords: { lat: latitude, lng: longitude },
        source: 'fresh',
        permissionDenied: false,
        canAskAgain,
      };
    }
  } catch {
    // Fall through to route fallback matching Web quiz.js:93-95.
  }

  if (fallbackCoords) {
    return {
      coords: fallbackCoords,
      source: 'fallback',
      permissionDenied,
      canAskAgain,
    };
  }

  return {
    coords: null,
    source: 'none',
    permissionDenied,
    canAskAgain,
  };
}
