import { useCallback, useEffect, useMemo, useState } from 'react';

import { useProfileSummary } from '@/hooks/use-mypage';
import type { UserBadgesResult } from '@/lib/map-api';
import {
  loadDismissedWelcomeUserIds,
  persistDismissedWelcomeUserId,
  shouldShowWelcomeGuide,
} from '@/lib/welcome-guide';
import { useAuthStore } from '@/stores/auth-store';

export interface UseWelcomeGuideParams {
  userBadges: UserBadgesResult | undefined;
  hasLoadedBadges: boolean;
}

export interface UseWelcomeGuideResult {
  visible: boolean;
  dismiss: () => void;
}

/**
 * Evaluates conservative new-user state from existing progress APIs (`get_user_badges.php`
 * and `profile_summary.php`) and manages per-user dismissal persistence on the device.
 */
export function useWelcomeGuide({
  userBadges,
  hasLoadedBadges,
}: UseWelcomeGuideParams): UseWelcomeGuideResult {
  const authStatus = useAuthStore((state) => state.status);
  const storeUserId = useAuthStore((state) => state.user?.id ?? null);

  const isSignedIn = authStatus === 'signedIn';
  const profileSummaryQuery = useProfileSummary(isSignedIn);

  const [dismissedLoaded, setDismissedLoaded] = useState(false);
  const [dismissedUserIds, setDismissedUserIds] = useState<ReadonlySet<number>>(() => new Set());

  useEffect(() => {
    let cancelled = false;
    void loadDismissedWelcomeUserIds().then((loaded) => {
      if (!cancelled) {
        setDismissedUserIds(loaded);
        setDismissedLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const resolvedUserId = storeUserId ?? userBadges?.userId ?? null;

  const badgeCount = useMemo(
    () => (userBadges ? Object.keys(userBadges.earnedDateBySpotId).length : 0),
    [userBadges]
  );

  const visible = useMemo(() => {
    if (!isSignedIn) return false;
    const profile = profileSummaryQuery.data;
    return shouldShowWelcomeGuide({
      userId: resolvedUserId,
      dismissedLoaded,
      dismissedUserIds,
      badgesLoaded: hasLoadedBadges && userBadges !== undefined,
      badgesLoggedIn: Boolean(userBadges?.loggedIn),
      badgeCount,
      profileLoaded: profileSummaryQuery.isSuccess && profile !== undefined,
      profileLoggedIn: Boolean(profile?.loggedIn),
      xpTotal: profile?.xpTotal ?? -1,
      level: profile?.level ?? 0,
      coinBalance: profile?.coinBalance ?? -1,
    });
  }, [
    badgeCount,
    dismissedLoaded,
    dismissedUserIds,
    hasLoadedBadges,
    isSignedIn,
    profileSummaryQuery.data,
    profileSummaryQuery.isSuccess,
    resolvedUserId,
    userBadges,
  ]);

  const dismiss = useCallback(() => {
    if (resolvedUserId === null) return;
    setDismissedUserIds((prev) => {
      const optimistic = new Set(prev);
      optimistic.add(resolvedUserId);
      return optimistic;
    });
    void persistDismissedWelcomeUserId(resolvedUserId, dismissedUserIds);
  }, [dismissedUserIds, resolvedUserId]);

  return { visible, dismiss };
}
