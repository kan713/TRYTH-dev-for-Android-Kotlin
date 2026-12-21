import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { syncFootprintMatches } from '@/lib/footprint-match';
import { syncFootprintAggregates } from '@/lib/footprint-sync';
import {
  deleteAllFootprintData,
  getTodayDistanceMeters,
  isFootprintEnabled,
  resumeFootprintRecordingIfEnabled,
  startFootprintRecording,
  stopFootprintRecording,
  subscribeFootprintUpdates,
} from '@/lib/footprints';

export type FootprintPermissionNote = 'none' | 'incomplete' | 'denied';

export interface UseFootprintsResult {
  isLoading: boolean;
  isSupported: boolean;
  isEnabled: boolean;
  isBusy: boolean;
  todayDistanceM: number;
  permissionNote: FootprintPermissionNote;
  showDisclosureModal: boolean;
  showAlwaysUpgradeModal: boolean;
  onToggleRecording: (nextValue: boolean) => Promise<void>;
  onConfirmDisclosure: () => Promise<void>;
  onCancelDisclosure: () => void;
  onConfirmAlwaysUpgrade: () => Promise<void>;
  onDismissAlwaysUpgrade: () => void;
  onDeleteAllData: () => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * Mounted in the root layout (when signed in) to prune expired raw footprint points
 * and ensure background recording is active if the persisted setting is ON.
 * Importing this hook also guarantees `@/lib/footprints` is loaded at startup so
 * `TaskManager.defineTask` is registered even on headless OS launches.
 */
export function useFootprintResume(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || Platform.OS === 'web') return;

    void resumeFootprintRecordingIfEnabled();
    void syncFootprintAggregates();
    void syncFootprintMatches();

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void resumeFootprintRecordingIfEnabled();
        void syncFootprintAggregates();
        void syncFootprintMatches();
      }
    });

    return () => {
      sub.remove();
    };
  }, [enabled]);
}

async function getLocationPermissionSnapshot(): Promise<{
  fgGranted: boolean;
  bgGranted: boolean;
}> {
  if (Platform.OS === 'web') {
    return { fgGranted: false, bgGranted: false };
  }
  try {
    const [fg, bg] = await Promise.all([
      Location.getForegroundPermissionsAsync(),
      Location.getBackgroundPermissionsAsync(),
    ]);
    return {
      fgGranted: Boolean(fg.granted),
      bgGranted: Boolean(bg.granted),
    };
  } catch {
    return { fgGranted: false, bgGranted: false };
  }
}

/**
 * Manages the My Page "Footprint & Steps" footprint-recording controls:
 * - Today's distance from on-device `daily_aggregates`
 * - Persisted recording toggle + platform permission flows (disclosure -> fg -> bg)
 * - Muted status notes for incomplete (when-in-use only) or denied states
 * - Local footprint data deletion
 */
export function useFootprints(enabled: boolean): UseFootprintsResult {
  const isSupported = Platform.OS !== 'web';
  const [isLoading, setIsLoading] = useState(true);
  const [isEnabled, setIsEnabled] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [todayDistanceM, setTodayDistanceM] = useState(0);
  const [permissionNote, setPermissionNote] = useState<FootprintPermissionNote>('none');
  const [showDisclosureModal, setShowDisclosureModal] = useState(false);
  const [showAlwaysUpgradeModal, setShowAlwaysUpgradeModal] = useState(false);

  const mountedRef = useRef(true);
  const deniedInSessionRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!enabled || !isSupported) {
      if (mountedRef.current) {
        setIsLoading(false);
      }
      return;
    }

    try {
      const [persistedEnabled, distanceM, perms] = await Promise.all([
        isFootprintEnabled(),
        getTodayDistanceMeters(),
        getLocationPermissionSnapshot(),
      ]);

      if (!mountedRef.current) return;

      setIsEnabled(persistedEnabled);
      setTodayDistanceM(distanceM);

      if (persistedEnabled) {
        deniedInSessionRef.current = false;
        if (!perms.fgGranted) {
          setPermissionNote('denied');
        } else if (!perms.bgGranted) {
          setPermissionNote('incomplete');
        } else {
          setPermissionNote('none');
        }
      } else if (deniedInSessionRef.current && !perms.fgGranted) {
        setPermissionNote('denied');
      } else {
        deniedInSessionRef.current = false;
        setPermissionNote('none');
      }
    } finally {
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [enabled, isSupported]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !isSupported) return;
    return subscribeFootprintUpdates(() => {
      void refresh();
    });
  }, [enabled, isSupported, refresh]);

  useEffect(() => {
    if (!enabled || !isSupported) return;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refresh();
      }
    });
    return () => sub.remove();
  }, [enabled, isSupported, refresh]);

  const startAfterForegroundGranted = useCallback(async () => {
    if (Platform.OS === 'ios') {
      await startFootprintRecording();
      const { bgGranted } = await getLocationPermissionSnapshot();
      if (!mountedRef.current) return;
      deniedInSessionRef.current = false;
      setIsEnabled(true);
      if (bgGranted) {
        setPermissionNote('none');
      } else {
        setPermissionNote('incomplete');
        setShowAlwaysUpgradeModal(true);
      }
      return;
    }

    // Android: request background permission after foreground is granted.
    let bgGranted = false;
    try {
      const currentBg = await Location.getBackgroundPermissionsAsync();
      if (currentBg.granted) {
        bgGranted = true;
      } else {
        const requestedBg = await Location.requestBackgroundPermissionsAsync();
        bgGranted = Boolean(requestedBg.granted);
      }
    } catch {
      bgGranted = false;
    }

    await startFootprintRecording();
    if (!mountedRef.current) return;
    deniedInSessionRef.current = false;
    setIsEnabled(true);
    setPermissionNote(bgGranted ? 'none' : 'incomplete');
  }, []);

  const onToggleRecording = useCallback(
    async (nextValue: boolean) => {
      if (!isSupported || isBusy) return;

      if (!nextValue) {
        setIsBusy(true);
        try {
          await stopFootprintRecording();
          if (mountedRef.current) {
            deniedInSessionRef.current = false;
            setIsEnabled(false);
            setPermissionNote('none');
          }
        } catch (err) {
          console.warn('[footprints] failed to stop recording:', err);
        } finally {
          if (mountedRef.current) {
            setIsBusy(false);
          }
        }
        return;
      }

      // Turning ON
      setIsBusy(true);
      try {
        const { fgGranted, bgGranted } = await getLocationPermissionSnapshot();
        if (!mountedRef.current) return;

        // Always show prominent disclosure before any system permission dialog.
        // On Android, also show disclosure before requesting background permission
        // even if foreground was previously granted on the Map tab.
        if (!fgGranted || (Platform.OS === 'android' && !bgGranted)) {
          setShowDisclosureModal(true);
          return;
        }

        await startAfterForegroundGranted();
      } catch (err) {
        console.warn('[footprints] failed to start recording:', err);
        if (mountedRef.current) {
          setIsEnabled(false);
        }
      } finally {
        if (mountedRef.current) {
          setIsBusy(false);
        }
      }
    },
    [isBusy, isSupported, startAfterForegroundGranted]
  );

  const onConfirmDisclosure = useCallback(async () => {
    setShowDisclosureModal(false);
    if (!isSupported || isBusy) return;

    setIsBusy(true);
    try {
      let fgPerm = await Location.getForegroundPermissionsAsync();
      if (!fgPerm.granted) {
        fgPerm = await Location.requestForegroundPermissionsAsync();
      }

      if (!mountedRef.current) return;

      if (!fgPerm.granted) {
        deniedInSessionRef.current = true;
        setIsEnabled(false);
        setPermissionNote('denied');
        return;
      }

      await startAfterForegroundGranted();
    } catch (err) {
      console.warn('[footprints] disclosure consent flow failed:', err);
      if (mountedRef.current) {
        deniedInSessionRef.current = true;
        setIsEnabled(false);
        setPermissionNote('denied');
      }
    } finally {
      if (mountedRef.current) {
        setIsBusy(false);
      }
    }
  }, [isBusy, isSupported, startAfterForegroundGranted]);

  const onCancelDisclosure = useCallback(() => {
    setShowDisclosureModal(false);
  }, []);

  const onConfirmAlwaysUpgrade = useCallback(async () => {
    setShowAlwaysUpgradeModal(false);
    if (!isSupported || isBusy) return;

    setIsBusy(true);
    try {
      const bgPerm = await Location.requestBackgroundPermissionsAsync();
      if (!mountedRef.current) return;
      setPermissionNote(bgPerm.granted ? 'none' : 'incomplete');
    } catch (err) {
      console.warn('[footprints] Always-upgrade request failed:', err);
      if (mountedRef.current) {
        setPermissionNote('incomplete');
      }
    } finally {
      if (mountedRef.current) {
        setIsBusy(false);
      }
    }
  }, [isBusy, isSupported]);

  const onDismissAlwaysUpgrade = useCallback(() => {
    setShowAlwaysUpgradeModal(false);
  }, []);

  const onDeleteAllData = useCallback(async () => {
    if (!isSupported || isBusy) return;

    setIsBusy(true);
    try {
      await deleteAllFootprintData();
      if (mountedRef.current) {
        deniedInSessionRef.current = false;
        setIsEnabled(false);
        setTodayDistanceM(0);
        setPermissionNote('none');
      }
    } catch (err) {
      console.warn('[footprints] failed to delete footprint data:', err);
    } finally {
      if (mountedRef.current) {
        setIsBusy(false);
      }
    }
  }, [isBusy, isSupported]);

  return {
    isLoading,
    isSupported,
    isEnabled,
    isBusy,
    todayDistanceM,
    permissionNote,
    showDisclosureModal,
    showAlwaysUpgradeModal,
    onToggleRecording,
    onConfirmDisclosure,
    onCancelDisclosure,
    onConfirmAlwaysUpgrade,
    onDismissAlwaysUpgrade,
    onDeleteAllData,
    refresh,
  };
}
