import { tStatic, type ApiLangParam } from '@/i18n';
import { apiFetch, apiFetchRaw, buildApiUrl } from '@/lib/api';
import type { AuthUser, RetarnResponse } from '@/types/auth';
import type {
  AchievementTierDefinition,
  AchievementTierState,
  DeleteAccountApiResponse,
  MypagePrefectureDetailResponse,
  MypageProgressSummaryResponse,
  ProfileSummaryApiResponse,
  ProfileSummaryData,
  SpotAdminCheckApiResponse,
  UpdateProfileApiResponse,
} from '@/types/mypage';

export const RETARN_API_PATH = '/api/retarn.php';
export const PROFILE_SUMMARY_API_PATH = '/api/profile_summary.php';
export const MYPAGE_PROGRESS_API_PATH = '/api/mypage_progress.php';
export const UPDATE_PROFILE_API_PATH = '/api/update_profile.php';
export const DELETE_ACCOUNT_API_PATH = '/api/delete_account.php';
export const SPOT_ADMIN_CHECK_API_PATH = '/api/admin/check.php';

/**
 * Exact confirmation string required by both Web UI (`html/script/mypage/script.js` line 923)
 * and server (`html/api/delete_account.php` line 41) across all locales.
 */
export const DELETE_ACCOUNT_CONFIRM_TEXT = '削除';

/**
 * Maximum display name length enforced by `html/script/mypage/script.js` (line 872)
 * and `html/api/update_profile.php` (line 52).
 */
export const DISPLAY_NAME_MAX_LENGTH = 50;

/**
 * Exact 8 cumulative-clear achievement tiers and bonus XP values from
 * `html/api/lib/progress.php` (`progressAchievementThresholds()`, lines 9-21).
 */
export const ACHIEVEMENT_TIERS: readonly AchievementTierDefinition[] = [
  { threshold: 10, bonusXp: 100 },
  { threshold: 30, bonusXp: 200 },
  { threshold: 50, bonusXp: 300 },
  { threshold: 100, bonusXp: 500 },
  { threshold: 200, bonusXp: 800 },
  { threshold: 300, bonusXp: 1200 },
  { threshold: 500, bonusXp: 2000 },
  { threshold: 1000, bonusXp: 5000 },
] as const;

/**
 * Cumulative XP required to reach level L: `50 * L * (L - 1)`.
 * Exact copy of `progressXpForLevel` in `html/api/lib/progress.php` (lines 106-113).
 */
export function xpForLevel(level: number): number {
  if (!Number.isFinite(level) || level <= 1) {
    return 0;
  }
  const normalized = Math.floor(level);
  return 50 * normalized * (normalized - 1);
}

/**
 * Inverse of `xpForLevel(L)`: computes the uncapped level for a given cumulative XP.
 * Exact copy of `progressLevelForXp` in `html/api/lib/progress.php` (lines 118-137).
 */
export function levelForXp(xp: number): number {
  if (!Number.isFinite(xp) || xp <= 0) {
    return 1;
  }
  const safeXp = Math.floor(xp);
  let level = Math.floor((1 + Math.sqrt(1 + 4 * (safeXp / 50))) / 2);
  if (level < 1) {
    level = 1;
  }
  while (xpForLevel(level + 1) <= safeXp) {
    level += 1;
  }
  while (level > 1 && xpForLevel(level) > safeXp) {
    level -= 1;
  }
  return level;
}

/**
 * Clamps a progress percentage to an integer in [0, 100].
 * Mirrors `clampProgressPercent` in `html/script/mypage/script.js` (lines 472-476).
 */
export function clampProgressPercent(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }
  return Math.max(0, Math.min(100, Math.round(num)));
}

/**
 * Computes progress percentage inside the current level band using the exact Web formula
 * (`html/script/mypage/script.js` lines 1100-1103) and level curve `50 * L * (L - 1)`.
 */
export function computeLevelXpPercent(
  xpTotal: number,
  level: number,
  levelXpBase?: number | null,
  nextLevelXp?: number | null
): number {
  if (nextLevelXp === null) {
    return 100;
  }
  const base =
    typeof levelXpBase === 'number' && Number.isFinite(levelXpBase)
      ? Math.max(0, levelXpBase)
      : xpForLevel(level);
  const next =
    typeof nextLevelXp === 'number' && Number.isFinite(nextLevelXp)
      ? nextLevelXp
      : xpForLevel(level + 1);

  if (next <= base) {
    return 100;
  }
  const rawPercent = ((xpTotal - base) / (next - base)) * 100;
  return Math.max(0, Math.min(100, rawPercent));
}

/**
 * Evaluates the 8 cumulative-clear achievement tiers against the user's cleared spot count.
 */
export function computeAchievementTiers(clearedSpots: number): AchievementTierState[] {
  const safeCleared = Number.isFinite(clearedSpots) ? Math.max(0, Math.floor(clearedSpots)) : 0;
  let assignedNext = false;

  return ACHIEVEMENT_TIERS.map((tier) => {
    const reached = safeCleared >= tier.threshold;
    const isNextTarget = !reached && !assignedNext;
    if (isNextTarget) {
      assignedNext = true;
    }
    return {
      threshold: tier.threshold,
      bonusXp: tier.bonusXp,
      reached,
      remaining: Math.max(0, tier.threshold - safeCleared),
      isNextTarget,
    };
  });
}

export interface DisplayNameValidationResult {
  valid: boolean;
  trimmed: string;
  errorMessage?: string;
}

/**
 * Validates display name input identically to `html/script/mypage/script.js` (lines 861-875)
 * and `html/api/update_profile.php` (lines 38-56).
 */
export function validateDisplayName(rawValue: string): DisplayNameValidationResult {
  if (/[\x00-\x1F\x7F]/.test(rawValue)) {
    return {
      valid: false,
      trimmed: '',
      errorMessage: tStatic('mypage.nameInvalidErr'),
    };
  }

  const trimmed = rawValue.replace(/^[\s\u3000]+|[\s\u3000]+$/g, '');
  if (!trimmed) {
    return {
      valid: false,
      trimmed: '',
      errorMessage: tStatic('mypage.nameEmptyErr'),
    };
  }

  if (Array.from(trimmed).length > DISPLAY_NAME_MAX_LENGTH) {
    return {
      valid: false,
      trimmed,
      errorMessage: tStatic('mypage.nameTooLongErr'),
    };
  }

  return { valid: true, trimmed };
}

export interface CurrentUserResult {
  isLinked: boolean;
  user: AuthUser | null;
}

/**
 * Fetches the authenticated user's current account state via `GET /api/retarn.php`.
 * Source of truth: `html/api/retarn.php` & `html/script/mypage/script.js` `updateCurrentUserUI`.
 */
export async function fetchCurrentUser(signal?: AbortSignal): Promise<CurrentUserResult> {
  const response = await apiFetch<RetarnResponse>(RETARN_API_PATH, {
    method: 'GET',
    signal,
  });

  if ((response.isLinked || response.logged_in) && response.user && response.user.id) {
    return {
      isLinked: true,
      user: response.user,
    };
  }

  return {
    isLinked: false,
    user: null,
  };
}

/**
 * Fetches the signed-in user's XP, level, next-level thresholds, and coin balance via
 * `GET /api/profile_summary.php`.
 * Source of truth: `html/api/profile_summary.php` & `html/script/mypage/script.js` `loadProfileProgress`.
 */
export async function fetchProfileSummary(signal?: AbortSignal): Promise<ProfileSummaryData> {
  const response = await apiFetch<ProfileSummaryApiResponse>(PROFILE_SUMMARY_API_PATH, {
    method: 'GET',
    signal,
  });

  if (response.status === 'guest' || ('logged_in' in response && !response.logged_in)) {
    return {
      loggedIn: false,
      xpTotal: 0,
      level: 1,
      levelXpBase: 0,
      nextLevelXp: xpForLevel(2),
      xpToNext: xpForLevel(2),
      coinBalance: 0,
      xpProgressPercent: 0,
    };
  }

  if (response.status !== 'success') {
    throw new Error(response.message || tStatic('mypage.profileProgressApiError'));
  }

  const xpTotal = Math.max(0, Number(response.xp_total || 0));
  const rawLevel = Number(response.level);
  const level =
    Number.isFinite(rawLevel) && rawLevel >= 1
      ? Math.floor(rawLevel)
      : levelForXp(xpTotal);

  const levelXpBase =
    typeof response.level_xp_base === 'number' && Number.isFinite(response.level_xp_base)
      ? Math.max(0, response.level_xp_base)
      : xpForLevel(level);

  const nextLevelXp =
    response.next_level_xp === null
      ? null
      : typeof response.next_level_xp === 'number' && Number.isFinite(response.next_level_xp)
        ? response.next_level_xp
        : xpForLevel(level + 1);

  const xpToNext =
    nextLevelXp === null
      ? null
      : typeof response.xp_to_next === 'number' && Number.isFinite(response.xp_to_next)
        ? Math.max(0, response.xp_to_next)
        : Math.max(0, nextLevelXp - xpTotal);

  const coinBalance = Number(response.coin_balance || 0);
  const xpProgressPercent = computeLevelXpPercent(xpTotal, level, levelXpBase, nextLevelXp);

  return {
    loggedIn: true,
    xpTotal,
    level,
    levelXpBase,
    nextLevelXp,
    xpToNext,
    coinBalance: Number.isFinite(coinBalance) ? coinBalance : 0,
    xpProgressPercent,
  };
}

/**
 * Fetches the signed-in user's national & per-prefecture progress summary via
 * `GET /api/mypage_progress.php?mode=summary&lang=ja`.
 *
 * Security rule: NEVER passes `user_id` or `email` query parameters; always relies exclusively
 * on the authenticated `PHPSESSID` session cookie so other users' progress can never be requested.
 */
export async function fetchMypageProgressSummary(
  lang: ApiLangParam = 'ja',
  signal?: AbortSignal
): Promise<MypageProgressSummaryResponse> {
  const response = await apiFetch<MypageProgressSummaryResponse>(MYPAGE_PROGRESS_API_PATH, {
    method: 'GET',
    query: {
      mode: 'summary',
      lang,
    },
    signal,
  });

  if (!response || response.status !== 'ok') {
    throw new Error(tStatic('mypage.progressLoadError'));
  }

  return response;
}

/**
 * Fetches the signed-in user's spot-level quiz progress for a single prefecture via
 * `GET /api/mypage_progress.php?mode=detail&prefecture=<pref>&lang=<lang>`.
 *
 * Security rule: NEVER passes `user_id` or `email` query parameters.
 */
export async function fetchMypagePrefectureDetail(
  prefecture: string,
  lang: ApiLangParam = 'ja',
  signal?: AbortSignal
): Promise<MypagePrefectureDetailResponse> {
  const response = await apiFetch<MypagePrefectureDetailResponse>(MYPAGE_PROGRESS_API_PATH, {
    method: 'GET',
    query: {
      mode: 'detail',
      prefecture,
      lang,
    },
    signal,
  });

  if (!response || response.status !== 'ok' || !Array.isArray(response.spots)) {
    throw new Error(tStatic('mypage.prefDetailError'));
  }

  return response;
}

/**
 * Checks whether the signed-in user is in the server-side spot-admin allowlist via
 * `GET /api/admin/check.php`.
 *
 * Server returns HTTP 404 for non-allowlisted users to conceal existence; this helper returns
 * `false` silently for any non-200 response or network failure, matching Web `initSpotAdminLink`.
 */
export async function checkSpotAdmin(signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await apiFetchRaw<SpotAdminCheckApiResponse>(SPOT_ADMIN_CHECK_API_PATH, {
      method: 'GET',
      signal,
    });
    return res.ok && res.data?.status === 'ok' && res.data.is_spot_admin === true;
  } catch {
    return false;
  }
}

export interface UpdateProfileOutcome {
  ok: boolean;
  name?: string;
  errorMessage?: string;
}

/**
 * Updates the signed-in user's display name via `POST /api/update_profile.php`.
 * Source of truth: `html/api/update_profile.php` & `html/script/mypage/script.js` lines 881-905.
 */
export async function updateProfileName(rawName: string): Promise<UpdateProfileOutcome> {
  const validation = validateDisplayName(rawName);
  if (!validation.valid) {
    return {
      ok: false,
      errorMessage: validation.errorMessage ?? tStatic('mypage.nameFailErr'),
    };
  }

  try {
    const res = await apiFetchRaw<UpdateProfileApiResponse>(UPDATE_PROFILE_API_PATH, {
      method: 'POST',
      json: { name: rawName },
    });

    if (!res.ok || !res.data || res.data.status !== 'ok') {
      const serverMsg =
        res.data && res.data.status === 'error' && typeof res.data.message === 'string'
          ? res.data.message
          : '';
      if (res.status === 400 && serverMsg.includes('50')) {
        return { ok: false, errorMessage: tStatic('mypage.nameTooLongErr') };
      }
      return { ok: false, errorMessage: tStatic('mypage.nameFailErr') };
    }

    return {
      ok: true,
      name: res.data.name,
    };
  } catch {
    return {
      ok: false,
      errorMessage: tStatic('mypage.nameFailErr'),
    };
  }
}

export interface DeleteAccountOutcome {
  ok: boolean;
  errorMessage?: string;
}

/**
 * Permanently deletes the signed-in user's account and all associated data via
 * `POST /api/delete_account.php` with `{ confirm: true, confirm_text: "削除" }`.
 *
 * Enforces the exact typed confirmation contract client-side before sending, matching
 * `html/script/mypage/script.js` (lines 948-983) and `html/api/delete_account.php`.
 */
export async function deleteAccount(confirmText: string): Promise<DeleteAccountOutcome> {
  if (confirmText !== DELETE_ACCOUNT_CONFIRM_TEXT) {
    return {
      ok: false,
      errorMessage: tStatic('mypage.deleteKeywordErr', {
        keyword: DELETE_ACCOUNT_CONFIRM_TEXT,
      }),
    };
  }

  try {
    const res = await apiFetchRaw<DeleteAccountApiResponse>(DELETE_ACCOUNT_API_PATH, {
      method: 'POST',
      json: {
        confirm: true,
        confirm_text: confirmText,
      },
    });

    if (!res.ok || !res.data || res.data.status !== 'ok') {
      const serverMsg =
        res.data && res.data.status === 'error' && typeof res.data.message === 'string'
          ? res.data.message
          : tStatic('mypage.deleteFailErr');
      return {
        ok: false,
        errorMessage: serverMsg,
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      errorMessage: tStatic('mypage.deleteFailErr'),
    };
  }
}

export function getSpotAdminUrl(): string {
  return buildApiUrl('/spot_admin.php');
}

export function getTermsUrl(): string {
  return buildApiUrl('/terms.html');
}

export function getPrivacyUrl(): string {
  return buildApiUrl('/privacy.html');
}
