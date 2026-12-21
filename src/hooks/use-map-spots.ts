import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import {
  buildMapSpots,
  fetchMapItemEffects,
  fetchSpots,
  fetchUserBadges,
  type UserBadgesResult,
} from '@/lib/map-api';
import type { MapItemEffects, MapSpot } from '@/types/map';

export const MAP_QUERY_KEYS = {
  spots: ['map', 'spots'] as const,
  userBadges: ['map', 'userBadges'] as const,
  itemEffects: ['map', 'itemEffects'] as const,
};

const EMPTY_ITEM_EFFECTS: MapItemEffects = {
  loggedIn: false,
  quantities: {},
  radiusExpandBySpotId: {},
  peekBySpotId: {},
};

export interface UseMapSpotsResult {
  spots: MapSpot[];
  spotsById: ReadonlyMap<number, MapSpot>;
  userBadges: UserBadgesResult | undefined;
  hasLoadedBadges: boolean;
  itemEffects: MapItemEffects;
  isLoading: boolean;
  isFetching: boolean;
  hasLoadedSpots: boolean;
  error: Error | null;
  refetchAll: () => Promise<void>;
}

/**
 * Loads spots (`GET /api/spots.php`), user acquired badges (`GET /api/get_user_badges.php`),
 * and active spot item effects (`GET /api/items/list.php`) via TanStack Query using the
 * slice-1a authenticated API client.
 */
export function useMapSpots(): UseMapSpotsResult {
  const spotsQuery = useQuery({
    queryKey: MAP_QUERY_KEYS.spots,
    queryFn: ({ signal }) => fetchSpots(null, signal),
    staleTime: 60_000,
  });

  const badgesQuery = useQuery({
    queryKey: MAP_QUERY_KEYS.userBadges,
    queryFn: ({ signal }) => fetchUserBadges(signal),
    staleTime: 30_000,
  });

  const itemsQuery = useQuery({
    queryKey: MAP_QUERY_KEYS.itemEffects,
    queryFn: ({ signal }) => fetchMapItemEffects(signal),
    staleTime: 30_000,
    retry: 0,
  });

  const spots = useMemo(
    () => buildMapSpots(spotsQuery.data ?? [], badgesQuery.data),
    [spotsQuery.data, badgesQuery.data]
  );

  const spotsById = useMemo(() => {
    const map = new Map<number, MapSpot>();
    for (const spot of spots) {
      map.set(spot.spotId, spot);
    }
    return map;
  }, [spots]);

  const refetchSpots = spotsQuery.refetch;
  const refetchBadges = badgesQuery.refetch;
  const refetchItems = itemsQuery.refetch;

  const refetchAll = useCallback(async () => {
    await Promise.all([
      refetchSpots(),
      refetchBadges(),
      refetchItems(),
    ]);
  }, [refetchSpots, refetchBadges, refetchItems]);

  return {
    spots,
    spotsById,
    userBadges: badgesQuery.data,
    hasLoadedBadges: badgesQuery.isSuccess,
    itemEffects: itemsQuery.data ?? EMPTY_ITEM_EFFECTS,
    isLoading: spotsQuery.isLoading,
    isFetching: spotsQuery.isFetching || badgesQuery.isFetching,
    hasLoadedSpots: spotsQuery.isSuccess,
    error: spotsQuery.error instanceof Error ? spotsQuery.error : null,
    refetchAll,
  };
}
