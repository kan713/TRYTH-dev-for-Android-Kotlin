import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';

import { AVATAR_QUERY_KEYS } from '@/hooks/use-avatar';
import { ITEMS_QUERY_KEYS } from '@/hooks/use-items-gacha';
import { MAP_QUERY_KEYS } from '@/hooks/use-map-spots';
import { MYPAGE_QUERY_KEYS } from '@/hooks/use-mypage';
import { RANKING_QUERY_KEYS } from '@/hooks/use-ranking';
import { STAMPS_QUERY_KEYS } from '@/hooks/use-stamps';
import { fetchAvatarList } from '@/lib/avatar-api';
import { isStoreBuild } from '@/lib/build-channel';
import {
  debugAuth,
  debugClearMockLocation,
  debugGrantAllParts,
  debugGrantAllStamps,
  debugGrantCoinDelta,
  debugGrantItem,
  debugGrantPart,
  debugGrantStamp,
  debugGrantXpDelta,
  debugChangeNickname,
  debugResetAchievements,
  debugResetFirstClear,
  debugResetPlayData,
  debugResetQuizHistory,
  debugSetMockLocation,
  debugSetXpLevel,
  debugToggle,
  debugUpdateSpot,
  fetchDebugSpots,
  fetchDebugState,
  type DebugSpotsQuery,
  type DebugActionOutcome,
  type DebugAuthOutcome,
  type DebugClearMockLocationResult,
  type DebugGrantAction,
  type DebugGrantCoinResult,
  type DebugGrantItemResult,
  type DebugGrantPartAllResult,
  type DebugGrantPartResult,
  type DebugGrantStampAllResult,
  type DebugGrantStampResult,
  type DebugGrantXpResult,
  type DebugChangeNicknameResult,
  type DebugResetAchievementsResult,
  type DebugResetFirstClearResult,
  type DebugResetPlayDataResult,
  type DebugResetQuizHistoryResult,
  type DebugSetMockLocationResult,
  type DebugStateResponse,
  type DebugToggleResponse,
} from '@/lib/debug-api';
import { fetchItemsList } from '@/lib/items-gacha-api';
import { fetchStampMaster } from '@/lib/stamps-api';
import type { AvatarListData } from '@/types/avatar';
import type { ItemsListData } from '@/types/items-gacha';
import type { StampMasterApiItem } from '@/types/stamps';

/**
 * Uses the `['profile', ...]` prefix so existing profile-wide invalidations
 * (quiz submit, item use, avatar equip) also keep the debug status display current.
 */
export const DEBUG_QUERY_KEYS = {
  spotsRoot: ['profile', 'debugSpots'] as const,
  spots: (paramsKey: string) => ['profile', 'debugSpots', paramsKey] as const,
  state: ['profile', 'debugState'] as const,
};

/**
 * Fetches the staging debug mode state (`GET /api/debug/state.php`).
 * Disabled in store builds (`Updates.channel === 'production'`) via `isStoreBuild()`
 * and configured with `retry: false` so 404/401 responses fail fast without retries.
 */
export function useDebugState(enabled = true) {
  return useQuery<DebugStateResponse, Error>({
    queryKey: DEBUG_QUERY_KEYS.state,
    queryFn: ({ signal }) => fetchDebugState(signal),
    enabled: enabled && !isStoreBuild(),
    staleTime: 0,
    retry: false,
  });
}

/**
 * Submits the shared staging debug password (`POST /api/debug/auth.php`).
 * Invalidates the debug state query on success so registered status loads immediately.
 */
export function useDebugAuth() {
  const queryClient = useQueryClient();

  return useMutation<DebugAuthOutcome, Error, string>({
    mutationFn: (password: string) => debugAuth(password),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await queryClient.invalidateQueries({ queryKey: DEBUG_QUERY_KEYS.state });
      }
    },
  });
}

/**
 * Flips the server-session debug ON/OFF state (`POST /api/debug/toggle.php`)
 * and updates/invalidates the debug state query.
 */
export function useDebugToggle() {
  const queryClient = useQueryClient();

  return useMutation<DebugToggleResponse, Error, boolean>({
    mutationFn: (on: boolean) => debugToggle(on),
    onSuccess: async (result) => {
      queryClient.setQueryData<DebugStateResponse>(DEBUG_QUERY_KEYS.state, (prev) => {
        if (!prev || !prev.registered) {
          return prev;
        }
        return {
          ...prev,
          on: result.on,
        };
      });
      await queryClient.invalidateQueries({ queryKey: DEBUG_QUERY_KEYS.state });
    },
  });
}

function invalidateKeys(
  queryClient: ReturnType<typeof useQueryClient>,
  keys: readonly QueryKey[]
) {
  return Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

/**
 * Loads stamp master spots for debug location/stamp/reset pickers.
 * Store-build guarded to match `useDebugState`.
 */
export function useDebugStampMaster(enabled = true) {
  return useQuery<StampMasterApiItem[], Error>({
    queryKey: STAMPS_QUERY_KEYS.master,
    queryFn: ({ signal }) => fetchStampMaster(signal),
    enabled: enabled && !isStoreBuild(),
    staleTime: 60_000,
  });
}

/**
 * Loads items catalog + held quantities for the debug items panel.
 * Store-build guarded to match `useDebugState`.
 */
export function useDebugItemsList(enabled = true) {
  return useQuery<ItemsListData, Error>({
    queryKey: ITEMS_QUERY_KEYS.list,
    queryFn: ({ signal }) => fetchItemsList(signal),
    enabled: enabled && !isStoreBuild(),
    staleTime: 0,
  });
}

/**
 * Loads avatar slots + unlock status for the debug avatar parts panel.
 * Store-build guarded to match `useDebugState`.
 */
export function useDebugAvatarList(enabled = true) {
  return useQuery<AvatarListData, Error>({
    queryKey: AVATAR_QUERY_KEYS.list,
    queryFn: ({ signal }) => fetchAvatarList(signal),
    enabled: enabled && !isStoreBuild(),
    staleTime: 0,
  });
}

export function useDebugSetMockLocation() {
  const queryClient = useQueryClient();

  return useMutation<
    DebugActionOutcome<DebugSetMockLocationResult>,
    Error,
    { lat: number; lng: number }
  >({
    mutationFn: ({ lat, lng }) => debugSetMockLocation(lat, lng),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, [DEBUG_QUERY_KEYS.state]);
      }
    },
  });
}

export function useDebugClearMockLocation() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugClearMockLocationResult>, Error, void>({
    mutationFn: () => debugClearMockLocation(),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, [DEBUG_QUERY_KEYS.state]);
      }
    },
  });
}

const STAMP_INVALIDATION_KEYS: readonly QueryKey[] = [
  DEBUG_QUERY_KEYS.state,
  MAP_QUERY_KEYS.userBadges,
  MAP_QUERY_KEYS.spots,
  ['stamps'],
  MYPAGE_QUERY_KEYS.profileAll,
  MYPAGE_QUERY_KEYS.progressAll,
  AVATAR_QUERY_KEYS.all,
  RANKING_QUERY_KEYS.all,
];

export function useDebugGrantStamp() {
  const queryClient = useQueryClient();

  return useMutation<
    DebugActionOutcome<DebugGrantStampResult>,
    Error,
    { spotId: number; action: DebugGrantAction }
  >({
    mutationFn: ({ spotId, action }) => debugGrantStamp(spotId, action),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, STAMP_INVALIDATION_KEYS);
      }
    },
  });
}

export function useDebugGrantAllStamps() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugGrantStampAllResult>, Error, DebugGrantAction>({
    mutationFn: (action) => debugGrantAllStamps(action),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, STAMP_INVALIDATION_KEYS);
      }
    },
  });
}

const XP_INVALIDATION_KEYS: readonly QueryKey[] = [
  DEBUG_QUERY_KEYS.state,
  MYPAGE_QUERY_KEYS.profileAll,
  MYPAGE_QUERY_KEYS.progressAll,
  AVATAR_QUERY_KEYS.all,
  RANKING_QUERY_KEYS.all,
];

export function useDebugGrantXpDelta() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugGrantXpResult>, Error, number>({
    mutationFn: (amount) => debugGrantXpDelta(amount),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, XP_INVALIDATION_KEYS);
      }
    },
  });
}

export function useDebugSetXpLevel() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugGrantXpResult>, Error, number>({
    mutationFn: (level) => debugSetXpLevel(level),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, XP_INVALIDATION_KEYS);
      }
    },
  });
}

export function useDebugGrantCoinDelta() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugGrantCoinResult>, Error, number>({
    mutationFn: (amount) => debugGrantCoinDelta(amount),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, [
          DEBUG_QUERY_KEYS.state,
          MYPAGE_QUERY_KEYS.profileAll,
          ITEMS_QUERY_KEYS.all,
        ]);
      }
    },
  });
}

export function useDebugGrantItem() {
  const queryClient = useQueryClient();

  return useMutation<
    DebugActionOutcome<DebugGrantItemResult>,
    Error,
    { code: string; quantity: number; action: DebugGrantAction }
  >({
    mutationFn: ({ code, quantity, action }) => debugGrantItem(code, quantity, action),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, [
          DEBUG_QUERY_KEYS.state,
          ITEMS_QUERY_KEYS.all,
          MAP_QUERY_KEYS.itemEffects,
          MYPAGE_QUERY_KEYS.profileAll,
        ]);
      }
    },
  });
}

const PART_INVALIDATION_KEYS: readonly QueryKey[] = [
  DEBUG_QUERY_KEYS.state,
  AVATAR_QUERY_KEYS.all,
  MYPAGE_QUERY_KEYS.profileAll,
];

export function useDebugGrantPart() {
  const queryClient = useQueryClient();

  return useMutation<
    DebugActionOutcome<DebugGrantPartResult>,
    Error,
    { code: string; action: DebugGrantAction }
  >({
    mutationFn: ({ code, action }) => debugGrantPart(code, action),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, PART_INVALIDATION_KEYS);
      }
    },
  });
}

export function useDebugGrantAllParts() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugGrantPartAllResult>, Error, DebugGrantAction>({
    mutationFn: (action) => debugGrantAllParts(action),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, PART_INVALIDATION_KEYS);
      }
    },
  });
}

export function useDebugChangeNickname() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugChangeNicknameResult>, Error, string>({
    mutationFn: debugChangeNickname,
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, [
          DEBUG_QUERY_KEYS.state,
          MYPAGE_QUERY_KEYS.profileAll,
          RANKING_QUERY_KEYS.all,
        ]);
      }
    },
  });
}

export function useDebugResetQuizHistory() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugResetQuizHistoryResult>, Error, number | undefined>({
    mutationFn: (spotId) => debugResetQuizHistory(spotId),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, [
          DEBUG_QUERY_KEYS.state,
          ['quizHistory'],
          MYPAGE_QUERY_KEYS.progressAll,
          MAP_QUERY_KEYS.spots,
        ]);
      }
    },
  });
}

export function useDebugResetFirstClear() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugResetFirstClearResult>, Error, number>({
    mutationFn: (spotId) => debugResetFirstClear(spotId),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, [
          DEBUG_QUERY_KEYS.state,
          MAP_QUERY_KEYS.spots,
          MYPAGE_QUERY_KEYS.progressAll,
        ]);
      }
    },
  });
}

export function useDebugResetAchievements() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugResetAchievementsResult>, Error, void>({
    mutationFn: () => debugResetAchievements(),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, [
          DEBUG_QUERY_KEYS.state,
          MYPAGE_QUERY_KEYS.achievements,
          MYPAGE_QUERY_KEYS.progressAll,
        ]);
      }
    },
  });
}

export function useDebugResetPlayData() {
  const queryClient = useQueryClient();

  return useMutation<DebugActionOutcome<DebugResetPlayDataResult>, Error, string>({
    mutationFn: (confirm) => debugResetPlayData(confirm),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await invalidateKeys(queryClient, [
          DEBUG_QUERY_KEYS.state,
          MYPAGE_QUERY_KEYS.profileAll,
          MYPAGE_QUERY_KEYS.progressAll,
          MAP_QUERY_KEYS.spots,
          MAP_QUERY_KEYS.userBadges,
          MAP_QUERY_KEYS.itemEffects,
          ['stamps'],
          ITEMS_QUERY_KEYS.all,
          AVATAR_QUERY_KEYS.all,
          ['quizHistory'],
          RANKING_QUERY_KEYS.all,
        ]);
      }
    },
  });
}

/** Keeps each filter combination in its own cache entry. */
export function useDebugSpots(query: DebugSpotsQuery, enabled = true) {
  const { verdict, status, flaggedOnly, q, prefecture } = query;
  const paramsKey = JSON.stringify([verdict, status, !!flaggedOnly, q || '', prefecture || '']);
  return useQuery({
    queryKey: DEBUG_QUERY_KEYS.spots(paramsKey),
    queryFn: ({ signal }) => fetchDebugSpots(query, signal),
    enabled: enabled && !isStoreBuild(),
    staleTime: 0,
    retry: false,
  });
}

/** Refreshes both review lists and map pins after a successful edit. */
export function useDebugUpdateSpot() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: debugUpdateSpot,
    onSuccess: (outcome) => {
      if (!outcome.ok) return;
      void client.invalidateQueries({ queryKey: DEBUG_QUERY_KEYS.spotsRoot });
      void client.invalidateQueries({ queryKey: MAP_QUERY_KEYS.spots });
    },
  });
}
