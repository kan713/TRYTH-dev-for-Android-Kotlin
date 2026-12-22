import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { AVATAR_WALK_DISTANCE_M, AVATAR_WALK_STOP_DELAY_MS } from '@/constants/map';
import {
  calculateBearingDeg,
  createHeadingSmootherState,
  resolveScreenAvatarSector,
  stepHeadingSmoother,
  type HeadingSmootherState,
} from '@/lib/avatar-marker';
import { calculateDistanceMeters } from '@/lib/geo';
import type { AvatarDirection } from '@/types/avatar';
import type { Coordinates } from '@/types/map';

export interface UseAvatarMotionOptions {
  userLocation: Coordinates | null;
  /** Optional GPS movement course (`location.coords.heading`, degrees `[0, 360)`). */
  movementCourseDeg: number | null;
  /** Pause compass subscription when the map screen is unfocused or marker is in fallback mode. */
  active: boolean;
  cameraBearingDegRef: { current: number };
}

export interface UseAvatarMotionResult {
  direction: AvatarDirection;
  isWalking: boolean;
  notifyCameraBearingChanged: () => void;
}

function extractCompassHeadingDeg(heading: Location.LocationHeadingObject): number | null {
  if (typeof heading.trueHeading === 'number' && Number.isFinite(heading.trueHeading) && heading.trueHeading >= 0) {
    return heading.trueHeading;
  }
  if (typeof heading.magHeading === 'number' && Number.isFinite(heading.magHeading) && heading.magHeading >= 0) {
    return heading.magHeading;
  }
  return null;
}

/**
 * Tracks the current-location avatar's 4-direction facing sector and walking state,
 * reproducing Web `html/script/map/map.js`:
 * - Device compass heading via `expo-location` `watchHeadingAsync` (matching `deviceorientation`
 *   unit-vector EMA 0.75/0.25 + 2° deadband, lines 2141-2176)
 * - Movement course fallback (`location.coords.heading` or bearing between GPS fixes ≥ 3m) when
 *   compass hardware is unavailable; defaults to `'front'` when neither is available
 * - Camera-bearing compensation before sector quantization (`back`/`right`/`front`/`left`) with 10° hysteresis (lines 1787-1793, 2023-2038)
 * - Walk trigger when moved ≥ 3m, cleared after 2.5s without further ≥ 3m movement (lines 2009-2021, 2355-2360)
 *
 * High-frequency heading smoothing runs entirely in refs so React only re-renders the avatar marker
 * when the discrete 4-way facing sector or walking boolean actually changes.
 */
export function useAvatarMotion({
  userLocation,
  movementCourseDeg,
  active,
  cameraBearingDegRef,
}: UseAvatarMotionOptions): UseAvatarMotionResult {
  // eslint-disable-next-line react-hooks/refs -- upstream develop code; intentional (see V272_README.md)
  const [direction, setDirection] = useState<AvatarDirection>(() =>
    resolveScreenAvatarSector(180, cameraBearingDegRef.current, null)
  );
  const [isWalking, setIsWalking] = useState<boolean>(false);
  const [isAppActive, setIsAppActive] = useState<boolean>(() => AppState.currentState === 'active');

  const smootherRef = useRef<HeadingSmootherState>(createHeadingSmootherState());
  const currentSectorRef = useRef<AvatarDirection>(direction);
  const lastSmoothedHeadingRef = useRef<number | null>(null);
  const hasCompassHeadingRef = useRef<boolean>(false);
  const prevLocationRef = useRef<Coordinates | null>(null);
  const walkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const applySector = useCallback((heading: number) => {
    const nextSector = resolveScreenAvatarSector(
      heading,
      cameraBearingDegRef.current,
      lastSmoothedHeadingRef.current === null ? null : currentSectorRef.current
    );
    if (nextSector !== currentSectorRef.current) {
      currentSectorRef.current = nextSector;
      setDirection(nextSector);
    }
  }, [cameraBearingDegRef]);

  const applyRawHeading = useCallback((rawHeadingDeg: number) => {
    const smoothed = stepHeadingSmoother(smootherRef.current, rawHeadingDeg);
    if (smoothed === null) {
      return;
    }

    applySector(smoothed);
    lastSmoothedHeadingRef.current = smoothed;
  }, [applySector]);

  const notifyCameraBearingChanged = useCallback(() => {
    applySector(lastSmoothedHeadingRef.current ?? 180);
  }, [applySector]);

  const triggerWalking = useCallback(() => {
    setIsWalking((prev) => (prev ? prev : true));

    if (walkTimerRef.current !== null) {
      clearTimeout(walkTimerRef.current);
    }
    walkTimerRef.current = setTimeout(() => {
      walkTimerRef.current = null;
      setIsWalking(false);
    }, AVATAR_WALK_STOP_DELAY_MS);
  }, []);

  // Pause compass updates when app goes to background (matching map.js:2229-2232).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      setIsAppActive(nextState === 'active');
    });
    return () => sub.remove();
  }, []);

  // Subscribe to native compass heading on iOS & Android while active in foreground.
  useEffect(() => {
    if (!active || !isAppActive || Platform.OS === 'web') {
      return;
    }

    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;

    const startCompass = async () => {
      try {
        const sub = await Location.watchHeadingAsync((headingObj) => {
          if (cancelled) return;
          const deg = extractCompassHeadingDeg(headingObj);
          if (deg === null) return;
          hasCompassHeadingRef.current = true;
          applyRawHeading(deg);
        });
        if (cancelled) {
          sub.remove();
          return;
        }
        subscription = sub;
      } catch {
        // Device/simulator without compass support: fall back to movement course or 'front'.
      }
    };

    void startCompass();

    return () => {
      cancelled = true;
      subscription?.remove();
      subscription = null;
    };
  }, [active, isAppActive, applyRawHeading]);

  // Detect >= 3m movement for walk animation and fall back to movement course if compass is absent.
  useEffect(() => {
    if (!userLocation) {
      return;
    }

    const prev = prevLocationRef.current;
    prevLocationRef.current = userLocation;

    let appliedCourseFromStep = false;
    if (prev) {
      const movedMeters = calculateDistanceMeters(
        prev.lat,
        prev.lng,
        userLocation.lat,
        userLocation.lng
      );
      if (Number.isFinite(movedMeters) && movedMeters >= AVATAR_WALK_DISTANCE_M) {
        triggerWalking();

        if (!hasCompassHeadingRef.current) {
          const validCourse =
            movementCourseDeg !== null &&
            Number.isFinite(movementCourseDeg) &&
            movementCourseDeg >= 0
              ? movementCourseDeg
              : calculateBearingDeg(prev, userLocation);
          if (validCourse !== null) {
            applyRawHeading(validCourse);
            appliedCourseFromStep = true;
          }
        }
      }
    }

    if (
      !appliedCourseFromStep &&
      !hasCompassHeadingRef.current &&
      movementCourseDeg !== null &&
      Number.isFinite(movementCourseDeg) &&
      movementCourseDeg >= 0
    ) {
      applyRawHeading(movementCourseDeg);
    }
  }, [userLocation, movementCourseDeg, applyRawHeading, triggerWalking]);

  // Clean up stop timer on unmount.
  useEffect(() => {
    return () => {
      if (walkTimerRef.current !== null) {
        clearTimeout(walkTimerRef.current);
        walkTimerRef.current = null;
      }
    };
  }, []);

  return {
    direction,
    isWalking,
    notifyCameraBearingChanged,
  };
}
