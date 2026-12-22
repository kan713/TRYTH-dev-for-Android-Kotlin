import * as Location from 'expo-location';

import { LOCATION_GET_TIMEOUT_MS } from '@/constants/map';
import type { Coordinates } from '@/types/map';

// Limit how stale or imprecise a cached fix can be before we use the fresh fix.
const LAST_KNOWN_MAX_AGE_MS = 30_000;
const LAST_KNOWN_MAX_ACCURACY_M = 50;

export interface QuizLocationResult {
  coords: Coordinates | null;
  source: 'fresh' | 'lastKnown' | 'fallback' | 'none';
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
 * Starts a fresh high-accuracy fix (10-second timeout) in parallel with the
 * last-known lookup. Uses the last-known fix first if it is at most 30 seconds
 * old and accurate to within 50 meters. Otherwise waits for the fresh fix.
 * If neither is available, uses the Map screen's route fix or returns null.
 *
 * Outside the staging mock path, returned coordinates are always a genuine
 * device GPS fix. The server-side location gate remains authoritative.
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

    const freshFix = withTimeout(
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      }),
      LOCATION_GET_TIMEOUT_MS
    );

    // The fresh fix may reject while we check the cache or after we return.
    void freshFix.catch(() => {});

    try {
      const lastKnown = await Location.getLastKnownPositionAsync();
      if (lastKnown) {
        const { latitude: lat, longitude: lng, accuracy } = lastKnown.coords;
        const age = Date.now() - lastKnown.timestamp;
        if (
          Number.isFinite(lat) &&
          Number.isFinite(lng) &&
          typeof accuracy === 'number' &&
          Number.isFinite(accuracy) &&
          accuracy <= LAST_KNOWN_MAX_ACCURACY_M &&
          age >= 0 &&
          age <= LAST_KNOWN_MAX_AGE_MS
        ) {
          return {
            coords: { lat, lng },
            source: 'lastKnown',
            permissionDenied: false,
            canAskAgain,
          };
        }
      }
    } catch {
      // Continue with the fresh fix if the last-known lookup fails.
    }

    const position = await freshFix;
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
