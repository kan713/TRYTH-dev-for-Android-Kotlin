import {
  AREA_FILTER_ALL,
  EXTERNAL_SEARCH_LIMIT,
  EXTERNAL_SEARCH_URL,
  EXTERNAL_SEARCH_VIEWBOX,
  NEARBY_LIST_MAX_ITEMS,
  OSM_USER_AGENT,
  PIN_MATCH_MAX_DISTANCE_M,
} from '@/constants/map';
import { getLocalizedAliases } from '@/i18n/catalog';
import { calculateDistanceMeters } from '@/lib/geo';
import type { Coordinates, MapSpot } from '@/types/map';

export interface ExternalPlaceItem {
  display_name?: string;
  name?: string;
  lat?: string | number;
  lon?: string | number;
}

export interface NearbySpotItem {
  spot: MapSpot;
  distanceM: number;
}

/**
 * Normalizes place names and search queries identically to Web `normalizePlaceName`
 * (`html/script/map/map.js:2610-2615`): NFKC, lowercase, strip whitespace & punctuation.
 */
export function normalizePlaceName(str = ''): string {
  return String(str)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, '')
    .trim();
}

/**
 * Extracts distinct non-empty spot category values in first-appearance order,
 * matching Web `getAreaFilterOptions` (`html/script/map/map.js:1296-1313`).
 */
export function getAreaFilterOptions(spots: readonly MapSpot[]): string[] {
  const seen = new Set<string>();
  const options: string[] = [];

  for (const spot of spots) {
    const cat = typeof spot.category === 'string' ? spot.category.trim() : '';
    if (cat && !seen.has(cat)) {
      seen.add(cat);
      options.push(cat);
    }
  }

  return options;
}

/**
 * Filters spots by active area/category chip, matching Web `renderSpots`
 * (`html/script/map/map.js:2749-2753`).
 */
export function filterSpotsByArea(
  spots: readonly MapSpot[],
  activeAreaFilter: string
): MapSpot[] {
  if (!activeAreaFilter || activeAreaFilter === AREA_FILTER_ALL) {
    return spots as MapSpot[];
  }
  return spots.filter((spot) => spot.category.trim() === activeAreaFilter);
}

/**
 * Client-side search across registered spots matching Web `findRegisteredPins`
 * (`html/script/map/map.js:2618-2660`):
 * - Checks exact name match first (including known multilingual aliases)
 * - Falls back to substring match over names, prefecture, city, prefecture+city, tags, split tags
 * - Supports multi-token AND matching when query has whitespace-separated tokens
 * - Returns exact matches if any exist, otherwise partial matches
 */
export function findRegisteredPins(
  query: string,
  targets: readonly MapSpot[]
): MapSpot[] {
  const term = normalizePlaceName(query);
  if (!term) return [];

  const exact: MapSpot[] = [];
  const partial: MapSpot[] = [];
  const tokens = String(query || '')
    .trim()
    .split(/\s+/)
    .map(normalizePlaceName)
    .filter(Boolean);

  for (const target of targets) {
    const names: string[] = [target.name, ...getLocalizedAliases(target.name)];
    if (target.name === '神戸ポートタワー') {
      names.push('神户港口塔', '神戶港塔', '고베 포트 타워', 'Kobe Port Tower');
    }
    const normalizedNames = names.map(normalizePlaceName).filter(Boolean);

    const geoAndTagFields = [
      target.prefecture,
      target.city,
      `${target.prefecture || ''}${target.city || ''}`,
      target.tags,
      ...String(target.tags || '').split(/\s+/),
    ]
      .map(normalizePlaceName)
      .filter(Boolean);

    if (normalizedNames.includes(term)) {
      exact.push(target);
      continue;
    }

    const allHaystacks = [...normalizedNames, ...geoAndTagFields];
    if (allHaystacks.some((val) => val.includes(term))) {
      partial.push(target);
    } else if (
      tokens.length > 1 &&
      tokens.every((tok) => allHaystacks.some((val) => val.includes(tok)))
    ) {
      partial.push(target);
    }
  }

  return exact.length > 0 ? exact : partial;
}

/**
 * Matches a single Nominatim external search item against registered client-held spots,
 * reproducing Web `matchPinFromExternalResult` (`html/script/map/map.js:2676-2706`):
 * - Matches by normalized name inclusion OR within `PIN_MATCH_MAX_DISTANCE_M` (150m)
 * - Selects the closest matching registered spot by Haversine distance
 */
export function matchPinFromExternalResult(
  extItem: ExternalPlaceItem,
  pinTargets: readonly MapSpot[]
): MapSpot | null {
  const extNameNorm = normalizePlaceName(extItem.display_name || extItem.name || '');
  const extLat = Number(extItem.lat);
  const extLng = Number(extItem.lon);
  const hasCoords = Number.isFinite(extLat) && Number.isFinite(extLng);

  let bestMatch: MapSpot | null = null;
  let bestDistance = Infinity;

  for (const pin of pinTargets) {
    const pinNameNorm = normalizePlaceName(pin.name);
    const nameMatched =
      pinNameNorm.length > 0 &&
      extNameNorm.length > 0 &&
      (extNameNorm.includes(pinNameNorm) || pinNameNorm.includes(extNameNorm));

    const dist = hasCoords
      ? calculateDistanceMeters(extLat, extLng, pin.latitude, pin.longitude)
      : Infinity;

    const nearMatched = dist <= PIN_MATCH_MAX_DISTANCE_M;

    if (nameMatched || nearMatched) {
      if (dist < bestDistance) {
        bestDistance = dist;
        bestMatch = pin;
      }
    }
  }

  return bestMatch;
}

/**
 * Fallback external place lookup via OpenStreetMap Nominatim (free public service,
 * no backend API call, no paid service) reproducing Web `searchExternalPlaces`
 * (`html/script/map/map.js:2708-2728`).
 */
export async function searchExternalPlaces(
  queryText: string,
  signal?: AbortSignal
): Promise<ExternalPlaceItem[]> {
  const params = new URLSearchParams({
    q: queryText,
    format: 'jsonv2',
    addressdetails: '1',
    limit: String(EXTERNAL_SEARCH_LIMIT),
    'accept-language': 'ja',
    viewbox: EXTERNAL_SEARCH_VIEWBOX,
    bounded: '1',
  });

  const res = await fetch(`${EXTERNAL_SEARCH_URL}?${params.toString()}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'User-Agent': OSM_USER_AGENT,
    },
    signal,
  });

  if (!res.ok) {
    throw new Error(`External search API error: ${res.status}`);
  }

  const data: unknown = await res.json();
  return Array.isArray(data) ? (data as ExternalPlaceItem[]) : [];
}

/**
 * Computes the nearest spots sorted by Haversine distance from `referencePoint`,
 * capped to `limit` (default 10), matching Web `updateNearbySpotsList`
 * (`html/script/map/map.js:3197-3231`).
 */
export function buildNearbySpotItems(
  spots: readonly MapSpot[],
  referencePoint: Coordinates,
  limit: number = NEARBY_LIST_MAX_ITEMS
): NearbySpotItem[] {
  const items: NearbySpotItem[] = spots.map((spot) => ({
    spot,
    distanceM: calculateDistanceMeters(
      referencePoint.lat,
      referencePoint.lng,
      spot.latitude,
      spot.longitude
    ),
  }));

  items.sort((a, b) => a.distanceM - b.distanceM);
  return items.slice(0, limit);
}
