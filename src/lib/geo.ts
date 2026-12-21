import type { LngLatBounds } from '@maplibre/maplibre-react-native';

import { EARTH_RADIUS_M, RANGE_CIRCLE_SEGMENTS } from '@/constants/map';
import type { Coordinates, MapSpot } from '@/types/map';

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Computes spherical Haversine distance in meters between two WGS84 coordinates.
 *
 * Matches:
 * - html/api/lib/geo.php `calculateDistanceMeters` (R = 6,371,000m)
 * - html/api/spots.php `haversineMeters` (R = 6,371,000m)
 * - Leaflet `map.distance` (`L.CRS.Earth.R = 6,371,000m`)
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = degToRad(lat2 - lat1);
  const dLng = degToRad(lng2 - lng1);
  const lat1Rad = degToRad(lat1);
  const lat2Rad = degToRad(lat2);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const a = sinDLat * sinDLat + Math.cos(lat1Rad) * Math.cos(lat2Rad) * sinDLng * sinDLng;
  return EARTH_RADIUS_M * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Formats distance in meters identically to Web map.js `formatDistanceM` (lines 1-6).
 * - >= 1000m -> "X.Xkm"
 * - < 1000m  -> "X.Xm"
 */
export function formatDistanceM(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1)}km`;
  }
  return `${meters.toFixed(1)}m`;
}

/**
 * Formats remaining item effect seconds as ceiling minutes (min 1), matching map.js:272-274.
 */
export function formatRemainingMinutes(remainingSec: number): number {
  return Math.max(1, Math.ceil(Math.max(0, remainingSec) / 60));
}

/**
 * Computes [west, south, east, north] bounds enclosing all valid spots.
 * Returns null if no valid coordinates exist.
 */
export function computeSpotsBounds(spots: readonly MapSpot[]): LngLatBounds | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  let validCount = 0;

  for (const spot of spots) {
    if (!Number.isFinite(spot.latitude) || !Number.isFinite(spot.longitude)) {
      continue;
    }
    validCount += 1;
    if (spot.longitude < west) west = spot.longitude;
    if (spot.longitude > east) east = spot.longitude;
    if (spot.latitude < south) south = spot.latitude;
    if (spot.latitude > north) north = spot.latitude;
  }

  if (validCount === 0) {
    return null;
  }

  // Avoid degenerate zero-area bounds when only a single spot exists.
  if (west === east && south === north) {
    const delta = 0.005;
    return [west - delta, south - delta, east + delta, north + delta];
  }

  return [west, south, east, north];
}

/**
 * Builds a GeoJSON Polygon approximating a circle of `radiusMeters` around `center`.
 * Used to render the 50m check-in range circle around the user's current location.
 */
export function createRangeCircleGeoJson(
  center: Coordinates,
  radiusMeters: number,
  segments: number = RANGE_CIRCLE_SEGMENTS
): GeoJSON.Feature<GeoJSON.Polygon> {
  const latRad = degToRad(center.lat);
  const angularRadius = radiusMeters / EARTH_RADIUS_M;
  const latDeltaDeg = (angularRadius * 180) / Math.PI;
  const cosLat = Math.max(1e-6, Math.cos(latRad));
  const lngDeltaDeg = latDeltaDeg / cosLat;

  const ring: GeoJSON.Position[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const angle = (i / segments) * 2 * Math.PI;
    const lng = center.lng + lngDeltaDeg * Math.cos(angle);
    const lat = center.lat + latDeltaDeg * Math.sin(angle);
    ring.push([lng, lat]);
  }

  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  };
}
