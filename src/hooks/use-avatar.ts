import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { tStatic } from '@/i18n';
import {
  AVATAR_BASE_FRONT_PATH,
  AVATAR_LAYER_ORDER,
  AVATAR_SLOT_DEFINITIONS,
  fetchAvatarList,
  fetchAvatarState,
  findPartBySlotAndCode,
  getAvatarSlotLabel,
  isSlotModified,
  selectAvatarPart,
} from '@/lib/avatar-api';
import type { AvatarEquippedMap, AvatarListData, AvatarSlotKey, AvatarSlotsMap } from '@/types/avatar';

/**
 * Shared TanStack Query keys for avatar data across tabs:
 * - `AVATAR_QUERY_KEYS.all` (`['avatar']`): prefix for bulk invalidation (e.g. after quiz clear / gacha draw)
 * - `AVATAR_QUERY_KEYS.list` (`['avatar', 'list']`): `GET /api/avatar/list.php` (dressing screen parts & equipped codes)
 * - `AVATAR_QUERY_KEYS.state` (`['avatar', 'state']`): `GET /api/avatar/state.php` (4-direction layers for Slice 3 map avatar marker & My Page)
 */
export const AVATAR_QUERY_KEYS = {
  all: ['avatar'] as const,
  list: ['avatar', 'list'] as const,
  state: ['avatar', 'state'] as const,
};

/**
 * Loads the authenticated user's avatar parts catalog, unlock status, and currently equipped codes
 * from `GET /api/avatar/list.php`.
 *
 * Uses `staleTime: 0` + `refetchOnMount: 'always'` so mounting the Avatar tab always verifies
 * persisted equipment and fresh level/badge unlocks directly from the server.
 */
export function useAvatarList() {
  return useQuery({
    queryKey: AVATAR_QUERY_KEYS.list,
    queryFn: ({ signal }) => fetchAvatarList(signal),
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/**
 * Loads the authenticated user's 4-direction compositing layers from `GET /api/avatar/state.php`.
 * Shared query key (`AVATAR_QUERY_KEYS.state` = `['avatar', 'state']`) intended for reuse by
 * the Slice 3 composite current-location map marker and My Page avatar thumbnail.
 */
export function useAvatarState(enabled = true) {
  return useQuery({
    queryKey: AVATAR_QUERY_KEYS.state,
    queryFn: ({ signal }) => fetchAvatarState(signal),
    enabled,
    staleTime: 30_000,
  });
}

export interface SaveAvatarEquippedInput {
  previewEquipped: AvatarEquippedMap;
  appliedEquipped: AvatarEquippedMap;
}

export interface SaveAvatarEquippedResult {
  appliedEquipped: AvatarEquippedMap;
  failedCount: number;
  firstErrorMessage: string;
}

function buildUpdatedListCache(
  prev: AvatarListData,
  confirmedEquipped: AvatarEquippedMap
): AvatarListData {
  const nextSlots: AvatarSlotsMap = {
    tops: prev.slots.tops,
    bottoms: prev.slots.bottoms,
    shoes: prev.slots.shoes,
    hat: prev.slots.hat,
    accessory: prev.slots.accessory,
    hair: prev.slots.hair,
  };

  for (const slotDef of AVATAR_SLOT_DEFINITIONS) {
    const slotKey = slotDef.key;
    const activeCode = confirmedEquipped[slotKey] ?? null;
    nextSlots[slotKey] = prev.slots[slotKey].map((part) => ({
      ...part,
      equipped: part.code === activeCode,
    }));
  }

  const nextPreviewLayers: string[] = [AVATAR_BASE_FRONT_PATH];
  for (const slotKey of AVATAR_LAYER_ORDER) {
    const part = findPartBySlotAndCode(nextSlots, slotKey, confirmedEquipped[slotKey] ?? null);
    if (part?.image_path) {
      nextPreviewLayers.push(part.image_path);
    }
  }

  return {
    ...prev,
    slots: nextSlots,
    equipped: { ...confirmedEquipped },
    previewLayers: nextPreviewLayers,
  };
}

/**
 * Saves modified avatar slots via `POST /api/avatar/select.php` (sequentially per modified slot,
 * matching Web's per-slot confirmation and partial-failure error reporting).
 *
 * Updates `AVATAR_QUERY_KEYS.list` immediately with confirmed codes and invalidates
 * `AVATAR_QUERY_KEYS.state` (`['avatar', 'state']`) and `['profile']` so the Slice 3 map marker
 * and My Page stay in sync.
 */
export function useSaveAvatarEquipped() {
  const queryClient = useQueryClient();

  return useMutation<SaveAvatarEquippedResult, Error, SaveAvatarEquippedInput>({
    mutationFn: async ({ previewEquipped, appliedEquipped }) => {
      const nextApplied: AvatarEquippedMap = { ...appliedEquipped };
      let failedCount = 0;
      let firstErrorMessage = '';

      const modifiedSlots = AVATAR_SLOT_DEFINITIONS.filter((slotDef) =>
        isSlotModified(slotDef.key, previewEquipped, appliedEquipped)
      );

      for (const slotDef of modifiedSlots) {
        const slotKey: AvatarSlotKey = slotDef.key;
        const desiredCode = previewEquipped[slotKey] ?? null;
        const outcome = await selectAvatarPart(slotKey, desiredCode);

        if (!outcome.ok || !outcome.equipped) {
          failedCount += 1;
          if (!firstErrorMessage) {
            firstErrorMessage =
              outcome.message ||
              tStatic('avatar.saveSlotError', { slot: getAvatarSlotLabel(slotKey) });
          }
          continue;
        }

        nextApplied[slotKey] = outcome.equipped[slotKey] ?? null;
      }

      return {
        appliedEquipped: nextApplied,
        failedCount,
        firstErrorMessage,
      };
    },
    onSuccess: async (result) => {
      queryClient.setQueryData<AvatarListData>(AVATAR_QUERY_KEYS.list, (prev) => {
        if (!prev || !prev.loggedIn) {
          return prev;
        }
        return buildUpdatedListCache(prev, result.appliedEquipped);
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: AVATAR_QUERY_KEYS.state }),
        queryClient.invalidateQueries({ queryKey: ['profile'] }),
      ]);
    },
  });
}
