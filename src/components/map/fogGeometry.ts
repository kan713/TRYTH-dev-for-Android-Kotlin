import type { LngLatBounds } from '@maplibre/maplibre-react-native';
import type { GeohashBounds } from '@/lib/footprints';

const FOG_MAX_HOLES = 20000;
const FOG_MAX_FEATURES = 60000;
const FOG_VIEWPORT_MARGIN_RATIO = 0.5;
export const FOG_VIEWPORT_DEBOUNCE_MS = 300;
const FOG_MIN_LAT = -85;
const FOG_MAX_LAT = 85;
const FOG_MIN_LNG = -180;
const FOG_MAX_LNG = 180;

// RFC 7946 counterclockwise exterior ring covering the Web Mercator world.
const WORLD_FOG_OUTER_RING: GeoJSON.Position[] = [
  [FOG_MIN_LNG, FOG_MIN_LAT],
  [FOG_MAX_LNG, FOG_MIN_LAT],
  [FOG_MAX_LNG, FOG_MAX_LAT],
  [FOG_MIN_LNG, FOG_MAX_LAT],
  [FOG_MIN_LNG, FOG_MIN_LAT],
];

export interface FogCell {
  bounds: GeohashBounds;
  centerLat: number;
  centerLng: number;
}

export function isValidLngLatBounds(bounds: unknown): bounds is LngLatBounds {
  return (
    Array.isArray(bounds) &&
    bounds.length === 4 &&
    typeof bounds[0] === 'number' &&
    typeof bounds[1] === 'number' &&
    typeof bounds[2] === 'number' &&
    typeof bounds[3] === 'number' &&
    Number.isFinite(bounds[0]) &&
    Number.isFinite(bounds[1]) &&
    Number.isFinite(bounds[2]) &&
    Number.isFinite(bounds[3])
  );
}

/**
 * Converts a geohash cell's bounds to an RFC 7946 clockwise interior hole ring.
 */
function cellBoundsToHoleRing(bounds: GeohashBounds): GeoJSON.Position[] | null {
  const minLat = Math.max(FOG_MIN_LAT, Math.min(FOG_MAX_LAT, bounds.minLat));
  const maxLat = Math.max(FOG_MIN_LAT, Math.min(FOG_MAX_LAT, bounds.maxLat));
  const minLng = Math.max(FOG_MIN_LNG, Math.min(FOG_MAX_LNG, bounds.minLng));
  const maxLng = Math.max(FOG_MIN_LNG, Math.min(FOG_MAX_LNG, bounds.maxLng));

  if (maxLat <= minLat || maxLng <= minLng) return null;

  return [
    [minLng, minLat],
    [minLng, maxLat],
    [maxLng, maxLat],
    [maxLng, minLat],
    [minLng, minLat],
  ];
}

export function buildFogGeoJson(
  decodedVisitedCells: readonly FogCell[],
  viewportBounds: LngLatBounds | null,
  fallbackCenter: readonly [number, number]
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  // Compute viewport center and expanded viewport bounds (+50% margin on each side).
  let centerLng = fallbackCenter[0];
  let centerLat = fallbackCenter[1];
  let expSouth = FOG_MIN_LAT;
  let expNorth = FOG_MAX_LAT;
  let expWest = FOG_MIN_LNG;
  let expEast = FOG_MAX_LNG;
  let wrapsAntimeridian = false;

  if (viewportBounds) {
    const [west, south, east, north] = viewportBounds;
    const latSpan = Math.max(0.001, north - south);
    const latMargin = latSpan * FOG_VIEWPORT_MARGIN_RATIO;
    expSouth = Math.max(FOG_MIN_LAT, south - latMargin);
    expNorth = Math.min(FOG_MAX_LAT, north + latMargin);
    centerLat = (south + north) / 2;

    if (east >= west) {
      const lngSpan = Math.max(0.001, east - west);
      const lngMargin = lngSpan * FOG_VIEWPORT_MARGIN_RATIO;
      expWest = Math.max(FOG_MIN_LNG, west - lngMargin);
      expEast = Math.min(FOG_MAX_LNG, east + lngMargin);
      centerLng = (west + east) / 2;
    } else {
      wrapsAntimeridian = true;
      const lngSpan = Math.max(0.001, 360 - (west - east));
      const lngMargin = lngSpan * FOG_VIEWPORT_MARGIN_RATIO;
      expWest = Math.max(FOG_MIN_LNG, west - lngMargin);
      expEast = Math.min(FOG_MAX_LNG, east + lngMargin);
      const rawCenter = west + lngSpan / 2;
      centerLng = rawCenter > 180 ? rawCenter - 360 : rawCenter;
    }
  }

  const cosLat = Math.max(0.1, Math.cos((centerLat * Math.PI) / 180));
  const distSqToCenter = (item: FogCell): number => {
    const dLat = item.centerLat - centerLat;
    let dLng = item.centerLng - centerLng;
    if (dLng > 180) dLng -= 360;
    else if (dLng < -180) dLng += 360;
    const scaledDLng = dLng * cosLat;
    return dLat * dLat + scaledDLng * scaledDLng;
  };

  const candidates: FogCell[] = [];
  for (const item of decodedVisitedCells) {
    if (viewportBounds) {
      const b = item.bounds;
      if (b.maxLat < expSouth || b.minLat > expNorth) continue;
      if (wrapsAntimeridian) {
        const inWestBand = b.maxLng >= expWest;
        const inEastBand = b.minLng <= expEast;
        if (!inWestBand && !inEastBand) continue;
      } else if (b.maxLng < expWest || b.minLng > expEast) {
        continue;
      }
    }
    candidates.push(item);
  }

  if (candidates.length > FOG_MAX_HOLES) {
    candidates.sort((a, b) => distSqToCenter(a) - distSqToCenter(b));
    candidates.length = FOG_MAX_HOLES;
  }

  const coordinates: GeoJSON.Position[][] = [WORLD_FOG_OUTER_RING];
  const result: GeoJSON.FeatureCollection<GeoJSON.Polygon> = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { zone: 'far' },
      geometry: { type: 'Polygon', coordinates },
    }],
  };
  const first = candidates[0]?.bounds;
  if (!first) return result;

  const spanLng = first.maxLng - first.minLng;
  const spanLat = first.maxLat - first.minLat;
  const key = (rect: GeohashBounds) => {
    const lng = (rect.minLng + rect.maxLng) / 2;
    const lat = (rect.minLat + rect.maxLat) / 2;
    return `${Math.round(lng / spanLng)}:${Math.round(lat / spanLat)}`;
  };

  type RectMap = Map<string, GeohashBounds>;
  const s0: RectMap = new Map();
  for (const { bounds } of candidates) s0.set(key(bounds), bounds);

  function dilate(input: RectMap): RectMap | null {
    const output = new Map(input);
    for (const rect of input.values()) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (!dx && !dy) continue;
          const neighbor = {
            minLng: rect.minLng + dx * spanLng,
            maxLng: rect.maxLng + dx * spanLng,
            minLat: rect.minLat + dy * spanLat,
            maxLat: rect.maxLat + dy * spanLat,
          };
          output.set(key(neighbor), neighbor);
          // Holes plus all bands. The count can only grow during dilation.
          if (output.size + (output.size - s0.size) > FOG_MAX_FEATURES) return null;
        }
      }
    }
    return output;
  }

  const s1 = dilate(s0);
  const s2 = s1 && dilate(s1);
  const outer = s2 ?? s1 ?? s0;
  for (const [id, rect] of outer) {
    const ring = cellBoundsToHoleRing(rect);
    if (!ring) continue;
    coordinates.push(ring);
    if (s0.has(id)) continue;
    result.features.push({
      type: 'Feature',
      properties: { zone: s1?.has(id) ? 'near' : 'mid' },
      geometry: { type: 'Polygon', coordinates: [ring.slice().reverse()] },
    });
  }
  return result;
}
