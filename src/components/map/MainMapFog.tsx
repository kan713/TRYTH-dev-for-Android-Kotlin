import { GeoJSONSource, Layer, type LngLatBounds, type MapRef } from '@maplibre/maplibre-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import {
  MAIN_FOG_FEATHER_MID_OPACITY,
  MAIN_FOG_FEATHER_NEAR_OPACITY,
  MAIN_FOG_FILL_COLOR,
  MAIN_FOG_FILL_OPACITY,
} from '@/constants/map';
import {
  getPointsForBounds,
  subscribeFootprintUpdates,
} from '@/lib/footprints';
import { processTrackPoints } from '@/lib/footprint-track';
import { calculateDistanceMeters } from '@/lib/geo';
import { buildCorridorFogGeoJson, CORRIDOR_RADIUS_M } from './corridorGeometry';
import {
  FOG_VIEWPORT_DEBOUNCE_MS,
  isValidLngLatBounds,
  type FogCell,
} from './fogGeometry';
import { segments } from './footprintOverlayModel';

export function useFogViewport(mapRef: RefObject<MapRef | null>) {
  const [bounds, setBounds] = useState<LngLatBounds | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const initializeFog = useCallback(() => {
    void mapRef.current?.getBounds().then((initial) => {
      if (isValidLngLatBounds(initial)) setBounds((current) => current ?? initial);
    }).catch(() => {
      // Region changes also supply bounds if the map isn't ready yet.
    });
  }, [mapRef]);

  const updateFogBounds = useCallback((next: LngLatBounds) => {
    if (!isValidLngLatBounds(next)) return;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setBounds(next), FOG_VIEWPORT_DEBOUNCE_MS);
  }, []);

  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
  }, []);

  return { bounds, initializeFog, updateFogBounds };
}

function useCorridorSegments(bounds: LngLatBounds | null) {
  const [tracks, setTracks] = useState<readonly (readonly [number, number][])[]>([]);
  const latestBounds = useRef(bounds);
  const generation = useRef(0);

  const reload = useCallback(async () => {
    const request = ++generation.current;
    if (!latestBounds.current) return;
    const [west, south, east, north] = latestBounds.current;
    const centerLatRad = ((south + north) * Math.PI) / 360;
    const padLat = (CORRIDOR_RADIUS_M + 150) / 110540;
    const padLng = (CORRIDOR_RADIUS_M + 150) / (111320 * Math.max(0.1, Math.cos(centerLatRad)));
    try {
      const points = await getPointsForBounds(west - padLng, south - padLat, east + padLng, north + padLat);
      if (request !== generation.current) return;

      const next: [number, number][][] = [];
      for (const { start, end } of segments(points)) {
        const track = processTrackPoints(points.slice(start, end));
        const line: [number, number][] = [];
        for (let i = 0; i < track.length; i++) {
          const { lng, lat } = track[i];
          const last = line[line.length - 1];
          if (last && i < track.length - 1 && calculateDistanceMeters(last[1], last[0], lat, lng) < 10) {
            continue;
          }
          line.push([lng, lat]);
        }
        if (line.length) next.push(line);
      }
      setTracks(next);
    } catch {
      // Keep the last successful snapshot until the next reload.
    }
  }, []);

  useEffect(() => {
    latestBounds.current = bounds;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- upstream develop code; intentional (see V272_README.md)
    void reload();
  }, [bounds, reload]);

  useEffect(() => {
    const unsubscribe = subscribeFootprintUpdates(reload);
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- upstream develop code; intentional (see V272_README.md)
      generation.current++;
      unsubscribe();
    };
  }, [reload]);

  return tracks;
}

const EMPTY_CELLS: readonly FogCell[] = [];

export function MainMapFog({
  cells = EMPTY_CELLS,
  bounds,
  fallbackCenter,
  belowLayerId,
  suffix = '',
}: {
  cells?: readonly FogCell[];
  bounds: LngLatBounds | null;
  fallbackCenter: readonly [number, number];
  belowLayerId?: string;
  suffix?: '' | '-3d';
}) {
  const [lng, lat] = fallbackCenter;
  const corridorSegments = useCorridorSegments(bounds);
  const data = useMemo(
    () => buildCorridorFogGeoJson(corridorSegments, cells, bounds, [lng, lat]),
    [corridorSegments, cells, bounds, lng, lat]
  );

  return (
    <GeoJSONSource id={`main-fog-source${suffix}`} data={data}>
      <Layer
        id={`main-fog-fill${suffix}`}
        type="fill"
        beforeId={belowLayerId}
        filter={['==', ['get', 'zone'], 'far']}
        paint={{
          'fill-color': MAIN_FOG_FILL_COLOR,
          'fill-opacity': MAIN_FOG_FILL_OPACITY,
          'fill-antialias': false,
        }}
      />
      <Layer
        id={`main-fog-fill-mid${suffix}`}
        type="fill"
        beforeId={belowLayerId}
        filter={['==', ['get', 'zone'], 'mid']}
        paint={{
          'fill-color': MAIN_FOG_FILL_COLOR,
          'fill-opacity': MAIN_FOG_FEATHER_MID_OPACITY,
          'fill-antialias': false,
        }}
      />
      <Layer
        id={`main-fog-fill-near${suffix}`}
        type="fill"
        beforeId={belowLayerId}
        filter={['==', ['get', 'zone'], 'near']}
        paint={{
          'fill-color': MAIN_FOG_FILL_COLOR,
          'fill-opacity': MAIN_FOG_FEATHER_NEAR_OPACITY,
          'fill-antialias': false,
        }}
      />
    </GeoJSONSource>
  );
}
