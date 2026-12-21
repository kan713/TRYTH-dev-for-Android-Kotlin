import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { isStoreBuild } from '@/lib/build-channel';
import {
  checkSpotAdmin,
  deleteAccount,
  fetchAchievements,
  fetchCurrentUser,
  fetchProfileSummary,
  updateProfileName,
  type CurrentUserResult,
  type DeleteAccountOutcome,
  type UpdateProfileOutcome,
} from '@/lib/mypage-api';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Shared TanStack Query keys for My Page aligned with existing invalidation prefixes:
 * - `['profile', ...]` is invalidated by `src/lib/quiz-api.ts` (`invalidateAfterQuizSubmit`,
 *   `invalidateAfterItemUse`) and `src/hooks/use-avatar.ts` (`useSaveAvatarEquipped`).
 * - `['progress', ...]` is invalidated by `src/lib/quiz-api.ts` (`invalidateAfterQuizSubmit`).
 * - Avatar layers reuse `AVATAR_QUERY_KEYS.state` (`['avatar', 'state']`) from `use-avatar.ts`.
 */
export const MYPAGE_QUERY_KEYS = {
  profileAll: ['profile'] as const,
  profileUser: ['profile', 'user'] as const,
  profileSummary: ['profile', 'summary'] as const,
  adminCheck: ['profile', 'adminCheck'] as const,
  progressAll: ['progress'] as const,
  achievements: ['progress', 'achievements'] as const,
};

/**
 * Loads current user info (`GET /api/retarn.php`) and syncs it into Zustand auth store.
 */
export function useCurrentUser() {
  return useQuery({
    queryKey: MYPAGE_QUERY_KEYS.profileUser,
    queryFn: async ({ signal }) => {
      const result = await fetchCurrentUser(signal);
      if (result.isLinked && result.user) {
        useAuthStore.getState().updateUser(result.user);
      }
      return result;
    },
    staleTime: 30_000,
  });
}

/**
 * Loads XP, level, next-level thresholds, and coin balance (`GET /api/profile_summary.php`).
 */
export function useProfileSummary(enabled = true) {
  return useQuery({
    queryKey: MYPAGE_QUERY_KEYS.profileSummary,
    queryFn: ({ signal }) => fetchProfileSummary(signal),
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/**
 * Checks whether the current user is in the server-side spot-admin allowlist
 * (`GET /api/admin/check.php`). Non-admin users receive 404 -> `false` silently.
 *
 * Automatically disabled in store builds (`Updates.channel === 'production'`)
 * where the spot-admin entry point is hidden.
 */
export function useSpotAdminCheck(enabled = true) {
  return useQuery({
    queryKey: MYPAGE_QUERY_KEYS.adminCheck,
    queryFn: ({ signal }) => checkSpotAdmin(signal),
    enabled: enabled && !isStoreBuild(),
    staleTime: 60_000,
    retry: false,
  });
}

/**
 * Loads server-aggregated cumulative-clear achievements (`GET /api/achievements.php`).
 */
export function useAchievements(enabled = true) {
  return useQuery({
    queryKey: MYPAGE_QUERY_KEYS.achievements,
    queryFn: ({ signal }) => fetchAchievements(signal),
    enabled,
    staleTime: 0,
    refetchOnMount: 'always',
  });
}

/**
 * Updates the user's display name (`POST /api/update_profile.php`) and syncs auth store + cache.
 */
export function useUpdateProfileName() {
  const queryClient = useQueryClient();

  return useMutation<UpdateProfileOutcome, Error, string>({
    mutationFn: (rawName: string) => updateProfileName(rawName),
    onSuccess: async (outcome) => {
      if (!outcome.ok || !outcome.name) {
        return;
      }

      const currentStoreUser = useAuthStore.getState().user;
      if (currentStoreUser) {
        useAuthStore.getState().updateUser({
          ...currentStoreUser,
          name: outcome.name,
        });
      }

      queryClient.setQueryData<CurrentUserResult>(MYPAGE_QUERY_KEYS.profileUser, (prev) => {
        if (!prev || !prev.user) {
          return prev;
        }
        return {
          ...prev,
          user: {
            ...prev.user,
            name: outcome.name as string,
          },
        };
      });

      await queryClient.invalidateQueries({ queryKey: MYPAGE_QUERY_KEYS.profileUser });
    },
  });
}

/**
 * Permanently deletes the current user's account (`POST /api/delete_account.php`).
 * On server `status === 'ok'`, clears local session token and query cache so the app
 * returns to the login screen.
 */
export function useDeleteAccount() {
  return useMutation<DeleteAccountOutcome, Error, string>({
    mutationFn: (confirmText: string) => deleteAccount(confirmText),
    onSuccess: async (outcome) => {
      if (outcome.ok) {
        await useAuthStore.getState().clearSession();
      }
    },
  });
}
