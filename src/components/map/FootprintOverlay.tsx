import { UserAvatarMarker, type UserAvatarMarkerHandle } from './UserAvatarMarker';
import type { Coordinates } from '@/types/map';
import type { Ref } from 'react';
import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import { useMemo } from 'react';

import {
  BADGE_PIN_BORDER_COLOR,
  BADGE_PIN_CIRCLE_RADIUS,
  BADGE_PIN_ICON_SCALE,
  BADGE_PIN_SELECTED_BORDER_COLOR,
  BADGE_PIN_SELECTED_CIRCLE_RADIUS,
  BADGE_PIN_SELECTED_ICON_SCALE,
} from '@/constants/map';
import { Colors } from '@/constants/theme';
import type { FootprintPoint } from '@/lib/footprints';

import {
  buildSinglePointGeoJson,
  buildTrajectoryGeoJson,
  buildVisitedSpotsGeoJson,
  type VisitedSpotItem,
} from './footprintOverlayModel';

const BRAND_GREEN = Colors.light.primary;

export interface FootprintOverlayData {
  playback?: {
    coordinate: Coordinates;
    bearing: number | null;
    segment: number;
    following: boolean;
    stopFollowing: () => void;
  };
  points: FootprintPoint[];
  visitedItems: VisitedSpotItem[];
  onVisitedSpotPress: (item: VisitedSpotItem) => void;
}

export function FootprintOverlay({
  variant, initialZoom, markerRef, playback,
  points,
  visitedItems,
  onVisitedSpotPress,
}: FootprintOverlayData & { variant: '2d' | '3d'; initialZoom: number; markerRef: Ref<UserAvatarMarkerHandle> }) {
  const suffix = variant === '3d' ? '-3d' : '';
  const trajectoryLineGeoJson = useMemo(() => buildTrajectoryGeoJson(points), [points]);
  const singlePointGeoJson = useMemo(() => buildSinglePointGeoJson(points), [points]);
  const visitedSpotsGeoJson = useMemo(() => buildVisitedSpotsGeoJson(visitedItems), [visitedItems]);

  return (
    <>
      <GeoJSONSource id={`footprint-trajectory${suffix}-source`} data={trajectoryLineGeoJson}>
        <Layer
          id={`footprint-trajectory${suffix}-line`}
          type="line"
          layout={{
            'line-cap': 'round',
            'line-join': 'round',
          }}
          paint={{
            'line-color': BRAND_GREEN,
            'line-width': 4,
            'line-opacity': 0.92,
          }}
        />
      </GeoJSONSource>

      <GeoJSONSource id={`footprint-single-point${suffix}-source`} data={singlePointGeoJson}>
        <Layer
          id={`footprint-single-point${suffix}-circle`}
          type="circle"
          paint={{
            'circle-radius': 7,
            'circle-color': BRAND_GREEN,
            'circle-stroke-width': 2.5,
            'circle-stroke-color': '#FFFFFF',
          }}
        />
      </GeoJSONSource>

      <GeoJSONSource
        id={`footprint-visited-spots${suffix}-source`}
        data={visitedSpotsGeoJson}
        onPress={(event) => {
          event.stopPropagation();
          const id = Number(event.nativeEvent.features?.[0]?.properties?.spot_id);
          const item = visitedItems.find(({ spot }) => spot.spotId === id);
          if (item) onVisitedSpotPress(item);
        }}
      >
        <Layer
          id={`footprint-visited-spot${suffix}-selected-halo`}
          type="circle"
          filter={['==', ['get', 'is_selected'], true]}
          paint={{
            'circle-radius': 20,
            'circle-color': 'rgba(21, 128, 61, 0.25)',
          }}
        />
        <Layer
          id={`footprint-visited-spot${suffix}-circle`}
          type="circle"
          paint={{
            'circle-radius': [
              'case', ['get', 'is_selected'], BADGE_PIN_SELECTED_CIRCLE_RADIUS, BADGE_PIN_CIRCLE_RADIUS,
            ],
            'circle-color': '#FFFFFF',
            'circle-stroke-width': 3,
            'circle-stroke-color': [
              'case', ['get', 'is_selected'], BADGE_PIN_SELECTED_BORDER_COLOR, BADGE_PIN_BORDER_COLOR,
            ],
          }}
        />
        <Layer
          id={`footprint-visited-spot${suffix}-badge`}
          type="symbol"
          layout={{
            'icon-image': ['get', 'badge_icon_id'],
            'icon-anchor': 'center',
            'icon-size': [
              'case', ['get', 'is_selected'], BADGE_PIN_SELECTED_ICON_SCALE, BADGE_PIN_ICON_SCALE,
            ],
            'icon-allow-overlap': true,
            'icon-ignore-placement': true,
          }}
        />
      </GeoJSONSource>
      {playback && (
        <UserAvatarMarker
          key={playback.segment}
          ref={markerRef}
          idPrefix={'footprint-playback' + suffix}
          userLocation={playback.coordinate}
          movementCourseDeg={playback.bearing}
          initialZoom={initialZoom}
          mode={variant}
        />
      )}
    </>
  );
}
