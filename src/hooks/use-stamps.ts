import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { MAP_QUERY_KEYS } from '@/hooks/use-map-spots';
import { tStatic } from '@/i18n';
import { fetchUserBadges } from '@/lib/map-api';
import {
  buildStampItems,
  computeSummaryStats,
  fetchQuizHistory,
  fetchStampMaster,
} from '@/lib/stamps-api';
import type { QuizHistoryOutcome, StampItem, StampSummaryStats } from '@/types/stamps';

/**
 * Shared TanStack Query keys aligned with `src/lib/quiz-api.ts` `invalidateAfterQuizSubmit`:
 * - `['stamps', 'master']` matches `queryKey: ['stamps']` invalidation
 * - `MAP_QUERY_KEYS.userBadges` (`['map', 'userBadges']`) shares optimistic updates + invalidation
 *   with Map (slice 1b) and Quiz (slice 1c)
 * - `['quizHistory', spotId]` matches `queryKey: ['quizHistory']` invalidation
 */
export const STAMPS_QUERY_KEYS = {
  master: ['stamps', 'master'] as const,
  userBadges: MAP_QUERY_KEYS.userBadges,
  quizHistory: (spotId: number) => ['quizHistory', spotId] as const,
};

export interface UseStampsResult {
  stamps: StampItem[];
  stampsById: ReadonlyMap<number, StampItem>;
  summary: StampSummaryStats;
  hasLoadedMaster: boolean;
  isLoading: boolean;
  isFetching: boolean;
  masterError: Error | null;
  badgeSyncError: Error | null;
  refetchAll: () => Promise<void>;
  refetchBadges: () => Promise<void>;
}

/**
 * Loads the stamp master (`GET /api/app_get_data.php?type=stamps`) and the user's acquired
 * badges (`GET /api/get_user_badges.php`) in parallel via TanStack Query.
 *
 * Mirrors Web `html/script/badge/script.js` `loadData`:
 * - If master fails, exposes `masterError` for the full-screen error + retry state.
 * - If master succeeds and `get_user_badges.php` fails, still renders stamps using any
 *   cached badge state and exposes `badgeSyncError` for the amber sync warning banner.
 */
export function useStamps(): UseStampsResult {
  const masterQuery = useQuery({
    queryKey: STAMPS_QUERY_KEYS.master,
    queryFn: ({ signal }) => fetchStampMaster(signal),
    staleTime: 60_000,
  });

  const badgesQuery = useQuery({
    queryKey: STAMPS_QUERY_KEYS.userBadges,
    queryFn: ({ signal }) => fetchUserBadges(signal),
    staleTime: 30_000,
  });

  const stamps = useMemo(
    () => (masterQuery.data ? buildStampItems(masterQuery.data, badgesQuery.data) : []),
    [masterQuery.data, badgesQuery.data]
  );

  const stampsById = useMemo(() => {
    const map = new Map<number, StampItem>();
    for (const stamp of stamps) {
      map.set(stamp.id, stamp);
    }
    return map;
  }, [stamps]);

  const summary = useMemo(() => computeSummaryStats(stamps), [stamps]);

  const refetchMaster = masterQuery.refetch;
  const refetchUserBadges = badgesQuery.refetch;

  const refetchAll = useCallback(async () => {
    await Promise.all([refetchMaster(), refetchUserBadges()]);
  }, [refetchMaster, refetchUserBadges]);

  const refetchBadges = useCallback(async () => {
    await refetchUserBadges();
  }, [refetchUserBadges]);

  const masterError =
    masterQuery.isError && !masterQuery.data
      ? masterQuery.error instanceof Error
        ? masterQuery.error
        : new Error(tStatic('stamps.masterLoadError'))
      : null;

  const badgeSyncError = badgesQuery.isError
    ? badgesQuery.error instanceof Error
      ? badgesQuery.error
      : new Error(tStatic('stamps.syncError'))
    : null;

  return {
    stamps,
    stampsById,
    summary,
    hasLoadedMaster: masterQuery.isSuccess,
    isLoading: masterQuery.isLoading,
    isFetching: masterQuery.isFetching || badgesQuery.isFetching,
    masterError,
    badgeSyncError,
    refetchAll,
    refetchBadges,
  };
}

export interface UseQuizHistoryResult {
  data: QuizHistoryOutcome | undefined;
  isLoading: boolean;
}

/**
 * Loads per-spot latest quiz answers for the badge detail modal (`GET /api/quiz_history.php`).
 * Uses `staleTime: 0` so opening the modal always fetches fresh history (matching Web's
 * `cache: "no-store"`), while still aligning with `['quizHistory']` cache invalidation.
 */
export function useQuizHistory(spotId: number | null): UseQuizHistoryResult {
  const validSpotId = spotId !== null && Number.isFinite(spotId) && spotId > 0 ? spotId : null;

  const query = useQuery({
    queryKey: validSpotId !== null ? STAMPS_QUERY_KEYS.quizHistory(validSpotId) : ['quizHistory', 'none'],
    queryFn: ({ signal }) => fetchQuizHistory(validSpotId as number, signal),
    enabled: validSpotId !== null,
    staleTime: 0,
    retry: 0,
  });

  return {
    data: query.data,
    isLoading: validSpotId !== null && (query.isLoading || (query.isFetching && !query.data)),
  };
}
