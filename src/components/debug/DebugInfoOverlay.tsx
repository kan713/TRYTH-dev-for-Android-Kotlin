import Constants from 'expo-constants';
import * as Location from 'expo-location';
import * as Updates from 'expo-updates';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDebugState } from '@/hooks/use-debug';
import { getBreadcrumbs, subscribeBreadcrumbs } from '@/lib/breadcrumbs';
import { useMapSpots } from '@/hooks/use-map-spots';
import { getRecentApiErrors, subscribeApiErrorLog } from '@/lib/api-error-log';
import { isStoreBuild } from '@/lib/build-channel';
import type { DebugStateRegisteredResponse } from '@/lib/debug-api';
import { calculateDistanceMeters } from '@/lib/geo';

interface Position {
  lat: number;
  lng: number;
  accuracy?: number | null;
}

function formatPosition({ lat, lng, accuracy }: Position) {
  const suffix = accuracy != null && Number.isFinite(accuracy) ? ` ±${Math.round(accuracy)}m` : '';
  return `${lat.toFixed(6)}, ${lng.toFixed(6)}${suffix}`;
}

function useRealGps() {
  const [fix, setFix] = useState<Position | null>(null);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    let active = true;
    let subscription: Location.LocationSubscription | undefined;

    async function start() {
      const permission = await Location.getForegroundPermissionsAsync();
      if (!active) return;
      if (!permission.granted) {
        setDenied(permission.status === 'denied');
        return;
      }
      subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 1000, distanceInterval: 0 },
        ({ coords }) => {
          if (active) {
            setFix({ lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy });
          }
        }
      );
      if (!active) subscription.remove();
    }

    // Leave GPS unavailable if location services fail.
    void start().catch(() => {});
    return () => {
      active = false;
      subscription?.remove();
    };
  }, []);

  return { fix, denied };
}

function RecentBreadcrumbs() {
  const crumbs = useSyncExternalStore(subscribeBreadcrumbs, getBreadcrumbs, getBreadcrumbs);
  if (crumbs.length === 0) return <Text style={styles.line}>LOG: -</Text>;
  return (
    <>
      {crumbs.slice(-6).map((c, i) => (
        <Text key={`${c.at}-${i}`} style={styles.line}>
          {`LOG: ${new Date(c.at).toTimeString().slice(0, 8)} ${c.name}`}
        </Text>
      ))}
    </>
  );
}

function LatestError() {
  const [error] = useSyncExternalStore(subscribeApiErrorLog, getRecentApiErrors, getRecentApiErrors);
  let line = 'ERR: -';
  if (error) {
    const { at, method, path, status, kind, message } = error;
    const time = new Date(at).toTimeString().slice(0, 8);
    line = `ERR: ${time} ${method} ${path} ${status ?? kind} ${message}`;
  }
  return <Text style={styles.line}>{line.replace(/[\r\n]+/g, ' ').slice(0, 72)}</Text>;
}

function OverlayContent({ state }: { state: DebugStateRegisteredResponse }) {
  const { bottom } = useSafeAreaInsets();
  const { fix, denied } = useRealGps();
  const { spots } = useMapSpots();
  const { mock_location: mock, user, environment, server_time } = state;
  const position = mock ?? fix;
  let near = '-';
  let closest = Infinity;
  if (position) {
    for (const spot of spots) {
      const distance = calculateDistanceMeters(
        position.lat, position.lng, spot.latitude, spot.longitude
      );
      if (distance < closest) {
        closest = distance;
        near = `#${spot.spotId} ${spot.name} (${Math.round(distance)}m)`;
      }
    }
  }

  const app = [
    Constants.expoConfig?.version,
    Constants.nativeBuildVersion && `(${Constants.nativeBuildVersion})`,
    Updates.channel && `ch:${Updates.channel}`,
    Updates.runtimeVersion && `rt:${Updates.runtimeVersion}`,
    Updates.updateId && `upd:${Updates.updateId.slice(0, 8)}`,
  ].filter(Boolean).join(' ');

  return (
    <View pointerEvents="none" style={[styles.overlay, { bottom: bottom + 88 }]}>
      {position ? (
        <View style={styles.row}>
          <Text style={styles.line}>POS: </Text>
          <Text style={[styles.badge, { backgroundColor: mock ? '#F59E0B' : '#22C55E' }]}>
            {mock ? 'MOCK' : 'GPS'}
          </Text>
          <Text style={styles.line}> {formatPosition(position)}</Text>
        </View>
      ) : (
        <Text style={styles.line}>POS: -{denied ? ' (no permission)' : ''}</Text>
      )}
      {mock && <Text style={styles.line}>GPS: {fix ? formatPosition(fix) : '-'}</Text>}
      <Text style={styles.line}>NEAR: {near}</Text>
      <Text style={styles.line}>
        {`USR: #${user.id} ${user.name ?? '-'} <${user.email}>`}
        {user.providers.length ? ` [${user.providers.join(',')}]` : ''}
      </Text>
      <Text style={styles.line}>
        ENV: {environment} | SVR: {server_time.replace(/\.\d+/, '')}
      </Text>
      <Text style={styles.line}>APP: {app || '-'}</Text>
      <LatestError />
      <RecentBreadcrumbs />
    </View>
  );
}

/** Mount live diagnostics only during an active debug session. */
export function DebugInfoOverlay() {
  const { data } = useDebugState();
  if (isStoreBuild() || !data?.registered || !data.on) return null;
  return <OverlayContent state={data} />;
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 8,
    zIndex: 50,
    elevation: 50,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
    maxWidth: '92%',
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  line: {
    fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }),
    fontSize: 11,
    lineHeight: 15,
    color: '#F1F5F9',
  },
  badge: {
    borderRadius: 3,
    paddingHorizontal: 4,
    color: '#0F172A',
    fontWeight: 'bold',
    fontSize: 9,
  },
});
