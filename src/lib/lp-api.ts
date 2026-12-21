import { apiFetchRaw, buildApiUrl } from '@/lib/api';
import type { HealthApiResponse, LpUpdatesFeed, VersionJsonResponse } from '@/types/lp';

export const VERSION_JSON_PATH = '/version.json';
export const LP_UPDATES_JSON_PATH = '/data/lp-updates.json';
export const HEALTH_API_PATH = '/api/health.php';

/**
 * Fetches `/version.json` from the configured API base URL (matching Web `html/version.json`).
 * Returns null silently on failure so the login screen stays usable offline.
 */
export async function fetchVersionJson(signal?: AbortSignal): Promise<VersionJsonResponse | null> {
  try {
    const res = await apiFetchRaw<VersionJsonResponse>(VERSION_JSON_PATH, {
      method: 'GET',
      skipAuth: true,
      signal,
    });
    if (res.ok && res.data && typeof res.data.version === 'string' && res.data.version.trim()) {
      return res.data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Fetches `/data/lp-updates.json` from the configured API base URL
 * (matching `loadUpdatesFeed` in `html/script/lp/app-store.js` lines 587-604).
 */
export async function fetchLpUpdatesFeed(signal?: AbortSignal): Promise<LpUpdatesFeed | null> {
  try {
    const res = await apiFetchRaw<LpUpdatesFeed>(LP_UPDATES_JSON_PATH, {
      method: 'GET',
      skipAuth: true,
      signal,
    });
    if (res.ok && res.data && typeof res.data === 'object') {
      return res.data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Fetches live spot count from `/api/health.php`
 * (matching `loadLiveSpotCount` in `html/script/lp/app-store.js` lines 565-585).
 */
export async function fetchLiveSpotCount(signal?: AbortSignal): Promise<number | null> {
  try {
    const res = await apiFetchRaw<HealthApiResponse>(HEALTH_API_PATH, {
      method: 'GET',
      skipAuth: true,
      signal,
    });
    if (!res.ok || !res.data) {
      return null;
    }
    const count = Number(res.data.spot_count);
    return Number.isFinite(count) && count > 0 ? Math.floor(count) : null;
  } catch {
    return null;
  }
}

/**
 * Sanitizes announcement link URLs identically to `sanitizeLinkUrl` in
 * `html/script/lp/app-store.js` (lines 114-130).
 */
export function resolveSafeAnnouncementUrl(rawUrl?: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    try {
      return buildApiUrl(trimmed);
    } catch {
      return null;
    }
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}
