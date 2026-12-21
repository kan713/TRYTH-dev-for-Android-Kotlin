import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { MAP_QUERY_KEYS } from '@/hooks/use-map-spots';
import { STAMPS_QUERY_KEYS } from '@/hooks/use-stamps';
import { tStatic } from '@/i18n';
import { buildFacilityCatalog } from '@/lib/facilities-api';
import { fetchSpots, fetchUserBadges } from '@/lib/map-api';
import type { FacilityCategory, FacilityItem } from '@/types/facilities';

/**
 * Shared TanStack Query keys for the facility directory:
 * - `MAP_QUERY_KEYS.spots` (`['map', 'spots']`) shares the `GET /api/spots.php` response with Map
 *   (including server-provided verified Wikipedia enrichment fields `wiki_*`)
 * - `STAMPS_QUERY_KEYS.userBadges` (`['map', 'userBadges']`) shares the canonical `GET /api/get_user_badges.php`
 *   acquired-badge source with Stamp Book (slice 1d), Map (slice 1b), and Quiz optimistic updates (slice 1c)
 */
export const FACILITIES_QUERY_KEYS = {
  spots: MAP_QUERY_KEYS.spots,
  userBadges: STAMPS_QUERY_KEYS.userBadges,
} as const;

export interface UseFacilitiesResult {
  facilities: FacilityItem[];
  facilitiesById: ReadonlyMap<number, FacilityItem>;
  categories: FacilityCategory[];
  hasLoadedSpots: boolean;
  isLoading: boolean;
  isFetching: boolean;
  spotsError: Error | null;
  badgeSyncError: Error | null;
  refetchAll: () => Promise<void>;
  refetchBadges: () => Promise<void>;
}

/**
 * Loads the facility list (`GET /api/spots.php?q=`) and canonical user badge state
 * (`GET /api/get_user_badges.php`) via TanStack Query.
 *
 * Verified Wikipedia enrichments arrive pre-populated from the server API response
 * (normalized inside `buildFacilityCatalog`); no client-side Wikipedia API calls are made.
 */
export function useFacilities(): UseFacilitiesResult {
  const spotsQuery = useQuery({
    queryKey: FACILITIES_QUERY_KEYS.spots,
    queryFn: ({ signal }) => fetchSpots(null, signal),
    staleTime: 60_000,
  });

  const badgesQuery = useQuery({
    queryKey: FACILITIES_QUERY_KEYS.userBadges,
    queryFn: ({ signal }) => fetchUserBadges(signal),
    staleTime: 30_000,
  });

  const catalog = useMemo(
    () =>
      spotsQuery.data
        ? buildFacilityCatalog(spotsQuery.data, badgesQuery.data)
        : { facilities: [], categories: [] },
    [spotsQuery.data, badgesQuery.data]
  );

  const facilitiesById = useMemo(() => {
    const map = new Map<number, FacilityItem>();
    for (const item of catalog.facilities) {
      map.set(item.id, item);
    }
    return map;
  }, [catalog.facilities]);

  const refetchSpots = spotsQuery.refetch;
  const refetchUserBadges = badgesQuery.refetch;

  const refetchAll = useCallback(async () => {
    await Promise.all([refetchSpots(), refetchUserBadges()]);
  }, [refetchSpots, refetchUserBadges]);

  const refetchBadges = useCallback(async () => {
    await refetchUserBadges();
  }, [refetchUserBadges]);

  const spotsError =
    spotsQuery.isError && !spotsQuery.data
      ? spotsQuery.error instanceof Error
        ? spotsQuery.error
        : new Error(tStatic('facilities.errorTitle'))
      : null;

  const badgeSyncError = badgesQuery.isError
    ? badgesQuery.error instanceof Error
      ? badgesQuery.error
      : new Error(tStatic('stamps.syncError'))
    : null;

  return {
    facilities: catalog.facilities,
    facilitiesById,
    categories: catalog.categories,
    hasLoadedSpots: spotsQuery.isSuccess,
    isLoading: spotsQuery.isLoading,
    isFetching: spotsQuery.isFetching || badgesQuery.isFetching,
    spotsError,
    badgeSyncError,
    refetchAll,
    refetchBadges,
  };
}
