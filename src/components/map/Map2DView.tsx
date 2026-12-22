import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  type GeoJSONSourceRef,
  type ImageEntry,
  Images,
  Layer,
  Map,
  type MapRef,
  Marker,
  type PressEventWithFeatures,
  RasterSource,
  TransformRequestManager,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import { SymbolView } from 'expo-symbols';
import { type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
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
  BASE_RASTER_MAP_STYLE,
  CAMERA_ANIMATION_DURATION_MS,
  CLUSTER_DISABLE_AT_ZOOM,
  CLUSTER_MAX_ZOOM,
  CLUSTER_RADIUS,
  DEFAULT_CHECKIN_RADIUS_M,
  DEFAULT_MAP_CENTER,
  DEFAULT_PIN_ICON_ID,
  DEFAULT_PIN_ICON_SIZE,
  FIT_BOUNDS_PADDING,
  INITIAL_FALLBACK_MAX_ZOOM,
  INITIAL_USER_ZOOM,
  LOCATE_CENTER_ZOOM,
  OSM_ATTRIBUTION,
  OSM_MAX_ZOOM,
  OSM_MIN_ZOOM,
  OSM_RASTER_TILE_URL,
  OSM_TILE_HOST_PATTERN,
  OSM_TILE_SIZE,
  OSM_USER_AGENT,
  VECTOR_ATTRIBUTION,
  ROUTE_LINE_CASING_COLOR,
  ROUTE_LINE_CASING_OPACITY,
  ROUTE_LINE_CASING_WIDTH,
  ROUTE_LINE_MAIN_COLOR,
  ROUTE_LINE_MAIN_OPACITY,
  ROUTE_LINE_MAIN_WIDTH,
  SELECTED_PIN_ICON_SIZE,
  SPOT_FOCUS_ZOOM,
  USER_RANGE_CIRCLE_FILL_COLOR,
  USER_RANGE_CIRCLE_FILL_OPACITY,
  USER_RANGE_CIRCLE_STROKE_COLOR,
  USER_RANGE_CIRCLE_STROKE_OPACITY,
  MAIN_FOG_BELOW_LAYER_ID,
  ZOOM_CONTROL_STEP,
} from '@/constants/map';
import { useCustomMapStyle } from './useCustomMapStyle';
import { MainMapBrightness } from './MainMapBrightness';
import { MainMapFog, useFogViewport } from './MainMapFog';
import type { FogCell } from './fogGeometry';
import { recordBreadcrumb } from '@/lib/breadcrumbs';
import { FootprintOverlay, type FootprintOverlayData } from '@/components/map/FootprintOverlay';
import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { normalizeHeadingDeg } from '@/lib/avatar-marker';
import { computeSpotsBounds, createRangeCircleGeoJson } from '@/lib/geo';
import type {
  Coordinates,
  MapCameraFocusTarget,
  MapSpot,
  MapViewHandle,
  MapViewport,
  RouteMidpointLabel,
} from '@/types/map';

export type { MapCameraFocusTarget };

const DEFAULT_PIN_ASSET = require('@/assets/images/pin-default.png');
const BADGE_FALLBACK_ASSET = require('@/assets/images/badge-fallback.png');

interface SpotFeatureProperties {
  spot_id: number;
  name: string;
  is_acquired: boolean;
  badge_icon_id: string;
  is_selected: boolean;
}

export interface Map2DViewProps {
  ref?: Ref<MapViewHandle>;
  spots: readonly MapSpot[];
  spotsById: ReadonlyMap<number, MapSpot>;
  hasLoadedSpots: boolean;
  selectedSpot: MapSpot | null;
  highlightedSpotIds?: ReadonlySet<number> | null;
  routeDestinationSpotId?: number | null;
  routeGeoJson?: GeoJSON.Feature<GeoJSON.LineString> | null;
  routeMidpointLabel?: RouteMidpointLabel | null;
  bottomControlsOffset?: number;
  focusTarget?: MapCameraFocusTarget | null;
  restoredViewport?: MapViewport | null;
  userLocation: Coordinates | null;
  userCourseDeg?: number | null;
  initialGeoResolved: boolean;
  isLocating: boolean;
  fogCells?: readonly FogCell[];
  footprintOverlay?: FootprintOverlayData | null;
  onSelectSpot: (spot: MapSpot | null) => void;
  onRequestLocate: () => Promise<Coordinates | null>;
  onToggleFootBikeRoute?: () => void;
  onConsumeFocusTarget?: (key: string) => void;
  onViewportIdle?: (viewport: MapViewport) => void;
}

/**
 * 2D MapLibre map reproducing the Web Leaflet map behavior:
 * - OSM RasterSource tiles (matching Web colors & roads)
 * - GeoJSONSource clustering (radius 60, disabled at zoom >= 16)
 * - Standard blue pin for unacquired spots; badge image marker for acquired spots
 * - Cluster tap expands cluster & cancels initial view
 * - Initial camera: waits up to 3s for user location (zoom 15), otherwise fits all spots (maxZoom 8)
 * - Grounded composite current-location avatar marker (blue-dot fallback) + 50m check-in range circle + recenter/follow & zoom controls
 */
export function Map2DView({
  ref,
  spots,
  spotsById,
  hasLoadedSpots,
  selectedSpot,
  highlightedSpotIds = null,
  routeDestinationSpotId = null,
  routeGeoJson = null,
  routeMidpointLabel = null,
  bottomControlsOffset = 0,
  focusTarget,
  restoredViewport,
  userLocation,
  userCourseDeg = null,
  initialGeoResolved,
  isLocating,
  fogCells,
  footprintOverlay,
  onSelectSpot,
  onRequestLocate,
  onToggleFootBikeRoute,
  onConsumeFocusTarget,
  onViewportIdle,
}: Map2DViewProps) {
  const { customStyle, fallback } = useCustomMapStyle(userLocation);
  const fogBelowLayerId = customStyle?.layers.some((layer) => layer.id === MAIN_FOG_BELOW_LAYER_ID)
    ? MAIN_FOG_BELOW_LAYER_ID
    : undefined;
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme === 'dark' ? 'dark' : 'light'];
  const { t } = useI18n();

  const mapRef = useRef<MapRef>(null);
  const { bounds: fogBounds, updateFogBounds, initializeFog } = useFogViewport(mapRef);
  const cameraRef = useRef<CameraRef>(null);
  const spotsSourceRef = useRef<GeoJSONSourceRef>(null);

  const initialCenter = restoredViewport?.center ?? DEFAULT_MAP_CENTER;
  const initialZoom = restoredViewport
    ? Math.max(OSM_MIN_ZOOM, Math.min(OSM_MAX_ZOOM, restoredViewport.zoom))
    : INITIAL_USER_ZOOM;

  const initialViewAppliedRef = useRef<boolean>(Boolean(restoredViewport));
  const initialViewCancelledRef = useRef<boolean>(Boolean(restoredViewport));
  const lastAppliedFocusKeyRef = useRef<string | null>(null);
  const currentZoomRef = useRef<number>(initialZoom);
  const currentBearingRef = useRef<number>(0);
  const playbackRef = useRef<UserAvatarMarkerHandle>(null);
  const avatarMarkerRef = useRef<UserAvatarMarkerHandle>(null);
  const viewportRef = useRef<MapViewport>({
    center: initialCenter,
    zoom: initialZoom,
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

  const [isFollowingUser, setIsFollowingUser] = useState<boolean>(false);
  const [missingBadgeKeys, setMissingBadgeKeys] = useState<Record<string, true>>({});

  // Register a compliant User-Agent header for OSM raster tile requests.
  useEffect(() => {
    TransformRequestManager.addHeader({
      id: 'kankore-osm-user-agent',
      match: OSM_TILE_HOST_PATTERN,
      name: 'User-Agent',
      value: OSM_USER_AGENT,
    });
  }, []);

  const cancelInitialView = useCallback(() => {
    if (initialViewAppliedRef.current) return;
    initialViewCancelledRef.current = true;
    initialViewAppliedRef.current = true;
  }, []);

  // Build map sprite registry: local default pin, fallback medal, and remote badge images for acquired spots.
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

  // Convert spots into a GeoJSON FeatureCollection for MapLibre GeoJSONSource clustering.
  const selectedSpotId = selectedSpot?.spotId ?? null;
  const spotsGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point, SpotFeatureProperties>>(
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

  // Active route line FeatureCollection (always mounted to avoid native layer flicker).
  const routeLineCollection = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!routeGeoJson) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [routeGeoJson],
    };
  }, [routeGeoJson]);

  // 50m check-in radius polygon around user location (matches map.js:2332-2339).
  const userRangeCircleGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!userLocation) {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: [createRangeCircleGeoJson(userLocation, DEFAULT_CHECKIN_RADIUS_M)],
    };
  }, [userLocation]);

  // Focus a specific spot or fit bounds (facility jump, search match, area filter, return view).
  useEffect(() => {
    if (!focusTarget) return;
    if (lastAppliedFocusKeyRef.current === focusTarget.key) return;
    lastAppliedFocusKeyRef.current = focusTarget.key;

    cancelInitialView();
    setIsFollowingUser(false);

    if (focusTarget.bounds) {
      const rawPadding = focusTarget.padding;
      const padding =
        typeof rawPadding === 'number'
          ? { top: rawPadding, right: rawPadding, bottom: rawPadding, left: rawPadding }
          : rawPadding ?? FIT_BOUNDS_PADDING;
      recordBreadcrumb('map2d.camera.focus');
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
    cameraRef.current?.easeTo({
      center: [focusTarget.lng, focusTarget.lat],
      zoom: targetZoom,
      duration: CAMERA_ANIMATION_DURATION_MS,
    });
    onConsumeFocusTarget?.(focusTarget.key);
  }, [cancelInitialView, focusTarget, onConsumeFocusTarget, syncAvatarZoomScale]);

  // Initial camera positioning matching map.js `applyInitialView` (lines 2272-2314).
  useEffect(() => {
    if (focusTarget) return;
    if (initialViewAppliedRef.current || initialViewCancelledRef.current) return;
    if (!hasLoadedSpots) return;

    // 1. User location resolved -> center at zoom 15.
    if (userLocation) {
      initialViewAppliedRef.current = true;
      cameraRef.current?.easeTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: INITIAL_USER_ZOOM,
        duration: CAMERA_ANIMATION_DURATION_MS,
      });
      return;
    }

    // Wait for GPS until INITIAL_GEO_WAIT_MS timeout or permission denial.
    if (!initialGeoResolved) {
      return;
    }

    // 2. Fallback: fit all spots with maxZoom 8 (matching map.js:2258-2270).
    initialViewAppliedRef.current = true;
    const bounds = computeSpotsBounds(spots);
    if (bounds) {
      cameraRef.current?.fitBounds(bounds, {
        padding: FIT_BOUNDS_PADDING,
        duration: CAMERA_ANIMATION_DURATION_MS,
      });

      // Enforce INITIAL_FALLBACK_MAX_ZOOM (8) if spot cluster is tighter than zoom 8.
      setTimeout(() => {
        if (initialViewCancelledRef.current) return;
        void mapRef.current?.getZoom().then((zoom) => {
          if (!initialViewCancelledRef.current && zoom > INITIAL_FALLBACK_MAX_ZOOM) {
            cameraRef.current?.zoomTo(INITIAL_FALLBACK_MAX_ZOOM, {
              duration: 200,
            });
          }
        });
      }, CAMERA_ANIMATION_DURATION_MS + 60);
    }
  }, [focusTarget, hasLoadedSpots, userLocation, initialGeoResolved, spots]);

  const playback = footprintOverlay?.playback;
  const stopFollowing = playback?.stopFollowing;
  const { lng, lat } = playback?.following ? playback.coordinate : { lng: undefined, lat: undefined };
  const segment = playback?.segment;
  const previousSegment = useRef<number | undefined>(undefined);
  useEffect(() => {
    const jump = previousSegment.current !== segment;
    previousSegment.current = segment;
    if (lng === undefined || lat === undefined) return;
    cancelInitialView();
    // Playback segment change moves the camera; stop following the user.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsFollowingUser(false);
    cameraRef.current?.easeTo({
      center: [lng, lat],
      duration: jump ? 0 : 90,
    });
  }, [lng, lat, segment, cancelInitialView]);

  // Keep camera centered when follow mode is active and user moves.
  useEffect(() => {
    if (!isFollowingUser || !userLocation) return;
    cameraRef.current?.easeTo({
      center: [userLocation.lng, userLocation.lat],
      duration: CAMERA_ANIMATION_DURATION_MS,
    });
  }, [isFollowingUser, userLocation]);

  const handleRegionWillChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      syncAvatarCameraBearing(event.nativeEvent.bearing);
      if (event.nativeEvent.userInteraction) {
        stopFollowing?.();
        cancelInitialView();
        setIsFollowingUser(false);
      }
    },
    [cancelInitialView, stopFollowing, syncAvatarCameraBearing]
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

  // Handle tap on clusters and individual spot pins.
  const handleSourcePress = useCallback(
    (event: NativeSyntheticEvent<PressEventWithFeatures>) => {
      event.stopPropagation();
      const features = event.nativeEvent.features;
      if (!features || features.length === 0) return;

      const topFeature = features[0];
      const props = (topFeature.properties ?? {}) as Record<string, unknown>;

      // Cluster tapped: cancel initial view (matching markers.on("clusterclick", cancelInitialView))
      // and zoom to expand the cluster.
      const isCluster = Boolean(props.cluster) || typeof props.cluster_id === 'number';
      if (isCluster) {
        cancelInitialView();
        setIsFollowingUser(false);
        onSelectSpot(null);

        const clusterId = Number(props.cluster_id);
        const coords =
          topFeature.geometry.type === 'Point'
            ? (topFeature.geometry.coordinates as [number, number])
            : event.nativeEvent.lngLat;

        void (async () => {
          let targetZoom = Math.min(currentZoomRef.current + 2, CLUSTER_DISABLE_AT_ZOOM);
          if (Number.isFinite(clusterId) && spotsSourceRef.current) {
            try {
              const expansionZoom =
                await spotsSourceRef.current.getClusterExpansionZoom(clusterId);
              if (Number.isFinite(expansionZoom)) {
                targetZoom = Math.min(
                  Math.max(expansionZoom, currentZoomRef.current + 1),
                  OSM_MAX_ZOOM
                );
              }
            } catch {
              // Fall back to stepping zoom toward CLUSTER_DISABLE_AT_ZOOM.
            }
          }
          cameraRef.current?.easeTo({
            center: coords,
            zoom: targetZoom,
            duration: CAMERA_ANIMATION_DURATION_MS,
          });
        })();
        return;
      }

      // Individual spot pin tapped.
      const spotId = Number(props.spot_id);
      if (Number.isFinite(spotId)) {
        const spot = spotsById.get(spotId);
        if (spot) {
          cancelInitialView();
          setIsFollowingUser(false);
          onSelectSpot(spot);
        }
      }
    },
    [cancelInitialView, onSelectSpot, spotsById]
  );

  const handleMapPress = useCallback(() => {
    if (selectedSpot || footprintOverlay?.visitedItems.some((item) => item.isSelected)) {
      onSelectSpot(null);
    }
  }, [selectedSpot, onSelectSpot, footprintOverlay]);

  const handleLocatePress = useCallback(async () => {
    recordBreadcrumb('map2d.camera.locate');
    cancelInitialView();
    stopFollowing?.();
    const coords = await onRequestLocate();
    if (!coords) {
      setIsFollowingUser(false);
      return;
    }

    setIsFollowingUser(true);
    cameraRef.current?.easeTo({
      center: [coords.lng, coords.lat],
      zoom: LOCATE_CENTER_ZOOM,
      duration: CAMERA_ANIMATION_DURATION_MS,
    });
  }, [cancelInitialView, onRequestLocate, stopFollowing]);

  const handleZoomStep = useCallback(
    async (delta: number) => {
      recordBreadcrumb('map2d.camera.zoom');
      stopFollowing?.();
      cancelInitialView();
      let baseZoom = currentZoomRef.current;
      try {
        const nativeZoom = await mapRef.current?.getZoom();
        if (typeof nativeZoom === 'number' && Number.isFinite(nativeZoom)) {
          baseZoom = nativeZoom;
        }
      } catch {
        // Use cached zoom ref.
      }
      const nextZoom = Math.max(OSM_MIN_ZOOM, Math.min(OSM_MAX_ZOOM, baseZoom + delta));
      cameraRef.current?.zoomTo(nextZoom, { duration: 220 });
    },
    [cancelInitialView, stopFollowing]
  );

  return (
    <View style={styles.container}>
      <Map
        ref={mapRef}
        style={styles.map}
        mapStyle={customStyle ?? BASE_RASTER_MAP_STYLE}
        touchRotate={false}
        touchPitch={false}
        compass={false}
        onDidFailLoadingMap={customStyle ? fallback : undefined}
        attribution
        attributionPosition={{ bottom: 8, left: 8 }}
        logo={false}
        onPress={handleMapPress}
        onDidFinishLoadingMap={initializeFog}
        onRegionWillChange={handleRegionWillChange}
        onRegionDidChange={handleRegionDidChange}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: initialCenter,
            zoom: initialZoom,
          }}
          minZoom={OSM_MIN_ZOOM}
          maxZoom={OSM_MAX_ZOOM}
        />

        {/* [base] OSM 2D Raster tiles matching Web Leaflet */}
        {!customStyle && (
          <RasterSource
            id="osm-raster-source"
            tiles={[OSM_RASTER_TILE_URL]}
            tileSize={OSM_TILE_SIZE}
            minzoom={OSM_MIN_ZOOM}
            maxzoom={OSM_MAX_ZOOM}
            attribution={OSM_ATTRIBUTION}
          >
            <Layer id="osm-raster-layer" type="raster" />
          </RasterSource>
        )}

        {/* [fog] */}
        <MainMapFog
          belowLayerId={fogBelowLayerId}
          cells={fogCells}
          bounds={fogBounds}
          fallbackCenter={initialCenter}
        />

        {/* [brightness] */}
        <MainMapBrightness coords={userLocation} strength={customStyle ? 'reduced' : 'full'} />

        {/* [range] 50m Check-in Range Circle around User Location */}
        <GeoJSONSource id="user-range-source" data={userRangeCircleGeoJson}>
          <Layer
            id="user-range-fill"
            type="fill"
            paint={{
              'fill-color': USER_RANGE_CIRCLE_FILL_COLOR,
              'fill-opacity': USER_RANGE_CIRCLE_FILL_OPACITY,
            }}
          />
          <Layer
            id="user-range-stroke"
            type="line"
            paint={{
              'line-color': USER_RANGE_CIRCLE_STROKE_COLOR,
              'line-opacity': USER_RANGE_CIRCLE_STROKE_OPACITY,
              'line-width': 1.5,
            }}
          />
        </GeoJSONSource>

        {/* [route] Active route line (white 9px casing + blue 5px main stroke, matching map.js:661-664) */}
        <GeoJSONSource id="route-line-source" data={routeLineCollection}>
          <Layer
            id="route-line-casing"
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
            id="route-line-main"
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

        {/* [spots] Spots & Clustering (radius 60, disabled at zoom >= 16) */}
        <GeoJSONSource
          ref={spotsSourceRef}
          id="spots-source"
          data={spotsGeoJson}
          cluster
          clusterRadius={CLUSTER_RADIUS}
          clusterMaxZoom={CLUSTER_MAX_ZOOM}
          maxzoom={OSM_MAX_ZOOM}
          onPress={handleSourcePress}
        >
          {/* Cluster outer translucent halo (Leaflet.markercluster palette) */}
          <Layer
            id="spot-cluster-halo"
            type="circle"
            filter={['has', 'point_count']}
            paint={{
              'circle-radius': ['step', ['get', 'point_count'], 22, 10, 26, 100, 30],
              'circle-color': [
                'step',
                ['get', 'point_count'],
                'rgba(110, 204, 57, 0.35)',
                10,
                'rgba(240, 194, 12, 0.35)',
                100,
                'rgba(241, 128, 23, 0.35)',
              ],
            }}
          />

          {/* Cluster inner solid circle */}
          <Layer
            id="spot-cluster-circle"
            type="circle"
            filter={['has', 'point_count']}
            paint={{
              'circle-radius': ['step', ['get', 'point_count'], 16, 10, 19, 100, 22],
              'circle-color': [
                'step',
                ['get', 'point_count'],
                '#6ECC39',
                10,
                '#F0C20C',
                100,
                '#F18017',
              ],
              'circle-stroke-width': 2,
              'circle-stroke-color': '#FFFFFF',
            }}
          />

          {/* Cluster count label */}
          <Layer
            id="spot-cluster-count"
            type="symbol"
            filter={['has', 'point_count']}
            layout={{
              'text-field': ['get', 'point_count_abbreviated'],
              'text-font': ['Noto Sans Bold'],
              'text-size': 13,
              'text-allow-overlap': true,
              'text-ignore-placement': true,
            }}
            paint={{
              'text-color': '#0F172A',
            }}
          />

          {/* Unacquired spot pins (standard blue pin, 2x when selected) */}
          <Layer
            id="spot-unacquired-pins"
            type="symbol"
            filter={['all', ['!', ['has', 'point_count']], ['!', ['get', 'is_acquired']]]}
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
            }}
          />

          {/* Acquired spot circular frame (green border, red + larger when selected) */}
          <Layer
            id="spot-acquired-frame"
            type="circle"
            filter={['all', ['!', ['has', 'point_count']], ['get', 'is_acquired']]}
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
            }}
          />

          {/* Acquired spot badge image icon */}
          <Layer
            id="spot-acquired-badges"
            type="symbol"
            filter={['all', ['!', ['has', 'point_count']], ['get', 'is_acquired']]}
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
            }}
          />
        </GeoJSONSource>

        {/* [avatar] Grounded composite current-location avatar marker (blue-dot fallback when unavailable) */}
        {userLocation ? (
          <UserAvatarMarker
            ref={avatarMarkerRef}
            idPrefix="user-location"
            userLocation={userLocation}
            movementCourseDeg={userCourseDeg}
            initialZoom={initialZoom}
            // eslint-disable-next-line react-hooks/refs -- upstream develop code; intentional (see V272_README.md)
            initialCameraBearingDeg={currentBearingRef.current}
            mode="2d"
          />
        ) : null}

        {/* On-route midpoint travel time pill (tap to toggle foot <-> bike, matching map.js:667-687) */}
        {routeMidpointLabel ? (
          <Marker
            key={`route-time-label-${routeMidpointLabel.text}`}
            id="route-time-label"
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

        {/* Enlarged selected pin name pill tooltip matching map.js:3671-3730 */}
        {selectedSpot ? (
          <Marker
            id={`selected-tooltip-${selectedSpot.spotId}`}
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
            variant="2d"
            {...footprintOverlay}
          />
        ) : null}
      </Map>
      {customStyle && (
        <Text pointerEvents="none" style={styles.vectorCredit}>
          {VECTOR_ATTRIBUTION}
        </Text>
      )}

      {/* Right-side control stack matching html/map.html #map-control-stack */}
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
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  vectorCredit: {
    position: 'absolute',
    bottom: 8,
    left: 40,
    fontSize: 10,
    color: '#222',
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  container: {
    flex: 1,
    position: 'relative',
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
  controlPressed: {
    opacity: 0.78,
  },
});
