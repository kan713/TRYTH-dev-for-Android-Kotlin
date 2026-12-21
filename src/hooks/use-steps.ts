import { Pedometer } from 'expo-sensors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import {
  androidStepsTracker,
  fetchIosStepCounts,
  type StepCounts,
} from '@/lib/steps';

export type StepsStatus = 'loading' | 'unavailable' | 'needs_permission' | 'ready';

export interface UseStepsResult {
  status: StepsStatus;
  todaySteps: number;
  weekSteps: number;
  isRequestingPermission: boolean;
  requestPermission: () => Promise<void>;
  refresh: () => Promise<void>;
}

async function checkPedometerAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return await Pedometer.isAvailableAsync();
  } catch {
    return false;
  }
}

async function checkPedometerGranted(): Promise<{ granted: boolean; canAskAgain: boolean }> {
  try {
    const perm = await Pedometer.getPermissionsAsync();
    return {
      granted: Boolean(perm.granted),
      canAskAgain: perm.canAskAgain !== false,
    };
  } catch {
    return { granted: false, canAskAgain: true };
  }
}

/**
 * Keeps the Android foreground Pedometer subscription alive while the app is active
 * and the user is signed in with granted permission. Mounted in the root layout so
 * steps are accumulated even when the user is on Map / Stamps / Avatar tabs.
 */
export function useAndroidForegroundSteps(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') return;

    let cancelled = false;

    const syncWatchState = async (appState: string | null | undefined) => {
      if (cancelled) return;
      if (appState !== 'active') {
        androidStepsTracker.stopWatching();
        return;
      }

      const available = await checkPedometerAvailable();
      if (cancelled || !available) return;

      const { granted } = await checkPedometerGranted();
      if (cancelled || !granted) return;

      await androidStepsTracker.startWatching();
    };

    void syncWatchState(AppState.currentState);

    const sub = AppState.addEventListener('change', (nextState) => {
      void syncWatchState(nextState);
    });

    return () => {
      cancelled = true;
      sub.remove();
      androidStepsTracker.stopWatching();
    };
  }, [enabled]);
}

/**
 * Provides step counting state (today & this week) for the My Page "Footprint & Steps" block.
 * - iOS: queries `Pedometer.getStepCountAsync` per day from Monday 00:00 local time.
 * - Android: subscribes to `Pedometer.watchStepCount` via `androidStepsTracker` for live
 *   updates and persists per-day totals with throttled writes.
 * - Never throws or blocks My Page on permission denial or sensor unavailability.
 */
export function useSteps(enabled: boolean): UseStepsResult {
  const [status, setStatus] = useState<StepsStatus>('loading');
  const [counts, setCounts] = useState<StepCounts>({ today: 0, week: 0 });
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);

  const canAskAgainRef = useRef(true);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadCounts = useCallback(async () => {
    if (Platform.OS === 'ios') {
      const next = await fetchIosStepCounts();
      if (mountedRef.current) {
        setCounts(next);
      }
      return;
    }

    if (Platform.OS === 'android') {
      const hydrated = await androidStepsTracker.hydrate();
      if (mountedRef.current) {
        setCounts(hydrated);
      }
      if (AppState.currentState === 'active') {
        await androidStepsTracker.startWatching();
      }
      const synced = androidStepsTracker.resync();
      if (mountedRef.current) {
        setCounts(synced);
      }
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!enabled) return;

    const available = await checkPedometerAvailable();
    if (!mountedRef.current) return;

    if (!available) {
      setStatus('unavailable');
      return;
    }

    const { granted, canAskAgain } = await checkPedometerGranted();
    canAskAgainRef.current = canAskAgain;
    if (!mountedRef.current) return;

    if (!granted) {
      setStatus('needs_permission');
      return;
    }

    await loadCounts();
    if (mountedRef.current) {
      setStatus('ready');
    }
  }, [enabled, loadCounts]);

  // Initial load when enabled
  useEffect(() => {
    if (!enabled) return;
    // Initial pedometer load when enabled; refresh stores the result in state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [enabled, refresh]);

  // Live updates on Android while My Page is mounted
  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') return;
    return androidStepsTracker.subscribeCounts((next) => {
      if (mountedRef.current) {
        setCounts(next);
      }
    });
  }, [enabled]);

  // Re-sync when returning to foreground (handles permission changes in Settings + iOS refresh)
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refresh();
      }
    });
    return () => sub.remove();
  }, [enabled, refresh]);

  const requestPermission = useCallback(async () => {
    if (isRequestingPermission) return;
    setIsRequestingPermission(true);

    try {
      if (!canAskAgainRef.current) {
        await Linking.openSettings().catch(() => undefined);
        return;
      }

      const result = await Pedometer.requestPermissionsAsync();
      canAskAgainRef.current = result.canAskAgain !== false;

      if (!mountedRef.current) return;

      if (result.granted) {
        await loadCounts();
        if (mountedRef.current) {
          setStatus('ready');
        }
      } else {
        setStatus('needs_permission');
      }
    } catch {
      if (mountedRef.current) {
        setStatus('needs_permission');
      }
    } finally {
      if (mountedRef.current) {
        setIsRequestingPermission(false);
      }
    }
  }, [isRequestingPermission, loadCounts]);

  return {
    status,
    todaySteps: counts.today,
    weekSteps: counts.week,
    isRequestingPermission,
    requestPermission,
    refresh,
  };
}
