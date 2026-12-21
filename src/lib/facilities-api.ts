import { DEFAULT_CHECKIN_RADIUS_M, PIN_MATCH_MAX_DISTANCE_M } from '@/constants/map';
import { tStatic } from '@/i18n';
import { calculateDistanceMeters } from '@/lib/geo';
import { resolveBadgeImageUrl, type UserBadgesResult } from '@/lib/map-api';
import type {
  FacilityCatalog,
  FacilityCategory,
  FacilityEnrichmentData,
  FacilityItem,
  MapJumpTarget,
} from '@/types/facilities';
import type { MapSpot, SpotApiItem } from '@/types/map';

/**
 * Spot names excluded from the facility directory list.
 * Exact copy of `EXCLUDED_SPOT_NAMES` in `html/kankoupage.html` (line 236).
 */
export const EXCLUDED_FACILITY_SPOT_NAMES: readonly string[] = [
  'ハーバーセンター',
  '新世界',
] as const;

const NUMERIC_ONLY_NAME_RE = /^\d+(\.\d+)?$/;
const TEMPLATE_DESCRIPTION_RE = /^.{1,15}の観光スポット。$/;

/**
 * Normalizes a spot name for exclusion checks, matching `normalizeText`
 * in `html/kankoupage.html` (lines 267-273).
 */
export function normalizeFacilityText(str: string): string {
  return String(str || '')
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/ /g, ' ')
    .replace(/[・･\s]/g, '')
    .trim();
}

/**
 * Returns true if the spot name should be excluded from the facility list.
 * Exact copy of `isExcludedSpotName` in `html/kankoupage.html` (lines 275-282).
 */
export function isExcludedFacilitySpotName(name: string): boolean {
  const norm = normalizeFacilityText(name);
  if (!norm) return true;
  return EXCLUDED_FACILITY_SPOT_NAMES.some((excluded) => {
    const normEx = normalizeFacilityText(excluded);
    return norm === normEx || norm.includes(normEx);
  });
}

/**
 * Returns true when a DB description is empty or matches the auto-generated
 * template pattern (exact copy of `isTemplateDescription` in `html/kankoupage.html`).
 */
export function isTemplateFacilityDescription(desc: string): boolean {
  return !desc || TEMPLATE_DESCRIPTION_RE.test(desc);
}

/**
 * Validates that a URL is an HTTPS article URL on `ja.wikipedia.org/wiki/...`.
 */
export function isValidWikipediaArticleUrl(rawUrl: string | null | undefined): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\x00-\x1F\x7F\s]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'ja.wikipedia.org' &&
      parsed.pathname.startsWith('/wiki/') &&
      parsed.pathname.length > '/wiki/'.length
    );
  } catch {
    return false;
  }
}

/**
 * Validates that a thumbnail URL is a well-formed HTTPS URL.
 */
export function isValidHttpsUrl(rawUrl: string | null | undefined): boolean {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\x00-\x1F\x7F\s]/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

function normalizeOptionalString(val: unknown): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeServerEnrichment(
  row: SpotApiItem,
  needsEnrichment: boolean
): FacilityEnrichmentData | null {
  if (!needsEnrichment) {
    return null;
  }

  const extract = normalizeOptionalString(row.wiki_extract);
  if (!extract) {
    return null;
  }

  const title = normalizeOptionalString(row.wiki_title);
  const rawUrl = normalizeOptionalString(row.wiki_url);
  const rawThumb = normalizeOptionalString(row.wiki_thumbnail_url);
  const fetchedAt = normalizeOptionalString(row.wiki_fetched_at);

  return {
    extract,
    thumbnailUrl: isValidHttpsUrl(rawThumb) ? rawThumb : null,
    title,
    url: isValidWikipediaArticleUrl(rawUrl) ? rawUrl : null,
    fetchedAt,
  };
}

function toSafeCoord(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function buildImmediateExtract(
  sqlDescription: string,
  shortArea: string,
  categoryName: string
): string {
  if (sqlDescription.length > 0) {
    return sqlDescription;
  }
  const areaLabel = shortArea || categoryName || '';
  return areaLabel
    ? tStatic('facilities.defaultExtractWithArea', { area: areaLabel })
    : tStatic('facilities.defaultExtractGeneric');
}

function buildAreaBadgeLabel(categoryName: string, shortArea: string): string {
  const parts = [categoryName || shortArea, shortArea]
    .filter(Boolean)
    .filter((value, index, arr) => arr.indexOf(value) === index);
  return parts.join('・');
}

/**
 * Transforms raw `GET /api/spots.php` rows and canonical `GET /api/get_user_badges.php`
 * badge records into the facility directory catalog.
 *
 * Matches `syncSpotsFromApi`, `normalizeSpotRow`, `buildInitialInfo`, and
 * `renderCategoryTabs` in `html/kankoupage.html` (lines 290-374, 705-725, 775-779),
 * while reusing the canonical acquired-state source shared with Stamp Book (slice 1d)
 * and Map (slice 1b).
 */
export function buildFacilityCatalog(
  rawSpots: readonly SpotApiItem[],
  badgesResult?: UserBadgesResult | null
): FacilityCatalog {
  const earnedMap = badgesResult?.earnedDateBySpotId ?? {};

  // Build category map in first-appearance order across raw API rows (kankoupage.html:340-349).
  const allCategories: FacilityCategory[] = [];
  const categoryIdByName = new Map<string, number>();
  for (const row of rawSpots) {
    const catName = typeof row.category === 'string' ? row.category.trim() : '';
    if (catName && !categoryIdByName.has(catName)) {
      const id = allCategories.length + 1;
      categoryIdByName.set(catName, id);
      allCategories.push({ id, name: catName });
    }
  }

  const facilities: FacilityItem[] = [];
  const usedCategoryIds = new Set<number>();

  rawSpots.forEach((row, index) => {
    const name = String(row.name ?? '').trim();
    if (!name || NUMERIC_ONLY_NAME_RE.test(name) || isExcludedFacilitySpotName(name)) {
      return;
    }

    const parsedId = Number(row.spot_id);
    const id = Number.isFinite(parsedId) && parsedId > 0 ? parsedId : index + 1;
    const categoryName = typeof row.category === 'string' ? row.category.trim() : '';
    const categoryId = categoryIdByName.get(categoryName) ?? 1;

    const prefecture = String(row.prefecture ?? '').trim();
    const city = String(row.city ?? '').trim();
    const shortArea = [prefecture, city].filter(Boolean).join(' ');
    const sqlDescription = String(row.description ?? '').trim();
    const extract = buildImmediateExtract(sqlDescription, shortArea, categoryName);
    const needsEnrichment = isTemplateFacilityDescription(sqlDescription);
    const enrichment = normalizeServerEnrichment(row, needsEnrichment);
    const tags = String(row.tags ?? '').trim();
    const tagList = tags ? tags.split(/\s+/).filter(Boolean) : [];
    const badgeImagePath = typeof row.badge_image_path === 'string' ? row.badge_image_path.trim() : '';
    const badgeName = String(row.badge_name ?? '').trim();

    // Canonical acquired-state merge:
    // Matches buildMapSpots (slice 1b) and useStamps (slice 1d) by combining
    // get_user_badges.php (including optimistic quiz-clear cache updates) with
    // spots.php is_acquired.
    const earnedDate = earnedMap[id] ?? null;
    const isAcquired = Boolean(earnedDate !== null || row.is_acquired);

    usedCategoryIds.add(categoryId);

    facilities.push({
      id,
      categoryId,
      categoryName,
      name,
      prefecture,
      city,
      shortArea,
      areaBadgeLabel: buildAreaBadgeLabel(categoryName, shortArea),
      detailAreaLabel: [categoryName, shortArea].filter(Boolean).join(' / '),
      icon: '📍',
      lat: toSafeCoord(row.latitude),
      lng: toSafeCoord(row.longitude),
      allowedRadiusM: Number(row.allowed_radius_m) || DEFAULT_CHECKIN_RADIUS_M,
      tags,
      tagList,
      sqlDescription,
      extract,
      needsEnrichment,
      badgeName,
      badgeImagePath,
      badgeImageUrl: resolveBadgeImageUrl(id, badgeImagePath),
      isAcquired,
      earnedDate,
      enrichment,
    });
  });

  // Only show category tabs that have at least one visible spot (kankoupage.html:775-779).
  const categories = allCategories.filter((cat) => usedCategoryIds.has(cat.id));

  return { facilities, categories };
}

/**
 * Filters facility spots by active category tab and keyword query.
 * Mirrors `renderSpotCards` in `html/kankoupage.html` (lines 804-816).
 */
export function filterFacilities(
  facilities: readonly FacilityItem[],
  activeCategoryId: number,
  searchKeyword: string
): FacilityItem[] {
  const kw = searchKeyword.trim().toLowerCase();

  return facilities.filter((spot) => {
    if (isExcludedFacilitySpotName(spot.name)) return false;

    const effectiveExtract = spot.enrichment?.extract || spot.extract;
    if (!effectiveExtract) return false;

    const matchCategory = activeCategoryId === 0 || spot.categoryId === activeCategoryId;
    if (!matchCategory) return false;

    if (!kw) return true;

    const haystack = `${spot.name} ${spot.shortArea} ${spot.tags} ${spot.categoryName} ${effectiveExtract}`.toLowerCase();
    return haystack.includes(kw);
  });
}

function normalizeJumpMatchText(str: string): string {
  return String(str || '')
    .normalize('NFKC')
    .replace(/（.*?）|\(.*?\)/g, '')
    .replace(/[\s\p{P}]+/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Resolves a MapSpot from facility-to-map jump params (`spotId`, `lat`/`lng`, `name`).
 * Mirrors `findMatchingMarkerEntryForKankouJump` in `html/script/map/map.js` (lines 1207-1244):
 * 1. Exact `spotId` match
 * 2. Nearest spot within 150m (`PIN_MATCH_MAX_DISTANCE_M`) of `(lat, lng)`
 * 3. Normalized name substring match
 */
export function findMatchingSpotForMapJump(
  spots: readonly MapSpot[],
  spotsById: ReadonlyMap<number, MapSpot>,
  target: MapJumpTarget
): MapSpot | null {
  if (spots.length === 0) return null;

  if (target.spotId !== null && Number.isFinite(target.spotId)) {
    const byId = spotsById.get(target.spotId);
    if (byId) return byId;
  }

  if (target.lat !== null && target.lng !== null) {
    let closest: MapSpot | null = null;
    let minDistance = Infinity;
    for (const spot of spots) {
      const dist = calculateDistanceMeters(target.lat, target.lng, spot.latitude, spot.longitude);
      if (dist < minDistance) {
        minDistance = dist;
        closest = spot;
      }
    }
    if (closest && minDistance <= PIN_MATCH_MAX_DISTANCE_M) {
      return closest;
    }
  }

  if (target.name) {
    const normTarget = normalizeJumpMatchText(target.name);
    if (normTarget.length > 0) {
      const byName = spots.find((spot) => {
        const normName = normalizeJumpMatchText(spot.name);
        return (
          normName.length > 0 &&
          (normName === normTarget || normName.includes(normTarget) || normTarget.includes(normName))
        );
      });
      if (byName) return byName;
    }
  }

  return null;
}
