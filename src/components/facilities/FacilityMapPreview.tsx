import {
  Camera,
  GeoJSONSource,
  type ImageEntry,
  Images,
  Layer,
  Map,
  RasterSource,
  TransformRequestManager,
} from '@maplibre/maplibre-react-native';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  type NativeSyntheticEvent,
  StyleSheet,
  useColorScheme,
  View,
} from 'react-native';

import {
  BADGE_FALLBACK_ICON_ID,
  BADGE_PIN_BORDER_COLOR,
  BADGE_PIN_CIRCLE_RADIUS,
  BADGE_PIN_ICON_SCALE,
  BASE_RASTER_MAP_STYLE,
  DEFAULT_PIN_ICON_ID,
  FACILITY_PREVIEW_MAP_ZOOM,
  MAP_3D_BACKGROUND_COLOR,
  MAP_3D_MAX_ZOOM,
  MAP_3D_MIN_ZOOM,
  MAP_3D_STYLE_LOAD_TIMEOUT_MS,
  OPENFREEMAP_LIBERTY_STYLE_URL,
  OSM_ATTRIBUTION,
  OSM_MAX_ZOOM,
  OSM_MIN_ZOOM,
  OSM_RASTER_TILE_URL,
  OSM_TILE_HOST_PATTERN,
  OSM_TILE_SIZE,
  OSM_USER_AGENT,
} from '@/constants/map';
import { useI18n } from '@/i18n';

const DEFAULT_PIN_ASSET = require('@/assets/images/pin-default.png');
const BADGE_FALLBACK_ASSET = require('@/assets/images/badge-fallback.png');

/** Slightly enlarged pin scale so the single spot pin reads clearly in the 220pt preview box. */
const PREVIEW_UNACQUIRED_PIN_SIZE = 1.35;

export interface FacilityMapPreviewProps {
  spotId: number;
  name: string;
  lat: number;
  lng: number;
  isAcquired: boolean;
  badgeImageUrl: string | null;
}

/**
 * Self-contained in-app MapLibre preview for the facility detail modal, replacing
 * Web's Google Maps `<iframe>` embed (`html/kankoupage.html:193-201, 648-652`, `z=16`).
 *
 * Design notes:
 * - Reuses slice-3a's free OpenFreeMap `liberty` vector style (`OPENFREEMAP_LIBERTY_STYLE_URL`,
 *   spec §1.5) in top-down 2D framing (`pitch: 0`, `bearing: 0`, `zoom: 16`) with automatic
 *   fallback to slice-1b's OSM raster style if OpenFreeMap fails to load.
 * - Reuses the same acquired badge / default pin sprites as `Map2DView` and `Map3DView`.
 * - Uses `androidView="texture"` so rendering inside `<Modal>` + `<ScrollView>` clips cleanly
 *   to rounded corners and never interferes with the main Map tab's native `GLSurfaceView`.
 * - Holds zero shared state with the main Map screens.
 */
export const FacilityMapPreview = memo(function FacilityMapPreview({
  spotId,
  name,
  lat,
  lng,
  isAcquired,
  badgeImageUrl,
}: FacilityMapPreviewProps) {
  const isDark = useColorScheme() === 'dark';
  const { t } = useI18n();

  const [useRasterFallback, setUseRasterFallback] = useState(false);
  const [isStyleReady, setIsStyleReady] = useState(false);
  const [badgeImageMissing, setBadgeImageMissing] = useState(false);

  const badgeIconId = `facility_preview_badge_${spotId}`;

  useEffect(() => {
    setBadgeImageMissing(false);
  }, [spotId, badgeImageUrl]);

  useEffect(() => {
    if (!useRasterFallback) return;
    TransformRequestManager.addHeader({
      id: 'kankore-osm-user-agent',
      match: OSM_TILE_HOST_PATTERN,
      name: 'User-Agent',
      value: OSM_USER_AGENT,
    });
  }, [useRasterFallback]);

  // Safety timeout so the loading spinner never lingers if style events are delayed.
  useEffect(() => {
    if (isStyleReady) return;
    const timer = setTimeout(() => {
      setIsStyleReady(true);
    }, MAP_3D_STYLE_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [isStyleReady, useRasterFallback]);

  const mapImages = useMemo<Record<string, ImageEntry>>(() => {
    const entries: Record<string, ImageEntry> = {
      [DEFAULT_PIN_ICON_ID]: DEFAULT_PIN_ASSET,
      [BADGE_FALLBACK_ICON_ID]: BADGE_FALLBACK_ASSET,
    };

    if (isAcquired) {
      entries[badgeIconId] =
        badgeImageMissing || !badgeImageUrl ? BADGE_FALLBACK_ASSET : badgeImageUrl;
    }

    return entries;
  }, [badgeIconId, badgeImageMissing, badgeImageUrl, isAcquired]);

  const handleImageMissing = useCallback(
    (event: NativeSyntheticEvent<{ image: string }>) => {
      if (event.nativeEvent.image === badgeIconId) {
        setBadgeImageMissing(true);
      }
    },
    [badgeIconId]
  );

  const spotGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: spotId,
          geometry: {
            type: 'Point',
            coordinates: [lng, lat],
          },
          properties: {
            spot_id: spotId,
            is_acquired: isAcquired,
          },
        },
      ],
    }),
    [isAcquired, lat, lng, spotId]
  );

  const handleStyleLoaded = useCallback(() => {
    setIsStyleReady(true);
  }, []);

  const handleMapLoadFailed = useCallback(() => {
    if (!useRasterFallback) {
      setIsStyleReady(false);
      setUseRasterFallback(true);
      return;
    }
    setIsStyleReady(true);
  }, [useRasterFallback]);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t('facilities.modalMapPreviewA11y', { name })}
      style={[
        styles.container,
        { backgroundColor: isDark ? '#0F172A' : MAP_3D_BACKGROUND_COLOR },
      ]}
    >
      <Map
        key={useRasterFallback ? 'preview-raster' : 'preview-vector'}
        style={styles.map}
        mapStyle={useRasterFallback ? BASE_RASTER_MAP_STYLE : OPENFREEMAP_LIBERTY_STYLE_URL}
        androidView="texture"
        dragPan
        touchZoom
        doubleTapZoom
        touchRotate={false}
        touchPitch={false}
        compass={false}
        logo={false}
        attribution
        attributionPosition={{ bottom: 6, left: 6 }}
        onDidFinishLoadingStyle={handleStyleLoaded}
        onDidFinishLoadingMap={handleStyleLoaded}
        onDidFailLoadingMap={handleMapLoadFailed}
      >
        <Camera
          initialViewState={{
            center: [lng, lat],
            zoom: FACILITY_PREVIEW_MAP_ZOOM,
            pitch: 0,
            bearing: 0,
          }}
          minZoom={MAP_3D_MIN_ZOOM}
          maxZoom={MAP_3D_MAX_ZOOM}
        />

        {useRasterFallback ? (
          <RasterSource
            id="facility-preview-osm-source"
            tiles={[OSM_RASTER_TILE_URL]}
            tileSize={OSM_TILE_SIZE}
            minzoom={OSM_MIN_ZOOM}
            maxzoom={OSM_MAX_ZOOM}
            attribution={OSM_ATTRIBUTION}
          >
            <Layer id="facility-preview-osm-layer" type="raster" />
          </RasterSource>
        ) : null}

        <Images images={mapImages} onImageMissing={handleImageMissing} />

        <GeoJSONSource id="facility-preview-spot-source" data={spotGeoJson}>
          {isAcquired ? (
            <>
              <Layer
                id="facility-preview-acquired-frame"
                type="circle"
                paint={{
                  'circle-radius': BADGE_PIN_CIRCLE_RADIUS,
                  'circle-color': '#FFFFFF',
                  'circle-stroke-width': 3,
                  'circle-stroke-color': BADGE_PIN_BORDER_COLOR,
                }}
              />
              <Layer
                id="facility-preview-acquired-badge"
                type="symbol"
                layout={{
                  'icon-image': badgeIconId,
                  'icon-anchor': 'center',
                  'icon-size': BADGE_PIN_ICON_SCALE,
                  'icon-allow-overlap': true,
                  'icon-ignore-placement': true,
                }}
              />
            </>
          ) : (
            <Layer
              id="facility-preview-unacquired-pin"
              type="symbol"
              layout={{
                'icon-image': DEFAULT_PIN_ICON_ID,
                'icon-anchor': 'bottom',
                'icon-size': PREVIEW_UNACQUIRED_PIN_SIZE,
                'icon-allow-overlap': true,
                'icon-ignore-placement': true,
              }}
            />
          )}
        </GeoJSONSource>
      </Map>

      {!isStyleReady ? (
        <View style={[StyleSheet.absoluteFill, styles.loadingOverlay]} pointerEvents="none">
          <ActivityIndicator size="small" color={isDark ? '#34D399' : '#13805B'} />
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  map: {
    flex: 1,
  },
  loadingOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
