import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  DEFAULT_RANKING_LIMIT,
  fetchRanking,
  saveRankingNickname,
} from '@/lib/ranking-api';
import type { RankingMetric, RankingPeriod } from '@/types/ranking';

export const RANKING_QUERY_KEYS = {
  all: ['ranking'] as const,
  list: (
    period: RankingPeriod = 'total',
    metric: RankingMetric = 'level',
    limit: number = DEFAULT_RANKING_LIMIT
  ) => ['ranking', period, metric, limit] as const,
};

/**
 * Loads the ranking list (`GET /api/ranking.php?period=...&metric=...&limit=...`).
 */
export function useRanking(
  period: RankingPeriod = 'total',
  metric: RankingMetric = 'level',
  limit: number = DEFAULT_RANKING_LIMIT
) {
  return useQuery({
    queryKey: RANKING_QUERY_KEYS.list(period, metric, limit),
    queryFn: ({ signal }) => fetchRanking({ period, metric, limit, signal }),
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/**
 * Registers the user's ranking nickname via `POST /api/ranking_nickname.php`
 * and invalidates all cached ranking queries on success.
 */
export function useSaveRankingNickname() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (rawNickname: string) => saveRankingNickname(rawNickname),
    onSuccess: (outcome) => {
      if (outcome.ok) {
        void queryClient.invalidateQueries({ queryKey: RANKING_QUERY_KEYS.all });
      }
    },
  });
}
