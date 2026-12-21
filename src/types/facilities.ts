/**
 * Facility directory (観光ページ / 施設情報) domain contracts.
 *
 * Data sources:
 * - GET /api/spots.php?q= (shared via MAP_QUERY_KEYS.spots / @/lib/map-api)
 * - GET /api/get_user_badges.php (shared via STAMPS_QUERY_KEYS.userBadges / MAP_QUERY_KEYS.userBadges)
 *
 * Behavioral source of truth: html/kankoupage.html
 */

export type StampsSectionTab = 'stamps' | 'facilities';

export interface FacilityCategory {
  id: number;
  name: string;
}

/**
 * Server-provided verified Wikipedia enrichment payload delivered via `GET /api/spots.php`
 * (populated by the server-side batch in `tools/wiki/fetch_spot_wiki_enrichments.php`).
 */
export interface FacilityEnrichmentData {
  extract?: string | null;
  thumbnailUrl?: string | null;
  title?: string | null;
  url?: string | null;
  fetchedAt?: string | null;
}

/**
 * Normalized facility spot rendered in the list and detail modal.
 * Matches `normalizeSpotRow` + `buildInitialInfo` in `html/kankoupage.html`.
 */
export interface FacilityItem {
  id: number;
  categoryId: number;
  categoryName: string;
  name: string;
  prefecture: string;
  city: string;
  /** `[prefecture, city].filter(Boolean).join(' ')` matching kankoupage.html:359 */
  shortArea: string;
  /** Deduplicated `[categoryName, shortArea]` joined by `・` for card pill */
  areaBadgeLabel: string;
  /** `[categoryName, shortArea]` joined by ` / ` for detail modal subtitle */
  detailAreaLabel: string;
  icon: string;
  lat: number | null;
  lng: number | null;
  allowedRadiusM: number;
  tags: string;
  tagList: string[];
  sqlDescription: string;
  /** Immediate DB-based description (or Web fallback template when empty) */
  extract: string;
  /** True when DB description is missing or a generic template */
  needsEnrichment: boolean;
  badgeName: string;
  badgeImagePath: string;
  badgeImageUrl: string | null;
  isAcquired: boolean;
  earnedDate: string | null;
  /** Server-provided verified Wikipedia enrichment (attached only when `needsEnrichment` is true) */
  enrichment?: FacilityEnrichmentData | null;
}

export interface FacilityCatalog {
  facilities: FacilityItem[];
  categories: FacilityCategory[];
}

/**
 * Navigation query params for jumping from a facility card/detail to the Map tab.
 * Mirrors `buildAppMapUrls` in `html/kankoupage.html` and `readKankouJumpParams`
 * in `html/script/map/map.js`.
 */
export interface MapJumpTarget {
  spotId: number | null;
  lat: number | null;
  lng: number | null;
  name: string;
  focus: boolean;
  jumpKey: string;
}
