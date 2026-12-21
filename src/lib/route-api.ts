import type { LngLatBounds } from '@maplibre/maplibre-react-native';

import {
  OSM_USER_AGENT,
  OSRM_ROUTE_PROFILE_URLS,
  ROUTE_PROFILE_ORDER,
} from '@/constants/map';
import type { TranslationKey, TranslationParams } from '@/i18n';
import { calculateDistanceMeters } from '@/lib/geo';
import type {
  Coordinates,
  ProfileRouteData,
  RouteDestination,
  RouteProfile,
} from '@/types/map';

type TranslateFn = (key: TranslationKey, params?: TranslationParams) => string;

interface OsrmRouteApiResponse {
  code?: string;
  routes?: {
    distance?: number;
    duration?: number;
    geometry?: {
      type?: string;
      coordinates?: [number, number][];
    };
  }[];
}

export class RouteNotFoundError extends Error {
  constructor() {
    super('ROUTE_NOT_FOUND');
    this.name = 'RouteNotFoundError';
  }
}

export function getRouteProfileLabelKey(profile: RouteProfile): TranslationKey {
  switch (profile) {
    case 'foot':
      return 'route.profileFoot';
    case 'bike':
      return 'route.profileBike';
    case 'car':
      return 'route.profileCar';
  }
}

/**
 * Formats travel duration identically to Web `formatRouteDuration` (`map.js:438-444`):
 * `Math.max(1, Math.round(durationSec / 60))` -> "約○分" / "約○時間" / "約○時間○分".
 */
export function formatRouteDuration(durationSec: number, t: TranslateFn): string {
  const totalMinutes = Math.max(1, Math.round(durationSec / 60));
  if (totalMinutes < 60) {
    return t('route.durationApproxMin', { minutes: totalMinutes });
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0
    ? t('route.durationApproxHours', { hours })
    : t('route.durationApproxHoursMin', { hours, minutes });
}

/**
 * Short travel duration for on-route midpoint labels & profile pills, matching
 * Web `formatRouteDurationShort` (`map.js:447-453`): "○分" / "○時間" / "○時間○分".
 */
export function formatRouteDurationShort(durationSec: number, t: TranslateFn): string {
  const totalMinutes = Math.max(1, Math.round(durationSec / 60));
  if (totalMinutes < 60) {
    return t('route.durationShortMin', { minutes: totalMinutes });
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0
    ? t('route.durationShortHours', { hours })
    : t('route.durationShortHoursMin', { hours, minutes });
}

/**
 * Builds the midpoint time label string matching Web `buildRouteTimeLabelText`
 * (`map.js:604-613`), e.g. "徒歩 21分 ・ 自転車 7分".
 */
export function buildRouteTimeLabelText(
  routesByProfile: Partial<Record<RouteProfile, ProfileRouteData>>,
  t: TranslateFn
): string {
  const parts: string[] = [];
  if (routesByProfile.foot) {
    parts.push(
      `${t('route.profileFoot')} ${formatRouteDurationShort(routesByProfile.foot.durationSec, t)}`
    );
  }
  if (routesByProfile.bike) {
    parts.push(
      `${t('route.profileBike')} ${formatRouteDurationShort(routesByProfile.bike.durationSec, t)}`
    );
  }
  return parts.join(t('route.midpointJoiner'));
}

/**
 * Computes the exact half-distance point [lng, lat] along a route LineString,
 * matching Web `getRouteMidpointLatLng` (`map.js:616-644`).
 */
export function computeRouteMidpoint(
  coordinates: readonly GeoJSON.Position[]
): [number, number] | null {
  if (!coordinates.length) return null;
  if (coordinates.length === 1) {
    const [lng, lat] = coordinates[0];
    return Number.isFinite(lng) && Number.isFinite(lat) ? [lng, lat] : null;
  }

  const segmentLengths: number[] = [];
  let totalLength = 0;

  for (let i = 1; i < coordinates.length; i += 1) {
    const [lng1, lat1] = coordinates[i - 1];
    const [lng2, lat2] = coordinates[i];
    const length = calculateDistanceMeters(lat1, lng1, lat2, lng2);
    segmentLengths.push(length);
    totalLength += length;
  }

  let remaining = totalLength / 2;
  for (let i = 0; i < segmentLengths.length; i += 1) {
    if (remaining <= segmentLengths[i]) {
      const ratio = segmentLengths[i] === 0 ? 0 : remaining / segmentLengths[i];
      const [lng1, lat1] = coordinates[i];
      const [lng2, lat2] = coordinates[i + 1];
      return [lng1 + (lng2 - lng1) * ratio, lat1 + (lat2 - lat1) * ratio];
    }
    remaining -= segmentLengths[i];
  }

  const last = coordinates[coordinates.length - 1];
  return [last[0], last[1]];
}

/**
 * Computes [west, south, east, north] bounds enclosing a route LineString.
 */
export function computeRouteBounds(
  coordinates: readonly GeoJSON.Position[]
): LngLatBounds | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  let validCount = 0;

  for (const coord of coordinates) {
    const [lng, lat] = coord;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    validCount += 1;
    if (lng < west) west = lng;
    if (lng > east) east = lng;
    if (lat < south) south = lat;
    if (lat > north) north = lat;
  }

  if (validCount === 0) return null;

  if (west === east && south === north) {
    const delta = 0.002;
    return [west - delta, south - delta, east + delta, north + delta];
  }

  return [west, south, east, north];
}

/**
 * Queries a single free OpenStreetMap.de OSRM profile endpoint with the exact
 * URL and query parameters used by Web `searchRouteToSpot` (`map.js:756-771`).
 */
export async function fetchRouteForProfile(
  origin: Coordinates,
  destination: Pick<RouteDestination, 'lat' | 'lng'>,
  profile: RouteProfile,
  signal?: AbortSignal
): Promise<ProfileRouteData> {
  const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
  const url = `${OSRM_ROUTE_PROFILE_URLS[profile]}/${coordinates}?overview=full&geometries=geojson&steps=false`;

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': OSM_USER_AGENT,
    },
    signal,
  });

  if (!res.ok) {
    throw new Error(`OSRM route API error: ${res.status}`);
  }

  const data = (await res.json()) as OsrmRouteApiResponse;
  const route = data?.routes?.[0];
  const coords = route?.geometry?.coordinates;
  if (data?.code !== 'Ok' || !Array.isArray(coords) || coords.length === 0) {
    throw new RouteNotFoundError();
  }

  return {
    distanceM: Number(route?.distance) || 0,
    durationSec: Number(route?.duration) || 0,
    geometry: {
      type: 'LineString',
      coordinates: coords,
    },
  };
}

export interface FetchAllRoutesOutcome {
  routesByProfile: Partial<Record<RouteProfile, ProfileRouteData>>;
  errorsByProfile: Partial<Record<RouteProfile, unknown>>;
}

/**
 * Fetches foot, bike, and car routes concurrently (matching Web `Promise.allSettled`,
 * `map.js:773-782`) so all three travel times and instant profile switching are available
 * with the exact same request volume as Web.
 */
export async function fetchAllProfileRoutes(
  origin: Coordinates,
  destination: Pick<RouteDestination, 'lat' | 'lng'>,
  signal?: AbortSignal
): Promise<FetchAllRoutesOutcome> {
  const results = await Promise.allSettled(
    ROUTE_PROFILE_ORDER.map((profile) =>
      fetchRouteForProfile(origin, destination, profile, signal)
    )
  );

  const routesByProfile: Partial<Record<RouteProfile, ProfileRouteData>> = {};
  const errorsByProfile: Partial<Record<RouteProfile, unknown>> = {};

  results.forEach((result, index) => {
    const profile = ROUTE_PROFILE_ORDER[index];
    if (result.status === 'fulfilled') {
      routesByProfile[profile] = result.value;
    } else {
      errorsByProfile[profile] = result.reason;
    }
  });

  return { routesByProfile, errorsByProfile };
}
