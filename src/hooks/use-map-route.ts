import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';

import {
  ROUTE_FIT_MAX_ZOOM_3D,
  ROUTE_FIT_PADDING_2D,
  ROUTE_FIT_PADDING_3D,
  ROUTE_REFRESH_MIN_DISTANCE_M,
  ROUTE_REFRESH_MIN_INTERVAL_MS,
} from '@/constants/map';
import type { LocationPermissionState } from '@/hooks/use-user-location';
import { useI18n } from '@/i18n';
import { calculateDistanceMeters } from '@/lib/geo';
import {
  buildRouteTimeLabelText,
  computeRouteBounds,
  computeRouteMidpoint,
  fetchAllProfileRoutes,
  RouteNotFoundError,
} from '@/lib/route-api';
import type {
  ActiveRouteState,
  Coordinates,
  MapCameraFocusTarget,
  MapRenderMode,
  RouteDestination,
  RouteMidpointLabel,
  RouteProfile,
} from '@/types/map';

export interface SearchRouteOptions {
  fitBounds?: boolean;
  silent?: boolean;
}

export interface UseMapRouteParams {
  userLocation: Coordinates | null;
  permissionState: LocationPermissionState;
  gpsStatusMessage: string | null;
  mapMode: MapRenderMode;
  onSetFocusTarget: (target: MapCameraFocusTarget) => void;
}

export interface UseMapRouteResult {
  activeRoute: ActiveRouteState | null;
  routeStatusText: string;
  isSearchingRoute: boolean;
  isGpsAvailableForRoute: boolean;
  routeGeoJson: GeoJSON.Feature<GeoJSON.LineString> | null;
  routeMidpointLabel: RouteMidpointLabel | null;
  searchRouteToSpot: (
    destination: RouteDestination,
    profile?: RouteProfile,
    options?: SearchRouteOptions
  ) => Promise<boolean>;
  selectRouteProfile: (profile: RouteProfile) => Promise<boolean>;
  toggleFootBikeRoute: () => void;
  clearRoute: () => void;
}

/**
 * Manages route search, route line GeoJSON, midpoint time label, profile switching,
 * and movement auto-refresh with full Web parity (`html/script/map/map.js:392-911`).
 */
export function useMapRoute({
  userLocation,
  permissionState,
  gpsStatusMessage,
  mapMode,
  onSetFocusTarget,
}: UseMapRouteParams): UseMapRouteResult {
  const { t } = useI18n();

  const [activeRoute, setActiveRoute] = useState<ActiveRouteState | null>(null);
  const [routeStatusText, setRouteStatusText] = useState<string>('');
  const [isSearchingRoute, setIsSearchingRoute] = useState<boolean>(false);

  const activeRouteRef = useRef<ActiveRouteState | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const searchInProgressRef = useRef<boolean>(false);
  const focusSeqRef = useRef<number>(0);

  useEffect(() => {
    activeRouteRef.current = activeRoute;
  }, [activeRoute]);

  // Matches Web `isGpsOnForRoute` (map.js:427-436): valid coordinates + no active GPS error/denial.
  const isGpsAvailableForRoute = Boolean(
    userLocation &&
      Number.isFinite(userLocation.lat) &&
      Number.isFinite(userLocation.lng) &&
      !gpsStatusMessage &&
      permissionState !== 'denied'
  );

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  const clearRoute = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    searchInProgressRef.current = false;
    activeRouteRef.current = null;
    setIsSearchingRoute(false);
    setActiveRoute(null);
    setRouteStatusText('');
  }, []);

  const searchRouteToSpot = useCallback(
    async (
      destination: RouteDestination,
      requestedProfile?: RouteProfile,
      options: SearchRouteOptions = {}
    ): Promise<boolean> => {
      const { fitBounds = true, silent = false } = options;

      if (!isGpsAvailableForRoute || !userLocation) {
        if (!silent) {
          Alert.alert(t('route.panelTitleFallback'), t('route.gpsOffAlert'));
        }
        return false;
      }

      if (!Number.isFinite(destination.lat) || !Number.isFinite(destination.lng)) {
        return false;
      }

      const origin: Coordinates = { lat: userLocation.lat, lng: userLocation.lng };
      const profile: RouteProfile =
        requestedProfile ?? activeRouteRef.current?.profile ?? 'foot';

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const abortController = new AbortController();
      abortControllerRef.current = abortController;
      searchInProgressRef.current = true;
      setIsSearchingRoute(true);

      // Keep previous drawn route visible while loading, updating only destination/profile in panel
      // (matches Web map.js:736-752).
      const current = activeRouteRef.current;
      const previousRoute = current?.geojson ? current : null;

      if (previousRoute) {
        const loadingRoute: ActiveRouteState = {
          ...previousRoute,
          destination,
          profile,
        };
        activeRouteRef.current = loadingRoute;
        setActiveRoute(loadingRoute);
      } else {
        const placeholderRoute: ActiveRouteState = {
          destination,
          profile,
          geojson: null,
          distanceM: 0,
          durationSec: 0,
          routesByProfile: {},
          origin,
          fetchedAt: 0,
        };
        activeRouteRef.current = placeholderRoute;
        setActiveRoute(placeholderRoute);
      }
      setRouteStatusText(t('route.searchingStatus'));

      try {
        const { routesByProfile, errorsByProfile } = await fetchAllProfileRoutes(
          origin,
          destination,
          abortController.signal
        );
        if (abortController.signal.aborted) {
          return false;
        }

        const selectedRoute = routesByProfile[profile];
        if (!selectedRoute) {
          const profileErr = errorsByProfile[profile];
          if (profileErr instanceof RouteNotFoundError) {
            throw profileErr;
          }
          throw new Error('ROUTE_FETCH_FAILED');
        }

        const geojson: GeoJSON.Feature<GeoJSON.LineString> = {
          type: 'Feature',
          properties: {},
          geometry: selectedRoute.geometry,
        };

        const nextRoute: ActiveRouteState = {
          destination,
          profile,
          geojson,
          distanceM: selectedRoute.distanceM,
          durationSec: selectedRoute.durationSec,
          routesByProfile,
          origin,
          fetchedAt: Date.now(),
        };

        activeRouteRef.current = nextRoute;
        setActiveRoute(nextRoute);
        setRouteStatusText('');

        if (fitBounds) {
          const bounds = computeRouteBounds(selectedRoute.geometry.coordinates);
          if (bounds) {
            focusSeqRef.current += 1;
            onSetFocusTarget({
              lat: destination.lat,
              lng: destination.lng,
              bounds,
              padding: mapMode === '3d' ? ROUTE_FIT_PADDING_3D : ROUTE_FIT_PADDING_2D,
              maxZoom: mapMode === '3d' ? ROUTE_FIT_MAX_ZOOM_3D : undefined,
              key: `route-fit:${Date.now()}:${focusSeqRef.current}`,
            });
          }
        }

        return true;
      } catch (err) {
        if (
          abortController.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError')
        ) {
          return false;
        }

        activeRouteRef.current = previousRoute;
        setActiveRoute(previousRoute);
        setRouteStatusText(previousRoute ? t('route.updateErrorStatus') : '');

        if (!silent) {
          const message =
            err instanceof RouteNotFoundError
              ? t('route.notFoundAlert')
              : t('route.searchErrorAlert');
          Alert.alert(t('route.panelTitleFallback'), message);
        }
        return false;
      } finally {
        if (abortControllerRef.current === abortController) {
          searchInProgressRef.current = false;
          setIsSearchingRoute(false);
        }
      }
    },
    [isGpsAvailableForRoute, mapMode, onSetFocusTarget, t, userLocation]
  );

  // Switch between cached foot / bike / car routes without re-fetching (matches map.js:861-892).
  const selectRouteProfile = useCallback(
    async (profile: RouteProfile): Promise<boolean> => {
      const current = activeRouteRef.current;
      if (!current) return false;

      if (!isGpsAvailableForRoute) {
        Alert.alert(t('route.panelTitleFallback'), t('route.gpsOffRetryAlert'));
        return false;
      }

      const profileRoute = current.routesByProfile[profile];
      if (!profileRoute) {
        return searchRouteToSpot(current.destination, profile, {
          fitBounds: true,
          silent: false,
        });
      }

      if (profile === current.profile) return true;

      const updated: ActiveRouteState = {
        ...current,
        profile,
        geojson: {
          type: 'Feature',
          properties: {},
          geometry: profileRoute.geometry,
        },
        distanceM: profileRoute.distanceM,
        durationSec: profileRoute.durationSec,
      };
      activeRouteRef.current = updated;
      setActiveRoute(updated);
      setRouteStatusText('');
      return true;
    },
    [isGpsAvailableForRoute, searchRouteToSpot, t]
  );

  // Tap on-route midpoint time pill toggles foot <-> bike (matches map.js:681-685, 905-909).
  const toggleFootBikeRoute = useCallback(() => {
    const current = activeRouteRef.current;
    if (!current) return;
    const nextProfile: RouteProfile = current.profile === 'foot' ? 'bike' : 'foot';
    void selectRouteProfile(nextProfile);
  }, [selectRouteProfile]);

  // Auto-refresh active route when user moves >= 50m after >= 20s (matches map.js:841-858).
  useEffect(() => {
    const current = activeRouteRef.current;
    if (!current?.geojson || searchInProgressRef.current || !isGpsAvailableForRoute || !userLocation) {
      return;
    }

    const movedM = calculateDistanceMeters(
      current.origin.lat,
      current.origin.lng,
      userLocation.lat,
      userLocation.lng
    );
    const elapsedMs = Date.now() - current.fetchedAt;

    if (movedM >= ROUTE_REFRESH_MIN_DISTANCE_M && elapsedMs >= ROUTE_REFRESH_MIN_INTERVAL_MS) {
      void searchRouteToSpot(current.destination, current.profile, {
        fitBounds: false,
        silent: true,
      });
    }
  }, [isGpsAvailableForRoute, searchRouteToSpot, userLocation]);

  const routeGeoJson = activeRoute?.geojson ?? null;

  const routeMidpointLabel = useMemo<RouteMidpointLabel | null>(() => {
    if (!activeRoute?.geojson?.geometry?.coordinates?.length) {
      return null;
    }
    const labelText = buildRouteTimeLabelText(activeRoute.routesByProfile, t);
    if (!labelText) return null;
    const midpoint = computeRouteMidpoint(activeRoute.geojson.geometry.coordinates);
    if (!midpoint) return null;
    return { text: labelText, lngLat: midpoint };
  }, [activeRoute, t]);

  return {
    activeRoute,
    routeStatusText,
    isSearchingRoute,
    isGpsAvailableForRoute,
    routeGeoJson,
    routeMidpointLabel,
    searchRouteToSpot,
    selectRouteProfile,
    toggleFootBikeRoute,
    clearRoute,
  };
}
