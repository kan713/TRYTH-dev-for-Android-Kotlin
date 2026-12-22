import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  type ImageEntry,
  Images,
  Layer,
  Map,
  type MapRef,
  Marker,
  type PressEventWithFeatures,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import { SymbolView } from 'expo-symbols';
import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  type NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import {
  UserAvatarMarker,
  type UserAvatarMarkerHandle,
} from '@/components/map/UserAvatarMarker';
import {
  BADGE_FALLBACK_ICON_ID,
  BADGE_PIN_BORDER_COLOR,
  BADGE_PIN_CIRCLE_RADIUS,
  BADGE_PIN_ICON_SCALE,
  BADGE_PIN_SELECTED_BORDER_COLOR,
  BADGE_PIN_SELECTED_CIRCLE_RADIUS,
  BADGE_PIN_SELECTED_ICON_SCALE,
  CAMERA_ANIMATION_DURATION_MS,
  DEFAULT_CHECKIN_RADIUS_M,
  DEFAULT_PIN_ICON_ID,
  DEFAULT_PIN_ICON_SIZE,
  FIT_BOUNDS_PADDING,
  LOCATE_CENTER_ZOOM,
  MAP_3D_BACKGROUND_COLOR,
  MAP_3D_BUILDINGS_COLOR,
  MAP_3D_BUILDINGS_LAYER_ID,
  MAP_3D_BUILDINGS_MIN_ZOOM,
  MAP_3D_BUILDINGS_OPACITY,
  MAP_3D_DEFAULT_BEARING,
  MAP_3D_DEFAULT_PITCH,
  MAP_3D_MAX_ZOOM,
  MAP_3D_MIN_ZOOM,
  MAP_3D_USER_RANGE_FILL_COLOR,
  MAP_3D_USER_RANGE_FILL_OPACITY,
  MAP_3D_USER_RANGE_LINE_COLOR,
  MAP_3D_USER_RANGE_LINE_OPACITY,
  OPENFREEMAP_BUILDING_SOURCE_LAYER,
  OPENFREEMAP_FIRST_SYMBOL_LAYER_ID,
  OPENFREEMAP_LIBERTY_STYLE_URL,
  OPENFREEMAP_VECTOR_SOURCE_ID,
  ROUTE_LINE_CASING_COLOR,
  ROUTE_LINE_CASING_OPACITY,
  ROUTE_LINE_CASING_WIDTH,
  ROUTE_LINE_MAIN_COLOR,
  ROUTE_LINE_MAIN_OPACITY,
  ROUTE_LINE_MAIN_WIDTH,
  SELECTED_PIN_ICON_SIZE,
  SPOT_FOCUS_ZOOM,
  MAIN_FOG_BELOW_LAYER_ID,
  ZOOM_CONTROL_STEP,
} from '@/constants/map';
import { useCustomMapStyle } from './useCustomMapStyle';
import { timeBlendAt } from './brightnessModel';
import { gradeColor } from './timePalette';
import { MainMapBrightness } from './MainMapBrightness';
import { MainMapFog, useFogViewport } from './MainMapFog';
import type { FogCell } from './fogGeometry';
import { recordBreadcrumb } from '@/lib/breadcrumbs';
import { FootprintOverlay, type FootprintOverlayData } from '@/components/map/FootprintOverlay';
import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { normalizeHeadingDeg } from '@/lib/avatar-marker';
import { createRangeCircleGeoJson } from '@/lib/geo';
import type {
  Coordinates,
  MapCameraFocusTarget,
  MapSpot,
  MapViewHandle,
  MapViewport,
  RouteMidpointLabel,
} from '@/types/map';

const DEFAULT_PIN_ASSET = require('@/assets/images/pin-default.png');
const BADGE_FALLBACK_ASSET = require('@/assets/images/badge-fallback.png');

interface Spot3DFeatureProperties {
  spot_id: number;
  name: string;
  is_acquired: boolean;
  badge_icon_id: string;
  is_selected: boolean;
}

export interface Map3DViewProps {
  ref?: Ref<MapViewHandle>;
  spots: readonly MapSpot[];
  spotsById: ReadonlyMap<number, MapSpot>;
  selectedSpot: MapSpot | null;
  highlightedSpotIds?: ReadonlySet<number> | null;
  routeDestinationSpotId?: number | null;
  routeGeoJson?: GeoJSON.Feature<GeoJSON.LineString> | null;
  routeMidpointLabel?: RouteMidpointLabel | null;
  bottomControlsOffset?: number;
  focusTarget?: MapCameraFocusTarget | null;
  initialViewport: MapViewport;
  userLocation: Coordinates | null;
  userCourseDeg?: number | null;
  isLocating: boolean;
  fogCells?: readonly FogCell[];
  footprintOverlay?: FootprintOverlayData | null;
  onSelectSpot: (spot: MapSpot | null) => void;
  onRequestLocate: () => Promise<Coordinates | null>;
  onToggleFootBikeRoute?: () => void;
  onConsumeFocusTarget?: (key: string) => void;
  onViewportIdle?: (viewport: MapViewport) => void;
  onStyleReady?: () => void;
  onStyleError?: () => void;
}

/**
 * 3D MapLibre map reproducing Web `html/script/map/map.js` (`initMap3DToggle`, lines 3762-4606):
 * - Free OpenFreeMap `liberty` vector style with 3D building extrusion (`minzoom: 14`)
 * - Pitched camera matching Web default (`pitch: 55`, `bearing: -20` -> `340°` normalized)
 * - GPU-rendered spot pins with identical acquired/unacquired & selected styling and tap -> SpotCard flow
 * - Grounded composite current-location avatar marker (blue-dot fallback) + 50m circle
 * - Right-side controls including the 3D-only `N` reset button (`bearing: -20 / 340°`, `pitch: 55`)
 */
export function Map3DView({
  ref,
  spots,
  spotsById,
  selectedSpot,
  highlightedSpotIds = null,
  routeDestinationSpotId = null,
  routeGeoJson = null,
  routeMidpointLabel = null,
  bottomControlsOffset = 0,
  focusTarget,
  initialViewport,
  userLocation,
  userCourseDeg = null,
  isLocating,
  fogCells,
  footprintOverlay,
  onSelectSpot,
  onRequestLocate,
  onToggleFootBikeRoute,
  onConsumeFocusTarget,
  onViewportIdle,
  onStyleReady,
  onStyleError,
}: Map3DViewProps) {
  const { customStyle, fallback } = useCustomMapStyle(userLocation);
  const [timeBlend, setTimeBlend] = useState(() => timeBlendAt(new Date(), userLocation));
  useEffect(() => {
    const refresh = () => setTimeBlend(timeBlendAt(new Date(), userLocation));
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => clearInterval(timer);
  }, [userLocation]);
  const fogBelowLayerId = customStyle?.layers.some((layer) => layer.id === MAIN_FOG_BELOW_LAYER_ID)
    ? MAIN_FOG_BELOW_LAYER_ID
    : undefined;
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme === 'dark' ? 'dark' : 'light'];
  const { t } = useI18n();

  const mapRef = useRef<MapRef>(null);
  const { bounds: fogBounds, updateFogBounds, initializeFog } = useFogViewport(mapRef);
  const cameraRef = useRef<CameraRef>(null);

  const clampedInitialZoom = Math.max(
    MAP_3D_MIN_ZOOM,
    Math.min(MAP_3D_MAX_ZOOM, initialViewport.zoom)
  );
  const initialCenter = initialViewport.center;

  const currentZoomRef = useRef<number>(clampedInitialZoom);
  const currentBearingRef = useRef<number>(MAP_3D_DEFAULT_BEARING);
  const playbackRef = useRef<UserAvatarMarkerHandle>(null);
  const avatarMarkerRef = useRef<UserAvatarMarkerHandle>(null);
  const viewportRef = useRef<MapViewport>({
    center: initialCenter,
    zoom: clampedInitialZoom,
  });

  const syncAvatarCameraBearing = useCallback((bearing: number) => {
    if (!Number.isFinite(bearing)) return;
    const normalized = normalizeHeadingDeg(bearing);
    currentBearingRef.current = normalized;
    avatarMarkerRef.current?.setCameraBearing(normalized);
    playbackRef.current?.setCameraBearing(normalized);
  }, []);

  const syncAvatarZoomScale = useCallback((zoom: number) => {
    avatarMarkerRef.current?.setZoom(zoom);
    playbackRef.current?.setZoom(zoom);
  }, []);

  // Ensure the avatar marker immediately reflects the current zoom when userLocation first resolves.
  const hasUserLocation = userLocation !== null;
  useEffect(() => {
    if (hasUserLocation) {
      avatarMarkerRef.current?.setZoom(currentZoomRef.current);
      avatarMarkerRef.current?.setCameraBearing(currentBearingRef.current);
    }
  }, [hasUserLocation]);
  const hasStyleLoadedRef = useRef<boolean>(false);
  const hasReportedErrorRef = useRef<boolean>(false);
  const lastAppliedFocusKeyRef = useRef<string | null>(null);

  const [isFollowingUser, setIsFollowingUser] = useState<boolean>(false);
  const [missingBadgeKeys, setMissingBadgeKeys] = useState<Record<string, true>>({});

  useImperativeHandle(
    ref,
    () => ({
      getViewport: async () => {
        try {
          const viewState = await mapRef.current?.getViewState();
          if (
            viewState &&
            Array.isArray(viewState.center) &&
            viewState.center.length === 2 &&
            Number.isFinite(viewState.center[0]) &&
            Number.isFinite(viewState.center[1]) &&
            Number.isFinite(viewState.zoom)
          ) {
            const snapshot: MapViewport = {
              center: [viewState.center[0], viewState.center[1]],
              zoom: viewState.zoom,
            };
            viewportRef.current = snapshot;
            return snapshot;
          }
        } catch {
          // Fall back to last tracked viewport if native map view is not ready.
        }
        return viewportRef.current;
      },
    }),
    []
  );

  // Build map sprite registry: default pin, fallback medal, and remote badge images for acquired spots.
  const mapImages = useMemo<Record<string, ImageEntry>>(() => {
    const entries: Record<string, ImageEntry> = {
      [DEFAULT_PIN_ICON_ID]: DEFAULT_PIN_ASSET,
      [BADGE_FALLBACK_ICON_ID]: BADGE_FALLBACK_ASSET,
    };

    for (const spot of spots) {
      if (!spot.isAcquired) continue;
      const iconId = `badge_${spot.spotId}`;
      entries[iconId] = missingBadgeKeys[iconId] ? BADGE_FALLBACK_ASSET : spot.badgeImageUrl;
    }

    return entries;
  }, [spots, missingBadgeKeys]);

  const handleImageMissing = useCallback(
    (event: NativeSyntheticEvent<{ image: string }>) => {
      const missingKey = event.nativeEvent.image;
      if (!missingKey || !missingKey.startsWith('badge_')) {
        return;
      }
      setMissingBadgeKeys((prev) => {
        if (prev[missingKey]) return prev;
        return { ...prev, [missingKey]: true };
      });
    },
    []
  );

  // Convert spots into GeoJSON for GPU-accelerated unclustered 3D pin rendering (matches Web `sync3DPins`).
  const selectedSpotId = selectedSpot?.spotId ?? null;
  const spotsGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point, Spot3DFeatureProperties>>(
    () => ({
      type: 'FeatureCollection',
      features: spots.map((spot) => ({
        type: 'Feature',
        id: spot.spotId,
        geometry: {
          type: 'Point',
          coordinates: [spot.longitude, spot.latitude],
        },
        properties: {
          spot_id: spot.spotId,
          name: spot.name,
          is_acquired: spot.isAcquired,
          badge_icon_id: spot.isAcquired ? `badge_${spot.spotId}` : DEFAULT_PIN_ICON_ID,
          is_selected:
            selectedSpotId === spot.spotId ||
            routeDestinationSpotId === spot.spotId ||
            Boolean(highlightedSpotIds?.has(spot.spotId)),
        },
      })),
    }),
    [spots, selectedSpotId, routeDestinationSpotId, highlightedSpotIds]
  );

  // Active route line FeatureCollection (matching Web `sync3DRoute`, map.js:4238-4260).
  const routeLineCollection = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!routeGeoJson) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [routeGeoJson],
    };
  }, [routeGeoJson]);

  // 50m check-in radius polygon around user location (matches map.js:4030-4062, 4156-4197).
  const userRangeCircleGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!userLocation) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [createRangeCircleGeoJson(userLocation, DEFAULT_CHECKIN_RADIUS_M)],
    };
  }, [userLocation]);

  // Focus a specific spot or fit bounds while in 3D mode.
  useEffect(() => {
    if (!focusTarget) return;
    if (lastAppliedFocusKeyRef.current === focusTarget.key) return;
    lastAppliedFocusKeyRef.current = focusTarget.key;

    setIsFollowingUser(false);

    if (focusTarget.bounds) {
      const rawPadding = focusTarget.padding;
      const padding =
        typeof rawPadding === 'number'
          ? { top: rawPadding, right: rawPadding, bottom: rawPadding, left: rawPadding }
          : rawPadding ?? FIT_BOUNDS_PADDING;
      try {
        recordBreadcrumb('map3d.camera.focus');
        cameraRef.current?.fitBounds(focusTarget.bounds, {
          padding,
          duration: CAMERA_ANIMATION_DURATION_MS,
        });
        if (typeof focusTarget.maxZoom === 'number' && Number.isFinite(focusTarget.maxZoom)) {
          const maxZoomCap = focusTarget.maxZoom;
          setTimeout(() => {
            void mapRef.current?.getZoom().then((zoom) => {
              if (Number.isFinite(zoom) && zoom > maxZoomCap) {
                cameraRef.current?.zoomTo(maxZoomCap, { duration: 180 });
              }
            });
          }, CAMERA_ANIMATION_DURATION_MS + 60);
        }
      } catch {
        // Camera may still be initializing.
      }
      onConsumeFocusTarget?.(focusTarget.key);
      return;
    }

    const targetZoom = focusTarget.zoom ?? SPOT_FOCUS_ZOOM;
    viewportRef.current = {
      center: [focusTarget.lng, focusTarget.lat],
      zoom: targetZoom,
    };
    currentZoomRef.current = targetZoom;
    syncAvatarZoomScale(targetZoom);

    try {
      cameraRef.current?.easeTo({
        center: [focusTarget.lng, focusTarget.lat],
        zoom: targetZoom,
        duration: CAMERA_ANIMATION_DURATION_MS,
      });
    } catch {
      // Camera may still be initializing; initialViewState already holds the starting viewport.
    }
    onConsumeFocusTarget?.(focusTarget.key);
  }, [focusTarget, onConsumeFocusTarget, syncAvatarZoomScale]);

  const playback = footprintOverlay?.playback;
  const stopFollowing = playback?.stopFollowing;
  const { lng, lat } = playback?.following ? playback.coordinate : { lng: undefined, lat: undefined };
  const segment = playback?.segment;
  const previousSegment = useRef<number | undefined>(undefined);
  useEffect(() => {
    const jump = previousSegment.current !== segment;
    previousSegment.current = segment;
    if (lng === undefined || lat === undefined) return;
    // Playback segment change moves the camera; stop following the user.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsFollowingUser(false);
    cameraRef.current?.easeTo({
      center: [lng, lat],
      duration: jump ? 0 : 90,
    });
  }, [lng, lat, segment]);

  // Keep camera centered when follow mode is active and user moves.
  useEffect(() => {
    if (!isFollowingUser || !userLocation) return;
    try {
      cameraRef.current?.easeTo({
        center: [userLocation.lng, userLocation.lat],
        duration: CAMERA_ANIMATION_DURATION_MS,
      });
    } catch {
      // Ignore if native camera is not yet mounted.
    }
  }, [isFollowingUser, userLocation]);

  const handleDidFinishLoadingStyle = useCallback(() => {
    hasStyleLoadedRef.current = true;
    onStyleReady?.();
  }, [onStyleReady]);

  const handleDidFailLoadingMap = useCallback(() => {
    if (customStyle) {
      hasStyleLoadedRef.current = false;
      fallback();
      return;
    }
    if (hasStyleLoadedRef.current || hasReportedErrorRef.current) {
      return;
    }
    hasReportedErrorRef.current = true;
    onStyleError?.();
  }, [customStyle, fallback, onStyleError]);

  const handleRegionWillChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      syncAvatarCameraBearing(event.nativeEvent.bearing);
      if (event.nativeEvent.userInteraction) {
        stopFollowing?.();
        setIsFollowingUser(false);
      }
    },
    [stopFollowing, syncAvatarCameraBearing]
  );

  const handleRegionDidChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      syncAvatarCameraBearing(event.nativeEvent.bearing);
      updateFogBounds(event.nativeEvent.bounds);
      const { center, zoom } = event.nativeEvent;
      if (Number.isFinite(zoom)) {
        currentZoomRef.current = zoom;
        syncAvatarZoomScale(zoom);
      }
      if (
        Array.isArray(center) &&
        center.length === 2 &&
        Number.isFinite(center[0]) &&
        Number.isFinite(center[1]) &&
        Number.isFinite(zoom)
      ) {
        viewportRef.current = {
          center: [center[0], center[1]],
          zoom,
        };
        onViewportIdle?.(viewportRef.current);
      }
    },
    [onViewportIdle, syncAvatarCameraBearing, syncAvatarZoomScale, updateFogBounds]
  );

  const handleSourcePress = useCallback(
    (event: NativeSyntheticEvent<PressEventWithFeatures>) => {
      event.stopPropagation();
      const features = event.nativeEvent.features;
      if (!features || features.length === 0) return;

      const topFeature = features[0];
      const props = (topFeature.properties ?? {}) as Record<string, unknown>;
      const spotId = Number(props.spot_id);
      if (Number.isFinite(spotId)) {
        const spot = spotsById.get(spotId);
        if (spot) {
          setIsFollowingUser(false);
          onSelectSpot(spot);
        }
      }
    },
    [onSelectSpot, spotsById]
  );

  const handleMapPress = useCallback(() => {
    if (selectedSpot || footprintOverlay?.visitedItems.some((item) => item.isSelected)) {
      onSelectSpot(null);
    }
  }, [selectedSpot, onSelectSpot, footprintOverlay]);

  const handleLocatePress = useCallback(async () => {
    recordBreadcrumb('map3d.camera.locate');
    stopFollowing?.();
    const coords = await onRequestLocate();
    if (!coords) {
      setIsFollowingUser(false);
      return;
    }

    setIsFollowingUser(true);
    try {
      cameraRef.current?.easeTo({
        center: [coords.lng, coords.lat],
        zoom: LOCATE_CENTER_ZOOM,
        duration: CAMERA_ANIMATION_DURATION_MS,
      });
    } catch {
      // Ignore if native camera is not yet mounted.
    }
  }, [onRequestLocate, stopFollowing]);

  const handleZoomStep = useCallback(async (delta: number) => {
    recordBreadcrumb('map3d.camera.zoom');
    stopFollowing?.();
    let baseZoom = currentZoomRef.current;
    try {
      const nativeZoom = await mapRef.current?.getZoom();
      if (typeof nativeZoom === 'number' && Number.isFinite(nativeZoom)) {
        baseZoom = nativeZoom;
      }
    } catch {
      // Use cached zoom ref.
    }
    const nextZoom = Math.max(MAP_3D_MIN_ZOOM, Math.min(MAP_3D_MAX_ZOOM, baseZoom + delta));
    try {
      cameraRef.current?.zoomTo(nextZoom, { duration: 220 });
    } catch {
      // Ignore if native camera is not yet mounted.
    }
  }, [stopFollowing]);

  // Matches Web `window.__kuroMap3D.resetView` (map.js:4590): ease back to default bearing & pitch.
  const handleReset3DView = useCallback(() => {
    try {
      recordBreadcrumb('map3d.camera.setstop');
      void cameraRef.current?.setStop({
        bearing: MAP_3D_DEFAULT_BEARING,
        pitch: MAP_3D_DEFAULT_PITCH,
        duration: CAMERA_ANIMATION_DURATION_MS,
        easing: 'ease',
      });
    } catch {
      // Ignore if native camera is not yet mounted.
    }
  }, []);

  return (
    <View style={styles.container}>
      <Map
        ref={mapRef}
        style={styles.map}
        mapStyle={customStyle ?? OPENFREEMAP_LIBERTY_STYLE_URL}
        touchRotate
        touchPitch
        compass={false}
        attribution
        attributionPosition={{ bottom: 8, left: 8 }}
        logo={false}
        onPress={handleMapPress}
        onDidFinishLoadingMap={initializeFog}
        onRegionWillChange={handleRegionWillChange}
        onRegionDidChange={handleRegionDidChange}
        onDidFinishLoadingStyle={handleDidFinishLoadingStyle}
        onDidFailLoadingMap={handleDidFailLoadingMap}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: initialCenter,
            zoom: clampedInitialZoom,
            pitch: MAP_3D_DEFAULT_PITCH,
            bearing: MAP_3D_DEFAULT_BEARING,
          }}
          minZoom={MAP_3D_MIN_ZOOM}
          maxZoom={MAP_3D_MAX_ZOOM}
        />

        {/* [base] Custom 3D buildings layer matching Web map.js:3932-3970 (extrudes at zoom >= 14) */}
        <Layer
          id={MAP_3D_BUILDINGS_LAYER_ID}
          type="fill-extrusion"
          source={OPENFREEMAP_VECTOR_SOURCE_ID}
          source-layer={OPENFREEMAP_BUILDING_SOURCE_LAYER}
          minzoom={MAP_3D_BUILDINGS_MIN_ZOOM}
          beforeId={OPENFREEMAP_FIRST_SYMBOL_LAYER_ID}
          filter={['all', ['has', 'render_height']]}
          paint={{
            'fill-extrusion-color': gradeColor(MAP_3D_BUILDINGS_COLOR, timeBlend),
            'fill-extrusion-height': ['to-number', ['get', 'render_height'], 0],
            'fill-extrusion-base': ['to-number', ['get', 'render_min_height'], 0],
            'fill-extrusion-opacity': MAP_3D_BUILDINGS_OPACITY,
          }}
        />

        {/* [fog] */}
        <MainMapFog
          belowLayerId={fogBelowLayerId}
          cells={fogCells}
          bounds={fogBounds}
          fallbackCenter={initialCenter}
          suffix="-3d"
        />

        {/* [brightness] */}
        <MainMapBrightness suffix="-3d" coords={userLocation} strength={customStyle ? 'reduced' : 'full'} />

        {/* [range] 50m Check-in Range Circle around User Location (matches map.js:4156-4197) */}
        <GeoJSONSource id="user-range-3d-source" data={userRangeCircleGeoJson}>
          <Layer
            id="user-range-3d-fill"
            type="fill"
            paint={{
              'fill-color': MAP_3D_USER_RANGE_FILL_COLOR,
              'fill-opacity': MAP_3D_USER_RANGE_FILL_OPACITY,
            }}
          />
          <Layer
            id="user-range-3d-line"
            type="line"
            paint={{
              'line-color': MAP_3D_USER_RANGE_LINE_COLOR,
              'line-opacity': MAP_3D_USER_RANGE_LINE_OPACITY,
              'line-width': 1.5,
            }}
          />
        </GeoJSONSource>

        {/* [route] Active route line (white 9px casing + blue 5px main stroke, matching map.js:4240-4258) */}
        <GeoJSONSource id="route-line-3d-source" data={routeLineCollection}>
          <Layer
            id="route-line-3d-casing"
            type="line"
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
            }}
            paint={{
              'line-color': ROUTE_LINE_CASING_COLOR,
              'line-width': ROUTE_LINE_CASING_WIDTH,
              'line-opacity': ROUTE_LINE_CASING_OPACITY,
            }}
          />
          <Layer
            id="route-line-3d-main"
            type="line"
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
            }}
            paint={{
              'line-color': ROUTE_LINE_MAIN_COLOR,
              'line-width': ROUTE_LINE_MAIN_WIDTH,
              'line-opacity': ROUTE_LINE_MAIN_OPACITY,
            }}
          />
        </GeoJSONSource>

        {/* [spots] Pin & acquired badge image sprites */}
        <Images images={mapImages} onImageMissing={handleImageMissing} />

        {/* [spots] Unclustered GPU-rendered 3D spot pins (matching Web `sync3DPins`, map.js:4308-4413) */}
        <GeoJSONSource
          id="spots-3d-source"
          data={spotsGeoJson}
          maxzoom={MAP_3D_MAX_ZOOM}
          onPress={handleSourcePress}
        >
          {/* Unacquired spot pins (standard blue pin, 2x when selected, upright in pitched 3D) */}
          <Layer
            id="spot-3d-unacquired-pins"
            type="symbol"
            filter={['!', ['get', 'is_acquired']]}
            layout={{
              'icon-image': DEFAULT_PIN_ICON_ID,
              'icon-anchor': 'bottom',
              'icon-size': [
                'case',
                ['get', 'is_selected'],
                SELECTED_PIN_ICON_SIZE,
                DEFAULT_PIN_ICON_SIZE,
              ],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'icon-pitch-alignment': 'viewport',
              'icon-rotation-alignment': 'viewport',
            }}
          />

          {/* Acquired spot circular frame (green border, red + larger when selected) */}
          <Layer
            id="spot-3d-acquired-frame"
            type="circle"
            filter={['get', 'is_acquired']}
            paint={{
              'circle-radius': [
                'case',
                ['get', 'is_selected'],
                BADGE_PIN_SELECTED_CIRCLE_RADIUS,
                BADGE_PIN_CIRCLE_RADIUS,
              ],
              'circle-color': '#FFFFFF',
              'circle-stroke-width': 3,
              'circle-stroke-color': [
                'case',
                ['get', 'is_selected'],
                BADGE_PIN_SELECTED_BORDER_COLOR,
                BADGE_PIN_BORDER_COLOR,
              ],
              'circle-pitch-alignment': 'viewport',
              'circle-pitch-scale': 'viewport',
            }}
          />

          {/* Acquired spot badge image icon */}
          <Layer
            id="spot-3d-acquired-badges"
            type="symbol"
            filter={['get', 'is_acquired']}
            layout={{
              'icon-image': ['get', 'badge_icon_id'],
              'icon-anchor': 'center',
              'icon-size': [
                'case',
                ['get', 'is_selected'],
                BADGE_PIN_SELECTED_ICON_SCALE,
                BADGE_PIN_ICON_SCALE,
              ],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
              'icon-pitch-alignment': 'viewport',
              'icon-rotation-alignment': 'viewport',
            }}
          />
        </GeoJSONSource>

        {/* [avatar] Grounded composite current-location avatar marker (blue-dot fallback when unavailable) */}
        {userLocation ? (
          <UserAvatarMarker
            ref={avatarMarkerRef}
            idPrefix="user-location-3d"
            userLocation={userLocation}
            movementCourseDeg={userCourseDeg}
            initialZoom={clampedInitialZoom}
            // eslint-disable-next-line react-hooks/refs -- upstream develop code; intentional (see V272_README.md)
            initialCameraBearingDeg={currentBearingRef.current}
            mode="3d"
          />
        ) : null}

        {/* On-route midpoint travel time pill (matching map.js:4267-4289) */}
        {routeMidpointLabel ? (
          <Marker
            key={`route-time-label-3d-${routeMidpointLabel.text}`}
            id="route-time-label-3d"
            lngLat={routeMidpointLabel.lngLat}
            anchor="center"
            onPress={(event) => {
              event.stopPropagation();
              onToggleFootBikeRoute?.();
            }}
          >
            <View
              accessible
              accessibilityRole="button"
              accessibilityLabel={t('route.midpointLabelA11y', {
                label: routeMidpointLabel.text,
              })}
              style={styles.routeTimeLabelPill}
            >
              <Text style={styles.routeTimeLabelText} numberOfLines={1}>
                {routeMidpointLabel.text}
              </Text>
            </View>
          </Marker>
        ) : null}

        {/* Enlarged selected pin name pill tooltip matching 2D & map.js:3671-3730 */}
        {selectedSpot ? (
          <Marker
            id={`selected-tooltip-3d-${selectedSpot.spotId}`}
            lngLat={[selectedSpot.longitude, selectedSpot.latitude]}
            anchor="bottom"
            offset={[0, selectedSpot.isAcquired ? -38 : -60]}
          >
            <View style={styles.selectedTooltipPill} pointerEvents="none">
              <Text style={styles.selectedTooltipText} numberOfLines={1}>
                {selectedSpot.name}
              </Text>
            </View>
          </Marker>
        ) : null}
        {/* [footprints] */}
        {footprintOverlay ? (
          <FootprintOverlay
            coords={userLocation}
            markerRef={playbackRef}
            // eslint-disable-next-line react-hooks/refs -- upstream develop code; intentional (see V272_README.md)
            initialZoom={currentZoomRef.current}
            // eslint-disable-next-line react-hooks/refs -- upstream develop code; intentional (see V272_README.md)
            initialCameraBearingDeg={currentBearingRef.current}
            variant="3d"
            {...footprintOverlay}
          />
        ) : null}
      </Map>

      {/* Right-side control stack matching html/map.html #map-control-stack (with 3D-only N reset) */}
      <View
        style={[
          styles.controlStack,
          bottomControlsOffset > 0 && { bottom: 20 + bottomControlsOffset },
        ]}
        pointerEvents="box-none"
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('map.locateBtnA11y')}
          accessibilityState={{ disabled: isLocating, selected: isFollowingUser }}
          disabled={isLocating}
          onPress={() => void handleLocatePress()}
          style={({ pressed }) => [
            styles.locateButton,
            {
              backgroundColor: isFollowingUser ? '#2563EB' : colors.background,
              borderColor: isFollowingUser ? '#2563EB' : colors.border,
            },
            pressed && styles.controlPressed,
          ]}
        >
          {isLocating ? (
            <ActivityIndicator size="small" color={isFollowingUser ? '#FFFFFF' : '#2563EB'} />
          ) : (
            <>
              <SymbolView
                name={{
                  ios: isFollowingUser ? 'location.fill' : 'location',
                  android: 'my_location',
                  web: 'my_location',
                }}
                tintColor={isFollowingUser ? '#FFFFFF' : '#2563EB'}
                size={16}
              />
              <Text
                style={[
                  styles.locateButtonText,
                  { color: isFollowingUser ? '#FFFFFF' : colors.text },
                ]}
              >
                {t('map.locateBtn')}
              </Text>
            </>
          )}
        </Pressable>

        <View
          style={[
            styles.zoomGroup,
            {
              backgroundColor: colors.background,
              borderColor: colors.border,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('map.zoomInA11y')}
            onPress={() => void handleZoomStep(ZOOM_CONTROL_STEP)}
            style={({ pressed }) => [
              styles.zoomButton,
              styles.zoomButtonTop,
              { borderBottomColor: colors.border },
              pressed && styles.controlPressed,
            ]}
          >
            <Text style={[styles.zoomButtonText, { color: colors.text }]}>+</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('map.zoomOutA11y')}
            onPress={() => void handleZoomStep(-ZOOM_CONTROL_STEP)}
            style={({ pressed }) => [styles.zoomButton, pressed && styles.controlPressed]}
          >
            <Text style={[styles.zoomButtonText, { color: colors.text }]}>−</Text>
          </Pressable>
        </View>

        {/* 3D-only orientation & tilt reset button (matches html/map.html #nav-reset-btn) */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('map.reset3dViewA11y')}
          onPress={handleReset3DView}
          style={({ pressed }) => [
            styles.resetButton,
            {
              backgroundColor: colors.background,
              borderColor: colors.border,
            },
            pressed && styles.controlPressed,
          ]}
        >
          <Text style={[styles.resetButtonText, { color: colors.text }]}>N</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
    backgroundColor: MAP_3D_BACKGROUND_COLOR,
  },
  map: {
    flex: 1,
  },
  selectedTooltipPill: {
    backgroundColor: '#1E293B',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 4,
    maxWidth: 220,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 5,
  },
  selectedTooltipText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  routeTimeLabelPill: {
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#2563EB',
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  routeTimeLabelText: {
    color: '#1E3A8A',
    fontSize: 13,
    fontWeight: '700',
  },
  controlStack: {
    position: 'absolute',
    right: 12,
    bottom: 20,
    alignItems: 'flex-end',
    gap: 8,
  },
  locateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minWidth: 78,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 9999,
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 4,
  },
  locateButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  zoomGroup: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 4,
  },
  zoomButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomButtonTop: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  zoomButtonText: {
    fontSize: 20,
    fontWeight: '600',
    lineHeight: 22,
  },
  resetButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.14,
    shadowRadius: 6,
    elevation: 4,
  },
  resetButtonText: {
    fontSize: 14,
    fontWeight: '800',
  },
  controlPressed: {
    opacity: 0.78,
  },
});
