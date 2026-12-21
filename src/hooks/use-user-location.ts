import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Platform } from 'react-native';

import {
  INITIAL_GEO_WAIT_MS,
  LOCATION_GET_TIMEOUT_MS,
  LOCATION_WATCH_DISTANCE_INTERVAL_M,
  LOCATION_WATCH_TIME_INTERVAL_MS,
} from '@/constants/map';
import { useDebugState } from '@/hooks/use-debug';
import { translate, tStatic, type LanguageCode } from '@/i18n';
import { playSound } from '@/lib/sound';
import type { Coordinates } from '@/types/map';

export type LocationPermissionState = 'unknown' | 'granted' | 'denied';

export interface LocateErrorBanner {
  message: string;
  isPermissionDenied: boolean;
}

export interface UseUserLocationResult {
  userLocation: Coordinates | null;
  /** GPS movement course in degrees clockwise from North (`[0, 360)`), or `null` when unavailable. */
  userCourseDeg: number | null;
  permissionState: LocationPermissionState;
  canAskAgain: boolean;
  gpsStatusMessage: string | null;
  locateErrorBanner: LocateErrorBanner | null;
  isLocating: boolean;
  initialGeoResolved: boolean;
  requestCurrentLocation: () => Promise<Coordinates | null>;
  dismissLocateError: () => void;
  openDeviceSettings: () => Promise<void>;
}

/**
 * Returns OS-specific location permission instructions equivalent to Web map.js
 * `getLocationPermissionSteps` (lines 2422-2440).
 */
export function getLocationPermissionInstructions(lang?: LanguageCode): string {
  const lookup = (key: 'location.instructionsIos' | 'location.instructionsAndroid' | 'location.instructionsGeneric') =>
    lang ? translate(lang, key) : tStatic(key);
  if (Platform.OS === 'ios') {
    return lookup('location.instructionsIos');
  }
  if (Platform.OS === 'android') {
    return lookup('location.instructionsAndroid');
  }
  return lookup('location.instructionsGeneric');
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

function toCoordinates(location: Location.LocationObject): Coordinates | null {
  const { latitude, longitude } = location.coords;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return null;
  }
  return { lat: latitude, lng: longitude };
}

function toCourseDeg(location: Location.LocationObject): number | null {
  const { heading } = location.coords;
  if (typeof heading !== 'number' || !Number.isFinite(heading) || heading < 0) {
    return null;
  }
  return heading;
}

/**
 * Foreground location permission and continuous position tracking hook matching
 * html/script/map/map.js (lines 2382-2578).
 */
export function useUserLocation(): UseUserLocationResult {
  // Staging debug mock location (disabled in store builds; no data => real GPS behavior).
  const { data: debugState } = useDebugState();
  const mockLat =
    debugState && debugState.registered && debugState.on && debugState.mock_location
      ? debugState.mock_location.lat
      : null;
  const mockLng =
    debugState && debugState.registered && debugState.on && debugState.mock_location
      ? debugState.mock_location.lng
      : null;
  const mockLocation = useMemo<Coordinates | null>(
    () =>
      mockLat !== null && mockLng !== null && Number.isFinite(mockLat) && Number.isFinite(mockLng)
        ? { lat: mockLat, lng: mockLng }
        : null,
    [mockLat, mockLng]
  );
  const mockLocationRef = useRef<Coordinates | null>(mockLocation);
  useEffect(() => {
    mockLocationRef.current = mockLocation;
  }, [mockLocation]);

  const [userLocation, setUserLocation] = useState<Coordinates | null>(null);
  const [userCourseDeg, setUserCourseDeg] = useState<number | null>(null);
  const [permissionState, setPermissionState] = useState<LocationPermissionState>('unknown');
  const [canAskAgain, setCanAskAgain] = useState<boolean>(true);
  const [gpsStatusMessage, setGpsStatusMessage] = useState<string | null>(null);
  const [locateErrorBanner, setLocateErrorBanner] = useState<LocateErrorBanner | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [initialGeoResolved, setInitialGeoResolved] = useState<boolean>(false);

  const watchSubscriptionRef = useRef<Location.LocationSubscription | null>(null);
  const initialTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef<boolean>(true);

  const clearInitialTimer = useCallback(() => {
    if (initialTimerRef.current !== null) {
      clearTimeout(initialTimerRef.current);
      initialTimerRef.current = null;
    }
  }, []);

  const applyLocationFix = useCallback(
    (coords: Coordinates, courseDeg: number | null = null) => {
      if (!isMountedRef.current) return;
      clearInitialTimer();
      setUserLocation(coords);
      if (courseDeg !== null) {
        setUserCourseDeg(courseDeg);
      }
      setPermissionState('granted');
      setGpsStatusMessage(null);
      setLocateErrorBanner(null);
      setInitialGeoResolved(true);
    },
    [clearInitialTimer]
  );

  const startWatchingLocation = useCallback(async () => {
    if (watchSubscriptionRef.current) {
      return;
    }
    try {
      const sub = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          timeInterval: LOCATION_WATCH_TIME_INTERVAL_MS,
          distanceInterval: LOCATION_WATCH_DISTANCE_INTERVAL_M,
        },
        (location) => {
          const coords = toCoordinates(location);
          if (coords) {
            applyLocationFix(coords, toCourseDeg(location));
          }
        }
      );

      if (!isMountedRef.current) {
        sub.remove();
        return;
      }
      watchSubscriptionRef.current = sub;
    } catch {
      if (!isMountedRef.current) return;
      setGpsStatusMessage(tStatic('location.unavailableStatus'));
      setInitialGeoResolved(true);
    }
  }, [applyLocationFix]);

  useEffect(() => {
    isMountedRef.current = true;

    // Match map.js:2383-2387: wait at most INITIAL_GEO_WAIT_MS (3000ms) for initial GPS fix.
    initialTimerRef.current = setTimeout(() => {
      initialTimerRef.current = null;
      if (isMountedRef.current) {
        setInitialGeoResolved(true);
      }
    }, INITIAL_GEO_WAIT_MS);

    const bootstrap = async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (!isMountedRef.current) return;

        setCanAskAgain(perm.canAskAgain);

        if (perm.status !== Location.PermissionStatus.GRANTED) {
          clearInitialTimer();
          setPermissionState('denied');
          setGpsStatusMessage(tStatic('location.deniedStatus'));
          setLocateErrorBanner({
            message: tStatic('location.deniedShort'),
            isPermissionDenied: true,
          });
          setInitialGeoResolved(true);
          return;
        }

        setPermissionState('granted');

        // Fast non-blocking check so initial camera can center within 3s when a recent fix exists.
        try {
          const lastKnown = await Location.getLastKnownPositionAsync({
            maxAge: 30_000,
          });
          if (lastKnown && isMountedRef.current) {
            const coords = toCoordinates(lastKnown);
            if (coords) {
              applyLocationFix(coords, toCourseDeg(lastKnown));
            }
          }
        } catch {
          // Ignore and rely on watchPositionAsync below.
        }

        await startWatchingLocation();
      } catch {
        if (!isMountedRef.current) return;
        clearInitialTimer();
        setGpsStatusMessage(tStatic('location.unavailableStatus'));
        setInitialGeoResolved(true);
      }
    };

    void bootstrap();

    return () => {
      isMountedRef.current = false;
      clearInitialTimer();
      watchSubscriptionRef.current?.remove();
      watchSubscriptionRef.current = null;
    };
  }, [applyLocationFix, clearInitialTimer, startWatchingLocation]);

  const requestCurrentLocation = useCallback(async (): Promise<Coordinates | null> => {
    // Debug mock active: resolve immediately without touching GPS.
    if (mockLocationRef.current) {
      return mockLocationRef.current;
    }

    setIsLocating(true);
    setLocateErrorBanner(null);

    try {
      let perm = await Location.getForegroundPermissionsAsync();
      if (perm.status !== Location.PermissionStatus.GRANTED && perm.canAskAgain) {
        perm = await Location.requestForegroundPermissionsAsync();
      }

      if (!isMountedRef.current) return null;
      setCanAskAgain(perm.canAskAgain);

      if (perm.status !== Location.PermissionStatus.GRANTED) {
        setPermissionState('denied');
        setGpsStatusMessage(tStatic('location.deniedStatus'));
        playSound('error');
        setLocateErrorBanner({
          message: tStatic('location.deniedShort'),
          isPermissionDenied: true,
        });
        setInitialGeoResolved(true);
        return null;
      }

      setPermissionState('granted');
      await startWatchingLocation();

      const position = await withTimeout(
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        }),
        LOCATION_GET_TIMEOUT_MS
      );

      const coords = toCoordinates(position);
      if (!coords) {
        throw new Error('INVALID_COORDS');
      }

      applyLocationFix(coords, toCourseDeg(position));
      return coords;
    } catch (error) {
      if (!isMountedRef.current) return null;
      const isTimeout = error instanceof Error && error.message === 'LOCATION_TIMEOUT';
      setGpsStatusMessage(
        isTimeout ? tStatic('location.timeoutStatus') : tStatic('location.unavailableStatus')
      );
      playSound('error');
      setLocateErrorBanner({
        message: isTimeout
          ? tStatic('location.timeoutShort')
          : tStatic('location.unavailableShort'),
        isPermissionDenied: false,
      });
      return null;
    } finally {
      if (isMountedRef.current) {
        setIsLocating(false);
      }
    }
  }, [applyLocationFix, startWatchingLocation]);

  const dismissLocateError = useCallback(() => {
    setLocateErrorBanner(null);
  }, []);

  const openDeviceSettings = useCallback(async () => {
    try {
      await Linking.openSettings();
    } catch {
      // Ignore if platform cannot open settings.
    }
  }, []);

  // While a mock is active it masks GPS output; GPS updates keep flowing into
  // internal state but never replace the mock that is returned.
  return {
    userLocation: mockLocation ?? userLocation,
    userCourseDeg: mockLocation ? null : userCourseDeg,
    permissionState,
    canAskAgain,
    gpsStatusMessage,
    locateErrorBanner,
    isLocating: mockLocation ? false : isLocating,
    initialGeoResolved: mockLocation ? true : initialGeoResolved,
    requestCurrentLocation,
    dismissLocateError,
    openDeviceSettings,
  };
}
