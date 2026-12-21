import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { FootprintPanel } from '@/components/map/FootprintPanel';
import { useMainMapFog } from '@/components/map/useMainMapFog';
import { useFootprintOverlay } from '@/components/map/useFootprintOverlay';
import { LocateErrorBanner } from '@/components/map/LocateErrorBanner';
import { Map2DView } from '@/components/map/Map2DView';
import { Map3DView } from '@/components/map/Map3DView';
import { MapHud } from '@/components/map/MapHud';
import { MapSearchPanel } from '@/components/map/MapSearchPanel';
import { SettingsButton } from '@/components/settings/SettingsButton';
import { RoutePanel } from '@/components/map/RoutePanel';
import { SpotCard } from '@/components/map/SpotCard';
import { WelcomeGuideBanner } from '@/components/map/WelcomeGuideBanner';
import {
  DEFAULT_CHECKIN_RADIUS_M,
  DEFAULT_MAP_CENTER,
  INITIAL_USER_ZOOM,
  MAP_3D_STYLE_LOAD_TIMEOUT_MS,
  SPOT_FOCUS_ZOOM,
} from '@/constants/map';
import { Colors } from '@/constants/theme';
import { useMapRoute } from '@/hooks/use-map-route';
import { useMapSearch } from '@/hooks/use-map-search';
import { useMapSpots } from '@/hooks/use-map-spots';
import { MYPAGE_QUERY_KEYS, useProfileSummary } from '@/hooks/use-mypage';
import { useDebugState } from '@/hooks/use-debug';
import { useUserLocation } from '@/hooks/use-user-location';
import { useWelcomeGuide } from '@/hooks/use-welcome-guide';
import { useI18n } from '@/i18n';
import { findMatchingSpotForMapJump } from '@/lib/facilities-api';
import { calculateDistanceMeters } from '@/lib/geo';
import { queryClient } from '@/lib/query-client';
import { playSound } from '@/lib/sound';
import { useAuthStore } from '@/stores/auth-store';
import type { MapJumpTarget } from '@/types/facilities';
import type {
  Coordinates,
  MapCameraFocusTarget,
  MapRenderMode,
  MapSpot,
  MapViewHandle,
  MapViewport,
} from '@/types/map';

const INITIAL_LOADING_TIMEOUT_MS = 20_000;
const SPOT_CARD_BOTTOM_INSET = 12;
const SPOT_CARD_VIEWPORT_MARGIN = 8;
const SPOT_CARD_MIN_HEIGHT = 120;

export default function MapScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const navigation = useNavigation();
  const { t } = useI18n();

  // Spec §6.1: persistent indicator while the staging debug mock location is in use.
  const { data: debugState } = useDebugState();
  const isMockLocationActive = Boolean(
    debugState && debugState.registered && debugState.on && debugState.mock_location
  );

  const {
    spots,
    spotsById,
    userBadges,
    hasLoadedBadges,
    itemEffects,
    isLoading,
    hasLoadedSpots,
    error,
    refetchAll,
  } = useMapSpots();

  // Initial loading overlay (Web #pageLoading): hide once spots AND player HUD profile have
  // settled (success or error), or after a 20s safety timeout. Never re-shown after hiding.
  const authStatus = useAuthStore((state) => state.status);
  const isSignedIn = authStatus === 'signedIn';
  const profileQuery = useProfileSummary(isSignedIn);
  const isSpotsSettled = !isLoading;
  // Guests: profile query is disabled and the HUD is hidden, so treat as settled.
  // 'unknown' auth means the session is still being restored, so keep waiting.
  const isHudSettled = authStatus === 'signedOut' || (isSignedIn && !profileQuery.isLoading);
  const [initialLoadingTimedOut, setInitialLoadingTimedOut] = useState<boolean>(false);
  const isInitialLoadingVisible =
    !initialLoadingTimedOut && !(isSpotsSettled && isHudSettled);

  useEffect(() => {
    if (!isInitialLoadingVisible) return;
    const timer = setTimeout(() => setInitialLoadingTimedOut(true), INITIAL_LOADING_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [isInitialLoadingVisible]);

  const { visible: showWelcomeGuide, dismiss: dismissWelcomeGuide } = useWelcomeGuide({
    userBadges,
    hasLoadedBadges,
  });

  const {
    userLocation,
    userCourseDeg,
    permissionState,
    canAskAgain,
    gpsStatusMessage,
    locateErrorBanner,
    isLocating,
    initialGeoResolved,
    requestCurrentLocation,
    dismissLocateError,
    openDeviceSettings,
  } = useUserLocation();

  const jumpParams = useLocalSearchParams<{
    spotId?: string;
    lat?: string;
    lng?: string;
    name?: string;
    focus?: string;
    jumpTs?: string;
  }>();

  const [selectedSpotId, setSelectedSpotId] = useState<number | null>(null);
  const clearSpot = useCallback(() => setSelectedSpotId(null), []);
  const fogCells = useMainMapFog();
  const footprints = useFootprintOverlay(spots, clearSpot);
  const { footprintsVisible, toggle, dismiss } = footprints;
  useEffect(() => {
    if (selectedSpotId !== null) dismiss();
  }, [selectedSpotId, dismiss]);

  const [focusTarget, setFocusTarget] = useState<MapCameraFocusTarget | null>(null);
  const [mapMode, setMapMode] = useState<MapRenderMode>('2d');
  const [is3DLoading, setIs3DLoading] = useState<boolean>(false);
  const [syncedViewport, setSyncedViewport] = useState<MapViewport | null>(null);
  const [mapCenterForList, setMapCenterForList] = useState<Coordinates>(() => ({
    lat: DEFAULT_MAP_CENTER[1],
    lng: DEFAULT_MAP_CENTER[0],
  }));
  const [mapAreaHeight, setMapAreaHeight] = useState<number>(0);
  const [searchPanelBottom, setSearchPanelBottom] = useState<number>(0);

  const hasFocusedOnceRef = useRef<boolean>(false);
  const isScreenFocusedRef = useRef<boolean>(true);
  const challengeableSpotIdsInRangeRef = useRef<Set<number>>(new Set());
  const lastHandledJumpKeyRef = useRef<string | null>(null);
  const isTogglingModeRef = useRef<boolean>(false);
  const map2DRef = useRef<MapViewHandle | null>(null);
  const map3DRef = useRef<MapViewHandle | null>(null);
  const latestViewportRef = useRef<MapViewport>({
    center: DEFAULT_MAP_CENTER,
    zoom: INITIAL_USER_ZOOM,
  });
  const viewportListTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isListOpenRef = useRef<boolean>(false);

  const getActiveViewport = useCallback(async (): Promise<MapViewport> => {
    const fallback = latestViewportRef.current;
    try {
      const activeRef = mapMode === '3d' ? map3DRef.current : map2DRef.current;
      const snapshot = await activeRef?.getViewport();
      if (snapshot) {
        latestViewportRef.current = snapshot;
        return snapshot;
      }
    } catch {
      // Fall back to latest cached viewport.
    }
    return fallback;
  }, [mapMode]);

  const {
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
  } = useMapRoute({
    userLocation,
    permissionState,
    gpsStatusMessage,
    mapMode,
    onSetFocusTarget: setFocusTarget,
  });

  // Auto-draw route on search submit hit when GPS is ON (matches Web map.js:3010-3021).
  const handleSearchMatched = useCallback(
    (primarySpot: MapSpot) => {
      if (!isGpsAvailableForRoute) return;
      void searchRouteToSpot(
        {
          spotId: primarySpot.spotId,
          name: primarySpot.name,
          lat: primarySpot.latitude,
          lng: primarySpot.longitude,
        },
        'foot',
        { fitBounds: true, silent: true }
      );
    },
    [isGpsAvailableForRoute, searchRouteToSpot]
  );

  const {
    keyword: searchKeyword,
    activeAreaFilter,
    areaCategories,
    areaFilteredSpots,
    listSpots,
    matchedSpotIds,
    isListOpen,
    isSearching,
    statusText: searchStatusText,
    onChangeKeyword,
    onClearKeyword,
    onSubmitSearch,
    onSelectAreaFilter,
    onToggleListOpen,
    onSelectNearbySpot,
    resetAreaFilterForExternalJump,
  } = useMapSearch({
    spots,
    isLoadingSpots: isLoading,
    selectedSpotId,
    userLocation,
    getActiveViewport,
    onSelectSpotId: setSelectedSpotId,
    onSetFocusTarget: setFocusTarget,
    onSearchMatched: handleSearchMatched,
    onClearRoute: clearRoute,
  });

  useEffect(() => {
    isListOpenRef.current = isListOpen;
  }, [isListOpen]);

  // Sync map center for nearby-list distance sorting when the list opens without GPS.
  useEffect(() => {
    if (!isListOpen || userLocation) return;
    const [lng, lat] = latestViewportRef.current.center;
    setMapCenterForList((prev) =>
      prev.lat === lat && prev.lng === lng ? prev : { lat, lng }
    );
  }, [isListOpen, userLocation]);

  useEffect(() => {
    return () => {
      if (viewportListTimerRef.current !== null) {
        clearTimeout(viewportListTimerRef.current);
      }
    };
  }, []);

  // Track latest viewport in a ref (zero re-renders during normal panning); only update
  // nearby-list center state with Web's 350ms debounce when GPS is absent and list is open.
  const handleViewportIdle = useCallback(
    (viewport: MapViewport) => {
      latestViewportRef.current = viewport;
      if (userLocation || !isListOpenRef.current) return;
      if (viewportListTimerRef.current !== null) {
        clearTimeout(viewportListTimerRef.current);
      }
      const [lng, lat] = viewport.center;
      viewportListTimerRef.current = setTimeout(() => {
        viewportListTimerRef.current = null;
        setMapCenterForList((prev) =>
          prev.lat === lat && prev.lng === lng ? prev : { lat, lng }
        );
      }, 350);
    },
    [userLocation]
  );

  // Parse facility-to-map jump params matching Web `readKankouJumpParams` (map.js:1168-1194).
  const pendingJump = useMemo<MapJumpTarget | null>(() => {
    const spotIdRaw = typeof jumpParams.spotId === 'string' ? jumpParams.spotId.trim() : '';
    const latRaw = typeof jumpParams.lat === 'string' ? jumpParams.lat.trim() : '';
    const lngRaw = typeof jumpParams.lng === 'string' ? jumpParams.lng.trim() : '';
    const nameRaw = typeof jumpParams.name === 'string' ? jumpParams.name.trim() : '';
    const focusRaw = typeof jumpParams.focus === 'string' ? jumpParams.focus.trim() : '';
    const jumpTsRaw = typeof jumpParams.jumpTs === 'string' ? jumpParams.jumpTs.trim() : '';

    const hasTarget = Boolean(spotIdRaw || (latRaw && lngRaw) || nameRaw);
    if (!hasTarget) return null;

    const spotId = spotIdRaw ? Number(spotIdRaw) : NaN;
    const lat = latRaw ? Number(latRaw) : NaN;
    const lng = lngRaw ? Number(lngRaw) : NaN;

    return {
      spotId: Number.isFinite(spotId) ? spotId : null,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      name: nameRaw,
      focus: focusRaw === '1' || focusRaw === 'true' || hasTarget,
      jumpKey: `${jumpTsRaw}|${spotIdRaw}|${latRaw}|${lngRaw}|${nameRaw}`,
    };
  }, [
    jumpParams.focus,
    jumpParams.jumpTs,
    jumpParams.lat,
    jumpParams.lng,
    jumpParams.name,
    jumpParams.spotId,
  ]);

  // Apply facility-to-map focus once spots are available (matching map.js:1246-1285).
  useEffect(() => {
    if (!pendingJump || !pendingJump.focus) return;
    if (lastHandledJumpKeyRef.current === pendingJump.jumpKey) return;
    if (!hasLoadedSpots) return;

    const matched = findMatchingSpotForMapJump(spots, spotsById, pendingJump);
    if (matched) {
      lastHandledJumpKeyRef.current = pendingJump.jumpKey;
      resetAreaFilterForExternalJump();
      // External navigation jump: apply the requested spot once spots load.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedSpotId(matched.spotId);
      setFocusTarget({
        lat: matched.latitude,
        lng: matched.longitude,
        zoom: SPOT_FOCUS_ZOOM,
        key: pendingJump.jumpKey,
      });
      return;
    }

    if (pendingJump.lat !== null && pendingJump.lng !== null) {
      lastHandledJumpKeyRef.current = pendingJump.jumpKey;
      resetAreaFilterForExternalJump();
      setFocusTarget({
        lat: pendingJump.lat,
        lng: pendingJump.lng,
        zoom: SPOT_FOCUS_ZOOM,
        key: pendingJump.jumpKey,
      });
    }
  }, [hasLoadedSpots, pendingJump, resetAreaFilterForExternalJump, spots, spotsById]);

  const selectedSpot =
    selectedSpotId !== null ? (spotsById.get(selectedSpotId) ?? null) : null;

  // Refresh spots/badges/item effects & player HUD when returning to the Map tab or foregrounding
  // the app (matches Web map.js `pageshow` / `visibilitychange` listeners, lines 3160-3182).
  useFocusEffect(
    useCallback(() => {
      isScreenFocusedRef.current = true;
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
      } else {
        void refetchAll();
        void queryClient.invalidateQueries({ queryKey: MYPAGE_QUERY_KEYS.profileSummary });
      }
      return () => {
        isScreenFocusedRef.current = false;
      };
    }, [refetchAll])
  );

  // Play `inRange` only at the moment a spot newly enters the challengeable radius
  // (matches Web map.js `updateChallengeableSpotDock` / `challengeableSpotIdsInRange`, PR #344).
  useEffect(() => {
    if (!userLocation || spots.length === 0) {
      return;
    }

    const nextInRangeSpotIds = new Set<number>();
    for (const spot of spots) {
      const distance = calculateDistanceMeters(
        userLocation.lat,
        userLocation.lng,
        spot.latitude,
        spot.longitude
      );
      const allowedRadius = spot.allowedRadiusM || DEFAULT_CHECKIN_RADIUS_M;
      if (distance <= allowedRadius) {
        nextInRangeSpotIds.add(spot.spotId);
      }
    }

    const prevInRangeSpotIds = challengeableSpotIdsInRangeRef.current;
    let enteredChallengeableRange = false;
    for (const spotId of nextInRangeSpotIds) {
      if (!prevInRangeSpotIds.has(spotId)) {
        enteredChallengeableRange = true;
        break;
      }
    }

    challengeableSpotIdsInRangeRef.current = nextInRangeSpotIds;
    if (enteredChallengeableRange && isScreenFocusedRef.current) {
      playSound('inRange');
    }
  }, [spots, userLocation]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refetchAll();
        void queryClient.invalidateQueries({ queryKey: MYPAGE_QUERY_KEYS.profileSummary });
      }
    });
    return () => subscription.remove();
  }, [refetchAll]);

  const handleSelectSpot = useCallback((spot: MapSpot | null) => {
    dismiss();
    setSelectedSpotId(spot ? spot.spotId : null);
  }, [dismiss]);

  const handleSearchRouteFromSpotCard = useCallback(
    async (spot: MapSpot) => {
      const ok = await searchRouteToSpot(
        {
          spotId: spot.spotId,
          name: spot.name,
          lat: spot.latitude,
          lng: spot.longitude,
        },
        undefined,
        { fitBounds: true, silent: false }
      );
      if (ok) {
        // Close SpotCard after route succeeds so the route line, midpoint pill,
        // and RoutePanel are unobstructed; the destination pin remains enlarged.
        setSelectedSpotId(null);
      }
    },
    [searchRouteToSpot]
  );

  const handleSelectRouteProfile = useCallback(
    (profile: 'foot' | 'bike' | 'car') => {
      void selectRouteProfile(profile);
    },
    [selectRouteProfile]
  );

  const handleConsumeFocusTarget = useCallback((key: string) => {
    setFocusTarget((prev) => (prev && prev.key === key ? null : prev));
  }, []);

  // Unlock the 3D toggle if the remote style load event is delayed on slow networks.
  useEffect(() => {
    if (mapMode !== '3d' || !is3DLoading) return;
    const timer = setTimeout(() => {
      setIs3DLoading(false);
    }, MAP_3D_STYLE_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [mapMode, is3DLoading]);

  const handle3DStyleReady = useCallback(() => {
    setIs3DLoading(false);
  }, []);

  const handle3DStyleError = useCallback(() => {
    setIs3DLoading(false);
    setMapMode('2d');
    Alert.alert(t('common.error'), t('map.mode3dLoadError'));
  }, [t]);

  // Toggle between 2D and 3D preserving center, zoom, and selected spot (matches map.js:4489-4582).
  const handleToggleMapMode = useCallback(async () => {
    if (isTogglingModeRef.current || is3DLoading) return;
    isTogglingModeRef.current = true;
    try {
      const fallbackViewport: MapViewport = syncedViewport ?? {
        center: DEFAULT_MAP_CENTER,
        zoom: INITIAL_USER_ZOOM,
      };
      if (mapMode === '2d') {
        const currentViewport = (await map2DRef.current?.getViewport()) ?? fallbackViewport;
        setSyncedViewport(currentViewport);
        setIs3DLoading(true);
        setMapMode('3d');
      } else {
        const currentViewport = (await map3DRef.current?.getViewport()) ?? fallbackViewport;
        setSyncedViewport(currentViewport);
        setIs3DLoading(false);
        setMapMode('2d');
      }
    } finally {
      isTogglingModeRef.current = false;
    }
  }, [is3DLoading, mapMode, syncedViewport]);

  // Place 2D / 3D toggle at the right edge of the top header (matches map.js:3763-3818).
  useEffect(() => {
    const is3DActive = mapMode === '3d';
    const buttonLabel = is3DLoading
      ? t('map.mode3dLoading')
      : is3DActive
        ? t('map.mode2dLabel')
        : t('map.mode3dLabel');
    const isBlueActive = is3DActive && !is3DLoading;

    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerButtons}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: footprintsVisible }}
            onPress={toggle}
            style={({ pressed }) => [
              styles.modeToggleButton,
              footprintsVisible
                ? styles.modeToggleButtonActive
                : {
                    backgroundColor: isDark ? colors.backgroundElement : '#FFFFFF',
                    borderColor: isDark ? colors.border : '#CBD5E1',
                  },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[
              styles.modeToggleButtonText,
              { color: footprintsVisible ? '#FFFFFF' : isDark ? colors.text : '#334155' },
            ]}>
              {t('footprints.toggle')}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('map.toggle3dA11y')}
            accessibilityState={{
              selected: is3DActive,
              busy: is3DLoading,
              disabled: is3DLoading,
            }}
            disabled={is3DLoading}
            onPress={() => void handleToggleMapMode()}
            hitSlop={6}
            style={({ pressed }) => [
              styles.modeToggleButton,
              isBlueActive
                ? styles.modeToggleButtonActive
                : {
                    backgroundColor: isDark ? colors.backgroundElement : '#FFFFFF',
                    borderColor: isDark ? colors.border : '#CBD5E1',
                  },
              is3DLoading && styles.modeToggleButtonLoading,
              pressed && !is3DLoading && styles.pressed,
            ]}
          >
            <Text
              style={[
                styles.modeToggleButtonText,
                {
                  color: isBlueActive
                    ? '#FFFFFF'
                    : isDark
                      ? colors.text
                      : '#334155',
                },
              ]}
            >
              {buttonLabel}
            </Text>
          </Pressable>
          <SettingsButton />
        </View>
      ),
    });
  }, [
    colors.backgroundElement,
    colors.border,
    colors.text,
    footprintsVisible,
    toggle,
    handleToggleMapMode,
    is3DLoading,
    isDark,
    mapMode,
    navigation,
    t,
  ]);

  const handleOpenQuiz = useCallback(
    ({
      spot,
      mode,
      userLocation: activePos,
    }: {
      spot: MapSpot;
      mode: 'challenge' | 'peek';
      userLocation: Coordinates | null;
    }) => {
      const params: Record<string, string> = {
        spot_id: String(spot.spotId),
        name: spot.name,
        mode,
      };
      if (activePos) {
        params.lat = String(activePos.lat);
        params.lng = String(activePos.lng);
      }
      router.push({ pathname: '/quiz', params });
    },
    []
  );

  const active3DInitialViewport: MapViewport = syncedViewport ?? {
    center: DEFAULT_MAP_CENTER,
    zoom: INITIAL_USER_ZOOM,
  };

  const hasVisibleRoutePanel = !selectedSpot && Boolean(activeRoute || routeStatusText);
  const routeDestinationSpotId = activeRoute?.destination.spotId ?? null;
  const bottomControlsOffset = hasVisibleRoutePanel ? 124 : 0;

  const handleMapAreaLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = Math.floor(event.nativeEvent.layout.height);
    setMapAreaHeight((prev) => (prev === nextHeight ? prev : nextHeight));
  }, []);

  const handleSearchPanelLayout = useCallback((event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    const nextBottom = Math.ceil(y + height);
    setSearchPanelBottom((prev) => (prev === nextBottom ? prev : nextBottom));
  }, []);

  // Keep SpotCard strictly within mapArea and below MapSearchPanel (8pt clearance)
  // so its header (spot name) is never clipped or obscured even after async content growth
  // (e.g. inline route banner after search) or search panel expansion (RN follow-up #383).
  const spotCardMaxHeight = useMemo(() => {
    if (mapAreaHeight <= 0) return undefined;
    const maxInMapArea = Math.max(
      0,
      mapAreaHeight - SPOT_CARD_BOTTOM_INSET - SPOT_CARD_VIEWPORT_MARGIN
    );
    const topClearance = Math.max(
      SPOT_CARD_VIEWPORT_MARGIN,
      searchPanelBottom + SPOT_CARD_VIEWPORT_MARGIN
    );
    const availableBelowSearch = Math.max(
      0,
      mapAreaHeight - SPOT_CARD_BOTTOM_INSET - topClearance
    );
    return Math.min(maxInMapArea, Math.max(SPOT_CARD_MIN_HEIGHT, availableBelowSearch));
  }, [mapAreaHeight, searchPanelBottom]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Player HUD bar at top of map (matches html/map.html #player-hud) */}
      <MapHud />

      <View style={styles.mapArea} onLayout={handleMapAreaLayout}>
        {mapMode === '3d' ? (
          <Map3DView
            ref={map3DRef}
            fogCells={fogCells}
            footprintOverlay={footprints.overlay}
            spots={areaFilteredSpots}
            spotsById={spotsById}
            selectedSpot={selectedSpot}
            highlightedSpotIds={matchedSpotIds}
            routeDestinationSpotId={routeDestinationSpotId}
            routeGeoJson={routeGeoJson}
            routeMidpointLabel={routeMidpointLabel}
            bottomControlsOffset={bottomControlsOffset}
            focusTarget={focusTarget}
            initialViewport={active3DInitialViewport}
            userLocation={userLocation}
            userCourseDeg={userCourseDeg}
            isLocating={isLocating}
            onSelectSpot={handleSelectSpot}
            onRequestLocate={requestCurrentLocation}
            onToggleFootBikeRoute={toggleFootBikeRoute}
            onConsumeFocusTarget={handleConsumeFocusTarget}
            onViewportIdle={handleViewportIdle}
            onStyleReady={handle3DStyleReady}
            onStyleError={handle3DStyleError}
          />
        ) : (
          <Map2DView
            ref={map2DRef}
            fogCells={fogCells}
            footprintOverlay={footprints.overlay}
            spots={areaFilteredSpots}
            spotsById={spotsById}
            hasLoadedSpots={hasLoadedSpots}
            selectedSpot={selectedSpot}
            highlightedSpotIds={matchedSpotIds}
            routeDestinationSpotId={routeDestinationSpotId}
            routeGeoJson={routeGeoJson}
            routeMidpointLabel={routeMidpointLabel}
            bottomControlsOffset={bottomControlsOffset}
            focusTarget={focusTarget}
            restoredViewport={syncedViewport}
            userLocation={userLocation}
            userCourseDeg={userCourseDeg}
            initialGeoResolved={initialGeoResolved}
            isLocating={isLocating}
            onSelectSpot={handleSelectSpot}
            onRequestLocate={requestCurrentLocation}
            onToggleFootBikeRoute={toggleFootBikeRoute}
            onConsumeFocusTarget={handleConsumeFocusTarget}
            onViewportIdle={handleViewportIdle}
          />
        )}

        {footprintsVisible ? (
          <FootprintPanel top={searchPanelBottom + 8} footprints={footprints} spotsLoading={isLoading} />
        ) : null}

        {/* Map search panel overlay (matches html/map.html .search-panel) */}
        <MapSearchPanel
          keyword={searchKeyword}
          activeAreaFilter={activeAreaFilter}
          areaCategories={areaCategories}
          listSpots={listSpots}
          statusText={searchStatusText}
          isListOpen={isListOpen}
          isSearching={isSearching}
          userLocation={userLocation}
          mapCenter={mapCenterForList}
          onChangeKeyword={onChangeKeyword}
          onClearKeyword={onClearKeyword}
          onSubmitSearch={onSubmitSearch}
          onSelectAreaFilter={onSelectAreaFilter}
          onToggleListOpen={onToggleListOpen}
          onSelectNearbySpot={onSelectNearbySpot}
          onLayout={handleSearchPanelLayout}
        />

        {/* Initial loading overlay (matches Web #pageLoading) */}
        {isInitialLoadingVisible ? (
          <View
            accessibilityRole="progressbar"
            accessibilityLabel={t('common.loadingA11y')}
            style={[
              styles.initialLoadingOverlay,
              {
                backgroundColor: isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.92)',
              },
            ]}
          >
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={[styles.loadingText, { color: colors.text }]}>{t('common.loading')}</Text>
          </View>
        ) : null}

        {/* Spots fetch error banner with retry */}
        {error && spots.length === 0 ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.errorBanner,
              {
                backgroundColor: colors.errorBackground,
                borderColor: colors.errorBorder,
              },
            ]}
          >
            <Text style={[styles.errorText, { color: colors.error }]}>
              {t('map.spotsFetchError')}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void refetchAll()}
              style={({ pressed }) => [
                styles.retryButton,
                { borderColor: colors.error },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.retryButtonText, { color: colors.error }]}>
                {t('common.retry')}
              </Text>
            </Pressable>
          </View>
        ) : null}

        {/* Persistent debug mock-location banner (staging debug mode only; display-only) */}
        {isMockLocationActive ? (
          <View
            pointerEvents="none"
            accessibilityRole="alert"
            style={styles.mockBanner}
          >
            <Text style={styles.mockBannerText}>{t('mypage.debugMockActiveBanner')}</Text>
          </View>
        ) : null}

        {/* Persistent location error banner (matches #locate-error) */}
        {locateErrorBanner ? (
          <LocateErrorBanner
            banner={locateErrorBanner}
            canAskAgain={canAskAgain}
            onDismiss={dismissLocateError}
            onRetry={requestCurrentLocation}
            onOpenSettings={openDeviceSettings}
          />
        ) : null}

        {/* First-login welcome guidance banner (hidden while SpotCard or RoutePanel is open) */}
        {showWelcomeGuide && !selectedSpot && !hasVisibleRoutePanel ? (
          <WelcomeGuideBanner onDismiss={dismissWelcomeGuide} />
        ) : null}

        {/* Floating bottom route panel matching Web #route-panel (shown whenever SpotCard is closed) */}
        {hasVisibleRoutePanel ? (
          <RoutePanel
            activeRoute={activeRoute}
            statusText={routeStatusText}
            isSearching={isSearchingRoute}
            onSelectProfile={handleSelectRouteProfile}
            onClear={clearRoute}
          />
        ) : null}

        {/* Selected spot popup card */}
        {selectedSpot ? (
          <SpotCard
            spot={selectedSpot}
            userLocation={userLocation}
            permissionState={permissionState}
            gpsStatusMessage={gpsStatusMessage}
            itemEffects={itemEffects}
            isGpsAvailableForRoute={isGpsAvailableForRoute}
            isRouteSearching={isSearchingRoute}
            activeRoute={activeRoute}
            routeStatusText={routeStatusText}
            maxHeight={spotCardMaxHeight}
            onClose={() => setSelectedSpotId(null)}
            onSearchRoute={handleSearchRouteFromSpotCard}
            onViewRoutePanel={() => setSelectedSpotId(null)}
            onClearRoute={clearRoute}
            onOpenQuiz={handleOpenQuiz}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  mapArea: {
    flex: 1,
    position: 'relative',
  },
  initialLoadingOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    zIndex: 50,
    elevation: 50,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '600',
  },
  errorBanner: {
    position: 'absolute',
    bottom: 20,
    left: 12,
    right: 108,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  errorText: {
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  retryButton: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  retryButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
  mockBanner: {
    position: 'absolute',
    bottom: 76,
    left: 12,
    right: 108,
    alignSelf: 'flex-start',
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: '#F59E0B',
    backgroundColor: 'rgba(254, 243, 199, 0.96)',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  mockBannerText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#92400E',
  },
  headerButtons: { flexDirection: 'row', alignItems: 'center' },
  modeToggleButton: {
    minHeight: 30,
    paddingVertical: 6,
    minWidth: 48,
    paddingHorizontal: 10,
    marginRight: 12,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeToggleButtonActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  modeToggleButtonLoading: {
    opacity: 0.72,
  },
  modeToggleButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
