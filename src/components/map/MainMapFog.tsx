import { GeoJSONSource, Layer, type LngLatBounds, type MapRef } from '@maplibre/maplibre-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { MAIN_FOG_FILL_COLOR, MAIN_FOG_FILL_OPACITY } from '@/constants/map';
import {
  buildFogGeoJson,
  FOG_VIEWPORT_DEBOUNCE_MS,
  isValidLngLatBounds,
  type FogCell,
} from './fogGeometry';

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

const EMPTY_CELLS: readonly FogCell[] = [];

export function MainMapFog({
  cells = EMPTY_CELLS,
  bounds,
  fallbackCenter,
  suffix = '',
}: {
  cells?: readonly FogCell[];
  bounds: LngLatBounds | null;
  fallbackCenter: readonly [number, number];
  suffix?: '' | '-3d';
}) {
  const [lng, lat] = fallbackCenter;
  const data = useMemo(
    () => buildFogGeoJson(cells, bounds, [lng, lat]),
    [cells, bounds, lng, lat]
  );

  return (
    <GeoJSONSource id={`main-fog-source${suffix}`} data={data}>
      <Layer
        id={`main-fog-fill${suffix}`}
        type="fill"
        paint={{
          'fill-color': MAIN_FOG_FILL_COLOR,
          'fill-opacity': MAIN_FOG_FILL_OPACITY,
        }}
      />
    </GeoJSONSource>
  );
}
