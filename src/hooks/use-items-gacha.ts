import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AVATAR_QUERY_KEYS } from '@/hooks/use-avatar';
import { MAP_QUERY_KEYS } from '@/hooks/use-map-spots';
import { MYPAGE_QUERY_KEYS } from '@/hooks/use-mypage';
import {
  drawGacha,
  exchangeItemWithCoins,
  fetchGachaRates,
  fetchItemsList,
  consumeXpBoostItem,
  type DrawGachaOutcome,
  type ExchangeItemOutcome,
  type UseXpBoostOutcome,
} from '@/lib/items-gacha-api';
import type { ItemsListData } from '@/types/items-gacha';

/**
 * Shared TanStack Query keys for items and gacha:
 * - `ITEMS_QUERY_KEYS.all` (`['items']`): matches the prefix already invalidated by
 *   `src/lib/quiz-api.ts` (`invalidateAfterItemUse`) after using `range_ticket`,
 *   `peek_ticket`, or `hint_ticket`.
 * - `ITEMS_QUERY_KEYS.list` (`['items', 'list']`): `GET /api/items/list.php`
 *   (coin balance, item quantities/master data, active effect windows).
 * - `GACHA_QUERY_KEYS.rates` (`['gacha', 'rates']`): `GET /api/gacha/rates.php`.
 */
export const ITEMS_QUERY_KEYS = {
  all: ['items'] as const,
  list: ['items', 'list'] as const,
};

export const GACHA_QUERY_KEYS = {
  all: ['gacha'] as const,
  rates: ['gacha', 'rates'] as const,
};

/**
 * Loads the authenticated user's coin balance, item inventory, and active item effects
 * from `GET /api/items/list.php`.
 *
 * Uses `staleTime: 0` + `refetchOnMount: 'always'` so returning from Map or Quiz always
 * verifies live coin balance, ticket counts, and remaining active-effect windows.
 */
export function useItemsList() {
  return useQuery({
    queryKey: ITEMS_QUERY_KEYS.list,
    queryFn: ({ signal }) => fetchItemsList(signal),
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/**
 * Loads the server-authoritative gacha cost and prize probability catalog from
 * `GET /api/gacha/rates.php`. Lazily enabled when the rates modal opens and cached across opens
 * (matching Web `mypageGachaState.ratesCache`).
 */
export function useGachaRates(enabled: boolean) {
  return useQuery({
    queryKey: GACHA_QUERY_KEYS.rates,
    queryFn: ({ signal }) => fetchGachaRates(signal),
    enabled,
    staleTime: 5 * 60_000,
    retry: 0,
  });
}

/**
 * Uses 1 `xp_boost` item (`POST /api/items/use.php` `{ item_code: 'xp_boost' }`).
 * Refreshes items/active effects (`['items']`), map item effects (`['map', 'itemEffects']`),
 * and profile caches (`['profile']`) on success.
 */
export function useUseXpBoost() {
  const queryClient = useQueryClient();

  return useMutation<UseXpBoostOutcome, Error, void>({
    mutationFn: () => consumeXpBoostItem(),
    onSuccess: async (outcome) => {
      if (!outcome.ok) {
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ITEMS_QUERY_KEYS.all }),
        queryClient.invalidateQueries({ queryKey: MAP_QUERY_KEYS.itemEffects }),
        queryClient.invalidateQueries({ queryKey: MYPAGE_QUERY_KEYS.profileAll }),
      ]);
    },
  });
}

/**
 * Exchanges coins for 1 item (`POST /api/items/exchange.php`).
 * Updates coin balance immediately and refreshes items (`['items']`), map item effects
 * (`['map', 'itemEffects']`), and profile (`['profile']`) caches on success.
 */
export function useExchangeItem() {
  const queryClient = useQueryClient();

  return useMutation<ExchangeItemOutcome, Error, string>({
    mutationFn: (itemCode: string) => exchangeItemWithCoins(itemCode),
    onSuccess: async (outcome) => {
      if (!outcome.ok) {
        return;
      }

      if (typeof outcome.coinBalance === 'number') {
        const nextBalance = outcome.coinBalance;
        queryClient.setQueryData<ItemsListData>(ITEMS_QUERY_KEYS.list, (prev) => {
          if (!prev || !prev.loggedIn) {
            return prev;
          }
          return {
            ...prev,
            coinBalance: nextBalance,
          };
        });
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ITEMS_QUERY_KEYS.all }),
        queryClient.invalidateQueries({ queryKey: MAP_QUERY_KEYS.itemEffects }),
        queryClient.invalidateQueries({ queryKey: MYPAGE_QUERY_KEYS.profileAll }),
      ]);
    },
  });
}

/**
 * Executes a server-authoritative gacha draw (`POST /api/gacha/draw.php`).
 * Immediately syncs the returned `coin_balance` into cache and refreshes shared query keys:
 * - `ITEMS_QUERY_KEYS.all` (`['items']`): coin balance, item quantities, active effects
 * - `MAP_QUERY_KEYS.itemEffects` (`['map', 'itemEffects']`): map ticket counts
 * - `AVATAR_QUERY_KEYS.all` (`['avatar']`): unlocked avatar parts & state
 * - `MYPAGE_QUERY_KEYS.profileAll` (`['profile']`): My Page / HUD coin balance
 */
export function useDrawGacha() {
  const queryClient = useQueryClient();

  return useMutation<DrawGachaOutcome, Error, void>({
    mutationFn: () => drawGacha(),
    onSuccess: async (outcome) => {
      if (!outcome.ok || !outcome.result) {
        return;
      }

      if (typeof outcome.coinBalance === 'number') {
        const nextBalance = outcome.coinBalance;
        queryClient.setQueryData<ItemsListData>(ITEMS_QUERY_KEYS.list, (prev) => {
          if (!prev || !prev.loggedIn) {
            return prev;
          }
          return {
            ...prev,
            coinBalance: nextBalance,
          };
        });
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ITEMS_QUERY_KEYS.all }),
        queryClient.invalidateQueries({ queryKey: MAP_QUERY_KEYS.itemEffects }),
        queryClient.invalidateQueries({ queryKey: AVATAR_QUERY_KEYS.all }),
        queryClient.invalidateQueries({ queryKey: MYPAGE_QUERY_KEYS.profileAll }),
      ]);
    },
  });
}
