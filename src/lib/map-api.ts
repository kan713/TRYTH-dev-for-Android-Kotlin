import { DEFAULT_CHECKIN_RADIUS_M, EXPANDED_CHECKIN_RADIUS_M } from '@/constants/map';
import { tStatic } from '@/i18n';
import { apiFetch, getApiBaseUrl } from '@/lib/api';
import type {
  Coordinates,
  ItemsListApiResponse,
  MapItemEffects,
  MapSpot,
  SpotApiItem,
  SpotsApiResponse,
  UserBadgesApiResponse,
} from '@/types/map';

export const SPOTS_API_PATH = '/api/spots.php';
export const USER_BADGES_API_PATH = '/api/get_user_badges.php';
export const ITEMS_LIST_API_PATH = '/api/items/list.php';

/**
 * Resolves a spot's badge image to an absolute URL following the exact server/Web rule:
 * 1. Non-empty DB `badge_image_url` (returned as `badge_image_path` by api/spots.php)
 * 2. Fallback default path: `assets/badges/spot_<02d>.png`
 *
 * Source of truth:
 * - html/api/lib/spot_master.php `resolveBadgeImagePath` (lines 8-15)
 * - html/script/map/map.js `resolveBadgeImageUrl` (lines 1497-1508)
 */
export function resolveBadgeImageUrl(spotId: number, badgeImagePath?: string | null): string {
  const trimmed = typeof badgeImagePath === 'string' ? badgeImagePath.trim() : '';
  const relativeOrAbsolute =
    trimmed.length > 0
      ? trimmed
      : `assets/badges/spot_${String(spotId).padStart(2, '0')}.png`;

  if (/^https?:\/\//i.test(relativeOrAbsolute)) {
    return relativeOrAbsolute;
  }

  const baseUrl = getApiBaseUrl();
  const normalizedPath = relativeOrAbsolute.replace(/^\/+/, '');
  return `${baseUrl}/${normalizedPath}`;
}

/**
 * Fetches all spots from `GET /api/spots.php?q=...`.
 * Matches html/script/map/map.js `loadPlaces` (lines 2844-2868).
 */
export async function fetchSpots(
  userPos?: Coordinates | null,
  signal?: AbortSignal
): Promise<SpotApiItem[]> {
  const query: Record<string, string | number | undefined> = {
    q: '',
  };
  if (userPos && Number.isFinite(userPos.lat) && Number.isFinite(userPos.lng)) {
    query.user_lat = userPos.lat;
    query.user_lng = userPos.lng;
  }

  const response = await apiFetch<SpotsApiResponse>(SPOTS_API_PATH, {
    method: 'GET',
    query,
    signal,
  });

  if (response.status !== 'success' || !Array.isArray(response.spots)) {
    throw new Error(tStatic('map.spotsApiError'));
  }

  return response.spots;
}

export interface UserBadgesResult {
  loggedIn: boolean;
  userId: number | null;
  earnedDateBySpotId: Record<number, string>;
}

/**
 * Fetches the authenticated user's acquired badges from `GET /api/get_user_badges.php`.
 * Matches html/script/map/map.js `loadAcquiredSpotIds` (lines 1569-1609).
 */
export async function fetchUserBadges(signal?: AbortSignal): Promise<UserBadgesResult> {
  const response = await apiFetch<UserBadgesApiResponse>(USER_BADGES_API_PATH, {
    method: 'GET',
    signal,
  });

  if (response.status !== 'ok' || !response.logged_in) {
    return {
      loggedIn: false,
      userId: null,
      earnedDateBySpotId: {},
    };
  }

  const earnedDateBySpotId: Record<number, string> = {};
  for (const badge of response.badges ?? []) {
    const id = Number(badge.spot_id);
    if (Number.isFinite(id) && id > 0) {
      earnedDateBySpotId[id] =
        typeof badge.earned_date === 'string' && badge.earned_date.trim().length > 0
          ? badge.earned_date.trim()
          : '獲得済み';
    }
  }

  return {
    loggedIn: true,
    userId: typeof response.user_id === 'number' ? response.user_id : null,
    earnedDateBySpotId,
  };
}

/**
 * Fetches active spot item effects (`radius_expand`, `peek`) from `GET /api/items/list.php`.
 * Matches html/script/map/map.js `loadMapItemState` (lines 316-379).
 */
export async function fetchMapItemEffects(signal?: AbortSignal): Promise<MapItemEffects> {
  const response = await apiFetch<ItemsListApiResponse>(ITEMS_LIST_API_PATH, {
    method: 'GET',
    signal,
  });

  const quantities: Record<string, number> = {};
  const radiusExpandBySpotId: MapItemEffects['radiusExpandBySpotId'] = {};
  const peekBySpotId: MapItemEffects['peekBySpotId'] = {};

  if (response.status !== 'success' || !response.logged_in) {
    return {
      loggedIn: false,
      quantities,
      radiusExpandBySpotId,
      peekBySpotId,
    };
  }

  for (const item of response.items ?? []) {
    if (item && typeof item.code === 'string' && item.code.length > 0) {
      quantities[item.code] = Math.max(0, Number(item.quantity || 0));
    }
  }

  const nowMs = Date.now();
  for (const effect of response.active_effects ?? []) {
    const spotId = effect.spot_id !== null && effect.spot_id !== undefined ? Number(effect.spot_id) : NaN;
    const remainingSec = Math.max(0, Number(effect.remaining_sec || 0));
    if (!Number.isFinite(spotId) || spotId <= 0 || remainingSec <= 0) {
      continue;
    }

    const expiresAtMs = nowMs + remainingSec * 1000;
    if (effect.effect_type === 'radius_expand') {
      const radiusM = Number(effect.effect_params?.radius_m) || EXPANDED_CHECKIN_RADIUS_M;
      radiusExpandBySpotId[spotId] = {
        radiusM,
        expiresAt: effect.expires_at ?? '',
        expiresAtMs,
      };
    } else if (effect.effect_type === 'peek') {
      peekBySpotId[spotId] = {
        expiresAt: effect.expires_at ?? '',
        expiresAtMs,
      };
    }
  }

  return {
    loggedIn: true,
    quantities,
    radiusExpandBySpotId,
    peekBySpotId,
  };
}

/**
 * Merges `spots.php` records with `get_user_badges.php` acquired status and resolved badge URLs.
 */
export function buildMapSpots(
  rawSpots: readonly SpotApiItem[],
  badgesResult?: UserBadgesResult | null
): MapSpot[] {
  const earnedMap = badgesResult?.earnedDateBySpotId ?? {};

  return rawSpots
    .filter(
      (spot) =>
        Number.isFinite(Number(spot.spot_id)) &&
        Number.isFinite(Number(spot.latitude)) &&
        Number.isFinite(Number(spot.longitude))
    )
    .map((spot) => {
      const spotId = Number(spot.spot_id);
      const earnedDate = earnedMap[spotId] ?? null;
      const isAcquired = Boolean(earnedDate !== null || spot.is_acquired);
      const badgeImagePath = typeof spot.badge_image_path === 'string' ? spot.badge_image_path.trim() : '';

      return {
        spotId,
        name: spot.name ?? '',
        description: spot.description ?? '',
        category: typeof spot.category === 'string' ? spot.category.trim() : '',
        latitude: Number(spot.latitude),
        longitude: Number(spot.longitude),
        allowedRadiusM: Number(spot.allowed_radius_m) || DEFAULT_CHECKIN_RADIUS_M,
        presetDistanceM:
          spot.distance_m !== null && spot.distance_m !== undefined && Number.isFinite(Number(spot.distance_m))
            ? Number(spot.distance_m)
            : null,
        isAcquired,
        earnedDate,
        badgeName: spot.badge_name ?? '',
        badgeImagePath,
        badgeImageUrl: resolveBadgeImageUrl(spotId, badgeImagePath),
        prefecture: spot.prefecture ?? '',
        city: spot.city ?? '',
        tags: spot.tags ?? '',
      };
    });
}
