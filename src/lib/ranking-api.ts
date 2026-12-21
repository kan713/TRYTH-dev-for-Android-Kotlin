import { tStatic } from '@/i18n';
import { apiFetch, apiFetchRaw } from '@/lib/api';
import type {
  RankingApiResponse,
  RankingData,
  RankingMetric,
  RankingNicknameApiResponse,
  RankingNicknameValidationResult,
  RankingPeriod,
  RankingRow,
  SaveRankingNicknameOutcome,
} from '@/types/ranking';

export const RANKING_API_PATH = '/api/ranking.php';
export const RANKING_NICKNAME_API_PATH = '/api/ranking_nickname.php';
export const DEFAULT_RANKING_LIMIT = 50;
export const RANKING_NICKNAME_MAX_LENGTH = 20;

export const RANKING_PERIODS: readonly RankingPeriod[] = ['total', 'weekly', 'daily'] as const;
export const RANKING_METRICS: readonly RankingMetric[] = ['level', 'stamps', 'steps'] as const;

/**
 * Allowed (period × metric) combinations enforced by `html/api/ranking.php` and
 * `html/script/ranking/ranking.js` (Web PR #346):
 * - `total`: level / stamps / steps
 * - `weekly`: stamps / steps
 * - `daily`: stamps / steps
 */
export const RANKING_ALLOWED_METRICS: Readonly<Record<RankingPeriod, readonly RankingMetric[]>> = {
  total: ['level', 'stamps', 'steps'],
  weekly: ['stamps', 'steps'],
  daily: ['stamps', 'steps'],
} as const;

export function isRankingMetricAllowed(period: RankingPeriod, metric: RankingMetric): boolean {
  return RANKING_ALLOWED_METRICS[period].includes(metric);
}

/**
 * Keeps `currentMetric` if allowed for `period`; otherwise resets to the first
 * allowed metric for `period` (matches `html/script/ranking/ranking.js`).
 */
export function resolveMetricForPeriod(
  period: RankingPeriod,
  currentMetric: RankingMetric
): RankingMetric {
  const allowed = RANKING_ALLOWED_METRICS[period];
  return allowed.includes(currentMetric) ? currentMetric : allowed[0];
}

/**
 * Trims leading/trailing ASCII whitespace and full-width spaces (U+3000),
 * matching `html/api/ranking_nickname.php` (`/^[\s\x{3000}]+|[\s\x{3000}]+$/u`).
 */
export function trimRankingNickname(rawValue: string): string {
  return rawValue.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
}

/**
 * Mirrors server-side validation in `html/api/ranking_nickname.php`:
 * - Rejects ASCII control characters (`\x00-\x1F`, `\x7F`)
 * - Trims whitespace including full-width spaces (U+3000)
 * - Rejects empty-after-trim
 * - Rejects > 20 Unicode code points (`mb_strlen(..., 'UTF-8') > 20`)
 */
export function validateRankingNickname(rawValue: string): RankingNicknameValidationResult {
  if (/[\x00-\x1F\x7F]/.test(rawValue)) {
    return {
      valid: false,
      trimmed: '',
      reason: 'control_chars',
      errorMessage: tStatic('ranking.nicknameInvalidCharsError'),
    };
  }

  const trimmed = trimRankingNickname(rawValue);
  if (!trimmed) {
    return {
      valid: false,
      trimmed: '',
      reason: 'empty',
    };
  }

  if (Array.from(trimmed).length > RANKING_NICKNAME_MAX_LENGTH) {
    return {
      valid: false,
      trimmed,
      reason: 'too_long',
      errorMessage: tStatic('ranking.nicknameTooLongError', {
        max: RANKING_NICKNAME_MAX_LENGTH,
      }),
    };
  }

  return {
    valid: true,
    trimmed,
  };
}

export interface FetchRankingOptions {
  period?: RankingPeriod;
  metric?: RankingMetric;
  limit?: number;
  signal?: AbortSignal;
}

/**
 * Fetches ranking rows via `GET /api/ranking.php?period=...&metric=...&limit=...`.
 * Uses the app's existing `apiFetch` client (PHPSESSID session cookie auth).
 * Source of truth: `html/api/ranking.php` (merged via Web PR #346).
 */
export async function fetchRanking(
  options: FetchRankingOptions = {}
): Promise<RankingData> {
  const period: RankingPeriod = options.period ?? 'total';
  const metric: RankingMetric = options.metric ?? 'level';
  const limit = options.limit ?? DEFAULT_RANKING_LIMIT;

  const response = await apiFetch<RankingApiResponse>(RANKING_API_PATH, {
    method: 'GET',
    query: {
      period,
      metric,
      limit,
    },
    signal: options.signal,
  });

  if (!response || response.status !== 'ok' || !Array.isArray(response.ranking)) {
    throw new Error(response?.message || tStatic('ranking.loadError'));
  }

  const ranking: RankingRow[] = response.ranking.map((row) => ({
    rank: Number(row.rank) || 0,
    userId: Number(row.user_id) || 0,
    nickname: typeof row.nickname === 'string' ? row.nickname : '',
    value: Number(row.value) || 0,
    isMe: row.is_me === true,
  }));

  const myNickname =
    typeof response.my_nickname === 'string' && trimRankingNickname(response.my_nickname).length > 0
      ? response.my_nickname
      : null;

  return {
    period,
    metric,
    myNickname,
    ranking,
  };
}

/**
 * Fetches the signed-in user's registered ranking nickname via `GET /api/ranking_nickname.php`.
 */
export async function fetchRankingNickname(signal?: AbortSignal): Promise<string | null> {
  const response = await apiFetch<RankingNicknameApiResponse>(RANKING_NICKNAME_API_PATH, {
    method: 'GET',
    signal,
  });

  if (!response || response.status !== 'ok') {
    throw new Error(response?.message || tStatic('ranking.loadError'));
  }

  return typeof response.nickname === 'string' && trimRankingNickname(response.nickname).length > 0
    ? response.nickname
    : null;
}

/**
 * Registers or updates the signed-in user's ranking nickname via `POST /api/ranking_nickname.php`.
 * Runs client-side validation mirroring the server before sending; server 400/401/500 and
 * network errors surface the localized Web inline error message.
 */
export async function saveRankingNickname(
  rawNickname: string
): Promise<SaveRankingNicknameOutcome> {
  const validation = validateRankingNickname(rawNickname);
  if (!validation.valid) {
    return {
      ok: false,
      errorMessage: validation.errorMessage,
    };
  }

  try {
    const res = await apiFetchRaw<RankingNicknameApiResponse>(RANKING_NICKNAME_API_PATH, {
      method: 'POST',
      json: { nickname: validation.trimmed },
    });

    if (!res.ok || !res.data || res.data.status !== 'ok') {
      return {
        ok: false,
        errorMessage: tStatic('ranking.nicknameSaveError'),
      };
    }

    const savedNickname =
      typeof res.data.nickname === 'string' && res.data.nickname.length > 0
        ? res.data.nickname
        : validation.trimmed;

    return {
      ok: true,
      nickname: savedNickname,
    };
  } catch {
    return {
      ok: false,
      errorMessage: tStatic('ranking.nicknameSaveError'),
    };
  }
}
