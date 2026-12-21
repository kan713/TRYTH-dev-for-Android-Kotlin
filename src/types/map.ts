/**
 * Map domain API contracts matching the PHP backend:
 * - GET /api/spots.php
 * - GET /api/get_user_badges.php
 * - GET /api/items/list.php
 */

export interface Coordinates {
  lat: number;
  lng: number;
}

export type MapRenderMode = '2d' | '3d';

export interface MapViewport {
  /** Geographic center in MapLibre [lng, lat] order. */
  center: [number, number];
  zoom: number;
}

export interface MapBoundsPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MapCameraFocusTarget {
  lat: number;
  lng: number;
  zoom?: number;
  /** Optional [west, south, east, north] bounds for multi-spot or route fitBounds framing. */
  bounds?: [number, number, number, number];
  /** Optional maxZoom cap applied after fitBounds (e.g. 16 for search/area fit, 17 for 3D route). */
  maxZoom?: number;
  /** Optional uniform or per-edge fitBounds padding in points. */
  padding?: number | MapBoundsPadding;
  key: string;
}

export type RouteProfile = 'foot' | 'bike' | 'car';

export interface RouteDestination {
  spotId: number | null;
  name: string;
  lat: number;
  lng: number;
}

export interface ProfileRouteData {
  distanceM: number;
  durationSec: number;
  geometry: GeoJSON.LineString;
}

export interface ActiveRouteState {
  destination: RouteDestination;
  profile: RouteProfile;
  geojson: GeoJSON.Feature<GeoJSON.LineString> | null;
  distanceM: number;
  durationSec: number;
  routesByProfile: Partial<Record<RouteProfile, ProfileRouteData>>;
  origin: Coordinates;
  fetchedAt: number;
}

export interface RouteMidpointLabel {
  text: string;
  lngLat: [number, number];
}

export interface MapViewHandle {
  getViewport: () => Promise<MapViewport>;
}

export interface SpotApiItem {
  spot_id: number;
  name: string;
  description: string;
  category: string;
  latitude: number;
  longitude: number;
  allowed_radius_m: number;
  distance_m: number | null;
  is_acquired: boolean;
  badge_name: string;
  badge_image_path: string;
  prefecture: string;
  city: string;
  tags: string;
  wiki_title?: string | null;
  wiki_extract?: string | null;
  wiki_url?: string | null;
  wiki_thumbnail_url?: string | null;
  wiki_fetched_at?: string | null;
}

export interface SpotsApiResponse {
  status: 'success' | 'error';
  count?: number;
  spots: SpotApiItem[];
}

export interface UserBadgeApiItem {
  spot_id: number | string;
  earned_date: string;
}

export interface UserBadgesApiResponse {
  status: 'ok' | 'error';
  logged_in: boolean;
  user_id?: number;
  badges: UserBadgeApiItem[];
  message?: string;
}

export interface ActiveItemEffectApiItem {
  item_code: string;
  effect_type: 'radius_expand' | 'peek' | 'xp_boost' | string;
  spot_id: number | null;
  effect_params?: {
    radius_m?: number;
    [key: string]: unknown;
  };
  started_at: string;
  expires_at: string;
  remaining_sec: number;
}

export interface ItemsListApiResponse {
  status: 'success' | 'guest' | 'error';
  logged_in: boolean;
  coin_balance?: number;
  items?: {
    code: string;
    name: string;
    quantity: number;
    [key: string]: unknown;
  }[];
  active_effects?: ActiveItemEffectApiItem[];
  message?: string;
}

export interface SpotRangeExpandEffect {
  radiusM: number;
  expiresAt: string;
  expiresAtMs: number;
}

export interface SpotPeekEffect {
  expiresAt: string;
  expiresAtMs: number;
}

export interface MapItemEffects {
  loggedIn: boolean;
  quantities: Record<string, number>;
  radiusExpandBySpotId: Record<number, SpotRangeExpandEffect>;
  peekBySpotId: Record<number, SpotPeekEffect>;
}

/**
 * Enriched spot model used across the map UI, pins, clustering, and spot card.
 */
export interface MapSpot {
  spotId: number;
  name: string;
  description: string;
  category: string;
  latitude: number;
  longitude: number;
  allowedRadiusM: number;
  presetDistanceM: number | null;
  isAcquired: boolean;
  earnedDate: string | null;
  badgeName: string;
  badgeImagePath: string;
  badgeImageUrl: string;
  prefecture: string;
  city: string;
  tags: string;
}
