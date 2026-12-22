import { tStatic } from '@/i18n';
import { apiFetch, apiFetchRaw, buildApiUrl } from '@/lib/api';
import type { AuthUser, RetarnResponse } from '@/types/auth';
import type {
  AchievementNextTier,
  AchievementsApiResponse,
  AchievementsData,
  AchievementTierItem,
  DeleteAccountApiResponse,
  ProfileBonus,
  ProfileSummaryApiResponse,
  ProfileSummaryData,
  SpotAdminCheckApiResponse,
  UpdateProfileApiResponse,
} from '@/types/mypage';

export const RETARN_API_PATH = '/api/retarn.php';
export const PROFILE_SUMMARY_API_PATH = '/api/profile_summary.php';
export const ACHIEVEMENTS_API_PATH = '/api/achievements.php';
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

function normalizeBonus(bonus?: ProfileBonus | null): ProfileBonus | null {
  if (
    !bonus ||
    !Number.isFinite(bonus.today_clears) ||
    !Array.isArray(bonus.daily_stages) ||
    !bonus.daily_stages.every(Number.isFinite) ||
    (bonus.next_daily_stage !== null && !Number.isFinite(bonus.next_daily_stage)) ||
    !Number.isFinite(bonus.to_next_daily_stage) ||
    !Number.isFinite(bonus.streak_days) ||
    (bonus.next_streak_milestone !== null && !Number.isFinite(bonus.next_streak_milestone)) ||
    !Array.isArray(bonus.conquests) ||
    !bonus.conquests.every(
      (entry) =>
        typeof entry?.type === 'string' &&
        typeof entry.name === 'string' &&
        (entry.achieved_at === null || typeof entry.achieved_at === 'string')
    )
  ) {
    return null;
  }
  return bonus;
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
      bonus: null,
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
    bonus: normalizeBonus(response.bonus),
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
 * Fetches the signed-in user's server-aggregated cumulative-clear achievements via
 * `GET /api/achievements.php`.
 *
 * Security rule: relies exclusively on the authenticated `PHPSESSID` session cookie;
 * tier definitions and achievement states come solely from the server.
 */
export async function fetchAchievements(signal?: AbortSignal): Promise<AchievementsData> {
  const response = await apiFetch<AchievementsApiResponse>(ACHIEVEMENTS_API_PATH, {
    method: 'GET',
    signal,
  });

  if (!response || response.status !== 'ok' || !Array.isArray(response.tiers)) {
    const serverMsg =
      response && response.status === 'error' && typeof response.message === 'string'
        ? response.message
        : undefined;
    throw new Error(serverMsg || tStatic('mypage.progressLoadError'));
  }

  const rawCleared = Number(response.cleared_spots);
  const clearedSpots = Number.isFinite(rawCleared) ? Math.max(0, Math.floor(rawCleared)) : 0;

  const tiers: AchievementTierItem[] = response.tiers.map((tier) => ({
    threshold: Number.isFinite(Number(tier.threshold))
      ? Math.max(0, Math.floor(Number(tier.threshold)))
      : 0,
    bonus_xp: Number.isFinite(Number(tier.bonus_xp))
      ? Math.max(0, Math.floor(Number(tier.bonus_xp)))
      : 0,
    achieved: Boolean(tier.achieved),
    achieved_at:
      typeof tier.achieved_at === 'string' && tier.achieved_at.length > 0
        ? tier.achieved_at
        : null,
  }));

  const nextTier: AchievementNextTier | null =
    response.next_tier && typeof response.next_tier === 'object'
      ? {
          threshold: Number.isFinite(Number(response.next_tier.threshold))
            ? Math.max(0, Math.floor(Number(response.next_tier.threshold)))
            : 0,
          bonus_xp: Number.isFinite(Number(response.next_tier.bonus_xp))
            ? Math.max(0, Math.floor(Number(response.next_tier.bonus_xp)))
            : 0,
          remaining: Number.isFinite(Number(response.next_tier.remaining))
            ? Math.max(0, Math.floor(Number(response.next_tier.remaining)))
            : 0,
        }
      : null;

  return {
    clearedSpots,
    conquests: Array.isArray(response.conquests)
      ? response.conquests.filter(
          (entry) =>
            typeof entry?.type === 'string' &&
            typeof entry.name === 'string' &&
            typeof entry.achieved === 'boolean' &&
            Number.isFinite(entry.total_spots) &&
            Number.isFinite(entry.cleared_spots) &&
            (entry.achieved_at === null || typeof entry.achieved_at === 'string')
        )
      : [],
    tiers,
    nextTier,
  };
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
