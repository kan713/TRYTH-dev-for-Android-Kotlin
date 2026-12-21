import { useQuery } from '@tanstack/react-query';

import {
  fetchLiveSpotCount,
  fetchLpUpdatesFeed,
  fetchVersionJson,
} from '@/lib/lp-api';

export const LP_QUERY_KEYS = {
  version: ['lp', 'version'] as const,
  updates: ['lp', 'updates'] as const,
  spotCount: ['lp', 'spotCount'] as const,
};

/**
 * Loads `/version.json`, `/data/lp-updates.json`, and `/api/health.php` (`spot_count`)
 * for the login/LP screen. All queries are unauthenticated and fail silently to static
 * fallbacks matching `html/script/lp/app-store.js`.
 */
export function useLpFeed() {
  const versionQuery = useQuery({
    queryKey: LP_QUERY_KEYS.version,
    queryFn: ({ signal }) => fetchVersionJson(signal),
    staleTime: 5 * 60_000,
    retry: 0,
  });

  const updatesQuery = useQuery({
    queryKey: LP_QUERY_KEYS.updates,
    queryFn: ({ signal }) => fetchLpUpdatesFeed(signal),
    staleTime: 5 * 60_000,
    retry: 0,
  });

  const spotCountQuery = useQuery({
    queryKey: LP_QUERY_KEYS.spotCount,
    queryFn: ({ signal }) => fetchLiveSpotCount(signal),
    staleTime: 5 * 60_000,
    retry: 0,
  });

  return {
    versionInfo: versionQuery.data ?? null,
    feed: updatesQuery.data ?? null,
    liveSpotCount: spotCountQuery.data ?? null,
  };
}
