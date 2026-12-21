import { ApiError, apiFetch, apiFetchRaw } from '@/lib/api';
import { resolveBadgeImageUrl, type UserBadgesResult } from '@/lib/map-api';
import type {
  FlatPrefectureGroup,
  PrefectureStats,
  QuizHistoryApiItem,
  QuizHistoryApiResponse,
  QuizHistoryOutcome,
  RegionGroup,
  StampItem,
  StampMasterApiItem,
  StampMasterApiResponse,
  StampStatusFilter,
  StampSummaryStats,
  SubAreaGroup,
} from '@/types/stamps';

export const STAMPS_MASTER_API_PATH = '/api/app_get_data.php';
export const QUIZ_HISTORY_API_PATH = '/api/quiz_history.php';

export const ALL_SPOTS_INITIAL_COUNT = 30;
export const ALL_SPOTS_BATCH_SIZE = 30;

export interface RegionDefinition {
  readonly region: string;
  readonly prefectures: readonly string[];
}

/**
 * 9 regions and 47 prefectures in JIS code order.
 * Exact copy of `REGION_PREFECTURES` in `html/script/badge/script.js` (lines 4-14).
 */
export const REGION_PREFECTURES: readonly RegionDefinition[] = [
  { region: '北海道', prefectures: ['北海道'] },
  { region: '東北', prefectures: ['青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県'] },
  { region: '関東', prefectures: ['茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県'] },
  {
    region: '中部',
    prefectures: ['新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県'],
  },
  { region: '近畿', prefectures: ['三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県'] },
  { region: '中国', prefectures: ['鳥取県', '島根県', '岡山県', '広島県', '山口県'] },
  { region: '四国', prefectures: ['徳島県', '香川県', '愛媛県', '高知県'] },
  { region: '九州', prefectures: ['福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県'] },
  { region: '沖縄', prefectures: ['沖縄県'] },
] as const;

export interface PrefectureMeta {
  region: string;
  regionIndex: number;
  jisCode: number;
}

export const PREFECTURE_META: ReadonlyMap<string, PrefectureMeta> = (() => {
  const map = new Map<string, PrefectureMeta>();
  let jisCode = 1;
  REGION_PREFECTURES.forEach((group, regionIndex) => {
    group.prefectures.forEach((pref) => {
      map.set(pref, {
        region: group.region,
        regionIndex,
        jisCode: jisCode++,
      });
    });
  });
  return map;
})();

/**
 * Fetches all stamp master entries (`GET /api/app_get_data.php?type=stamps`).
 * Matches `html/script/badge/script.js` `loadData` (lines 115-137).
 */
export async function fetchStampMaster(signal?: AbortSignal): Promise<StampMasterApiItem[]> {
  const response = await apiFetch<StampMasterApiResponse>(STAMPS_MASTER_API_PATH, {
    method: 'GET',
    query: { type: 'stamps' },
    signal,
  });

  if (!response || response.status !== 'success' || !Array.isArray(response.data)) {
    throw new Error('Invalid stamps master API response');
  }

  return response.data;
}

/**
 * Fetches the authenticated user's latest quiz history for a spot (`GET /api/quiz_history.php?spot_id=`).
 * Matches `html/script/badge/script.js` `loadModalQuizHistory` (lines 938-978):
 * - HTTP error / network failure / guest response / invalid payload -> `{ kind: 'hidden' }`
 * - Valid `status === 'success'` with array `items` -> `{ kind: 'success', items }`
 */
export async function fetchQuizHistory(
  spotId: number,
  signal?: AbortSignal
): Promise<QuizHistoryOutcome> {
  try {
    const res = await apiFetchRaw<QuizHistoryApiResponse>(QUIZ_HISTORY_API_PATH, {
      method: 'GET',
      query: { spot_id: spotId },
      signal,
    });

    if (!res.ok || !res.data || res.data.status !== 'success' || !Array.isArray(res.data.items)) {
      return { kind: 'hidden' };
    }

    const normalizedItems: QuizHistoryApiItem[] = res.data.items.map((item) => ({
      quiz_id: Number(item.quiz_id),
      question_text: String(item.question_text ?? ''),
      choices: Array.isArray(item.choices) ? item.choices.map((c) => String(c ?? '')) : [],
      correct_choice: Number(item.correct_choice),
      selected_choice: Number(item.selected_choice),
      is_correct: Boolean(item.is_correct),
      explanation: typeof item.explanation === 'string' ? item.explanation : '',
      answered_at: typeof item.answered_at === 'string' ? item.answered_at : '',
    }));

    return {
      kind: 'success',
      items: normalizedItems,
    };
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'aborted') {
      throw error;
    }
    return { kind: 'hidden' };
  }
}

/**
 * Merges `app_get_data.php?type=stamps` master records with `get_user_badges.php` acquired dates.
 * Matches `html/script/badge/script.js` lines 164-213.
 */
export function buildStampItems(
  rawSpots: readonly StampMasterApiItem[],
  badgesResult?: UserBadgesResult | null
): StampItem[] {
  const earnedMap = badgesResult?.earnedDateBySpotId ?? {};

  return rawSpots.map((spot) => {
    const id = Number(spot.id);
    const name = String(spot.name ?? '');
    const prefecture = String(spot.prefecture ?? '').trim();
    const city = String(spot.city ?? '').trim();
    const stampCategory = typeof spot.stamp_category === 'string' ? spot.stamp_category.trim() : '';
    const rawCatId =
      spot.stamp_category_id !== null && spot.stamp_category_id !== undefined
        ? Number(spot.stamp_category_id)
        : NaN;
    const stampCategoryId = Number.isFinite(rawCatId) && rawCatId > 0 ? rawCatId : null;
    const shortArea = String(spot.short_area || city || '').trim();
    const subAreaKey = stampCategory || shortArea || city || 'その他';

    const earnedDate = earnedMap[id];
    const isCollected = earnedDate !== undefined;

    return {
      id,
      name,
      canonicalName: name,
      description: String(spot.description ?? ''),
      shortArea,
      stampCategory,
      stampCategoryId,
      subAreaKey,
      icon: String(spot.icon || '🏅'),
      lat: Number(spot.latitude),
      lng: Number(spot.longitude),
      tags: String(spot.tags ?? ''),
      prefecture,
      city,
      isCollected,
      date: isCollected ? earnedDate || '獲得済み' : null,
      badgeImageUrl: isCollected ? resolveBadgeImageUrl(id, spot.badge_image_path) : null,
    };
  });
}

export function normalizeSearchText(value: string): string {
  return String(value || '').normalize('NFKC').toLowerCase();
}

export function computeSummaryStats(stamps: readonly StampItem[]): StampSummaryStats {
  const total = stamps.length;
  const collected = stamps.reduce((acc, s) => acc + (s.isCollected ? 1 : 0), 0);
  const remaining = total - collected;
  const percent = total > 0 ? Math.round((collected / total) * 100) : 0;
  return { total, collected, remaining, percent };
}

export function resolveStampPrefecture(stamp: StampItem): string {
  return stamp.prefecture && PREFECTURE_META.has(stamp.prefecture) ? stamp.prefecture : 'その他';
}

export function buildPrefectureStats(prefectureName: string, stamps: StampItem[]): PrefectureStats {
  const total = stamps.length;
  const collected = stamps.reduce((acc, s) => acc + (s.isCollected ? 1 : 0), 0);
  const remaining = total - collected;
  const percent = total > 0 ? Math.round((collected / total) * 100) : 0;
  return {
    prefecture: prefectureName,
    stamps,
    total,
    collected,
    remaining,
    percent,
    isCompleted: total > 0 && remaining === 0,
  };
}

/**
 * Groups stamps into 9 regions (JIS order) -> prefectures (only non-empty regions/prefectures),
 * appending `"その他"` at the end if any spot has an unknown/empty prefecture.
 * Matches `groupStampsByRegionAndPrefecture` in `html/script/badge/script.js` (lines 245-290).
 */
export function groupStampsByRegionAndPrefecture(stamps: readonly StampItem[]): RegionGroup[] {
  const byPref = new Map<string, StampItem[]>();
  for (const stamp of stamps) {
    const pref = resolveStampPrefecture(stamp);
    const list = byPref.get(pref);
    if (list) {
      list.push(stamp);
    } else {
      byPref.set(pref, [stamp]);
    }
  }

  const regions: RegionGroup[] = [];
  for (const regionDef of REGION_PREFECTURES) {
    const activePrefs: PrefectureStats[] = [];
    for (const prefName of regionDef.prefectures) {
      const list = byPref.get(prefName);
      if (list && list.length > 0) {
        activePrefs.push(buildPrefectureStats(prefName, list));
      }
    }
    if (activePrefs.length > 0) {
      const total = activePrefs.reduce((sum, p) => sum + p.total, 0);
      const collected = activePrefs.reduce((sum, p) => sum + p.collected, 0);
      regions.push({
        region: regionDef.region,
        prefectures: activePrefs,
        total,
        collected,
      });
    }
  }

  const otherList = byPref.get('その他');
  if (otherList && otherList.length > 0) {
    const stats = buildPrefectureStats('その他', otherList);
    regions.push({
      region: 'その他',
      prefectures: [stats],
      total: stats.total,
      collected: stats.collected,
    });
  }

  return regions;
}

/**
 * Groups a prefecture's stamps by sub-area (`stampCategory || shortArea || city || 'その他'`)
 * and sorts sub-areas by:
 * 1. `stampCategoryId` ascending (defined before null)
 * 2. Total spot count descending
 * 3. Minimum spot id ascending
 * Matches `groupPrefectureStampsBySubArea` in `html/script/badge/script.js` (lines 292-335).
 */
export function groupPrefectureStampsBySubArea(stamps: readonly StampItem[]): SubAreaGroup[] {
  const map = new Map<
    string,
    {
      name: string;
      stampCategoryId: number | null;
      minSpotId: number;
      stamps: StampItem[];
    }
  >();

  for (const stamp of stamps) {
    const key = stamp.subAreaKey || stamp.stampCategory || stamp.shortArea || stamp.city || 'その他';
    let group = map.get(key);
    if (!group) {
      group = {
        name: key,
        stampCategoryId: stamp.stampCategoryId,
        minSpotId: stamp.id,
        stamps: [],
      };
      map.set(key, group);
    }
    group.stamps.push(stamp);
    if (stamp.id < group.minSpotId) {
      group.minSpotId = stamp.id;
    }
    if (
      stamp.stampCategoryId !== null &&
      (group.stampCategoryId === null || stamp.stampCategoryId < group.stampCategoryId)
    ) {
      group.stampCategoryId = stamp.stampCategoryId;
    }
  }

  const groups: SubAreaGroup[] = Array.from(map.values()).map((group) => {
    const total = group.stamps.length;
    const collected = group.stamps.reduce((acc, s) => acc + (s.isCollected ? 1 : 0), 0);
    return {
      ...group,
      total,
      collected,
    };
  });

  groups.sort((a, b) => {
    const aHasCat = a.stampCategoryId !== null;
    const bHasCat = b.stampCategoryId !== null;
    if (aHasCat && bHasCat) {
      return (a.stampCategoryId as number) - (b.stampCategoryId as number);
    }
    if (aHasCat) return -1;
    if (bHasCat) return 1;
    if (b.total !== a.total) return b.total - a.total;
    return a.minSpotId - b.minSpotId;
  });

  return groups;
}

/**
 * Filters stamps by status (`all` | `collected` | `uncollected`) and NFKC-normalized
 * whitespace-tokenized AND search across name, prefecture, city, shortArea, stampCategory, tags.
 * Matches `filterStamps` in `html/script/badge/script.js` (lines 337-360).
 */
export function filterStamps(
  stamps: readonly StampItem[],
  searchQuery: string,
  statusFilter: StampStatusFilter
): StampItem[] {
  const normalizedQuery = normalizeSearchText(searchQuery).trim();
  const tokens = normalizedQuery ? normalizedQuery.split(/[\s\u3000]+/).filter(Boolean) : [];

  return stamps.filter((stamp) => {
    if (statusFilter === 'collected' && !stamp.isCollected) return false;
    if (statusFilter === 'uncollected' && stamp.isCollected) return false;

    if (tokens.length === 0) return true;

    const haystack = normalizeSearchText(
      [
        stamp.name,
        stamp.prefecture,
        stamp.city,
        stamp.shortArea,
        stamp.stampCategory,
        stamp.tags,
      ].join(' ')
    );

    return tokens.every((token) => haystack.includes(token));
  });
}

/**
 * Groups filtered stamps flat by prefecture sorted by JIS code ascending (`その他` = 999).
 * Matches `groupStampsByPrefectureFlat` in `html/script/badge/script.js` (lines 362-384).
 */
export function groupStampsByPrefectureFlat(stamps: readonly StampItem[]): FlatPrefectureGroup[] {
  const map = new Map<string, StampItem[]>();
  for (const stamp of stamps) {
    const pref = resolveStampPrefecture(stamp);
    const list = map.get(pref);
    if (list) {
      list.push(stamp);
    } else {
      map.set(pref, [stamp]);
    }
  }

  const groups: FlatPrefectureGroup[] = Array.from(map.entries()).map(([prefecture, list]) => ({
    prefecture,
    jisCode: PREFECTURE_META.get(prefecture)?.jisCode ?? 999,
    stamps: list,
    total: list.length,
    collected: list.reduce((acc, s) => acc + (s.isCollected ? 1 : 0), 0),
  }));

  groups.sort((a, b) => a.jisCode - b.jisCode);
  return groups;
}
