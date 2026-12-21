import { useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { LanguageSelector } from '@/components/i18n/LanguageSelector';
import { SettingsButton } from '@/components/settings/SettingsButton';
import { AccountDeletionSection } from '@/components/mypage/AccountDeletionSection';
import { AchievementsSectionCard } from '@/components/mypage/AchievementsSectionCard';
import { NationalSummaryCard } from '@/components/mypage/NationalSummaryCard';
import { PrefectureProgressCard } from '@/components/mypage/PrefectureProgressCard';
import { ProfileHeaderCard } from '@/components/mypage/ProfileHeaderCard';
import { MaxContentWidth } from '@/constants/theme';
import { useAvatarState } from '@/hooks/use-avatar';
import {
  MYPAGE_QUERY_KEYS,
  useCurrentUser,
  useDeleteAccount,
  useMypageProgressSummary,
  useProfileSummary,
  useSpotAdminCheck,
  useUpdateProfileName,
} from '@/hooks/use-mypage';
import { useI18n } from '@/i18n';
import { signInWithGoogle } from '@/lib/auth';
import { getPrivacyUrl, getSpotAdminUrl, getTermsUrl } from '@/lib/mypage-api';
import { useAuthStore } from '@/stores/auth-store';

/**
 * My Page screen reproducing Web `html/mypage.html`, `html/script/mypage/script.js`,
 * and `html/css/mypage/style.css` (slice 2b):
 * - Profile header card: user photo/name/email/link badge, inline display-name edit
 *   (`POST /api/update_profile.php`), allowlist-gated Spot Admin link (`GET /api/admin/check.php`),
 *   Switch Account, Logout, and layered 2D avatar + Level/XP/Coins block
 *   (`GET /api/profile_summary.php` + slice-2a `GET /api/avatar/state.php`).
 * - National progress summary card (`GET /api/mypage_progress.php?mode=summary` — session cookie only).
 * - Cumulative-clear achievements card (8 tiers from `html/api/lib/progress.php`).
 * - Region-grouped prefecture progress card with lazy-loaded spot cards
 *   (`GET /api/mypage_progress.php?mode=detail&prefecture=...` — session cookie only).
 * - Account deletion flow with mandatory 「削除」 confirmation (`POST /api/delete_account.php`).
 * - Terms of Service & Privacy Policy footer links.
 */
export default function MyPageScreen() {
  const isDark = useColorScheme() === 'dark';
  const queryClient = useQueryClient();
  const navigation = useNavigation();
  const { t } = useI18n();

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <LanguageSelector compact />
          <SettingsButton />
        </View>
      ),
    });
  }, [navigation]);

  const storeUser = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);

  const currentUserQuery = useCurrentUser();
  const isLinked = currentUserQuery.data
    ? currentUserQuery.data.isLinked
    : Boolean(storeUser?.id);
  const resolvedUser = currentUserQuery.data
    ? currentUserQuery.data.user
    : storeUser;

  const profileSummaryQuery = useProfileSummary(isLinked);
  const avatarStateQuery = useAvatarState(isLinked);
  const adminCheckQuery = useSpotAdminCheck(isLinked);
  const progressSummaryQuery = useMypageProgressSummary(isLinked);

  const updateNameMutation = useUpdateProfileName();
  const deleteAccountMutation = useDeleteAccount();

  const [openPrefectures, setOpenPrefectures] = useState<Set<string>>(() => new Set());
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);

  const hasFocusedOnceRef = useRef(false);

  const refetchCurrentUser = currentUserQuery.refetch;
  const refetchProfileSummary = profileSummaryQuery.refetch;
  const refetchAvatarState = avatarStateQuery.refetch;
  const refetchProgressSummary = progressSummaryQuery.refetch;
  const refetchAdminCheck = adminCheckQuery.refetch;

  const refetchAll = useCallback(async () => {
    const tasks: Promise<unknown>[] = [refetchCurrentUser()];
    if (isLinked) {
      tasks.push(
        refetchProfileSummary(),
        refetchAvatarState(),
        refetchProgressSummary(),
        refetchAdminCheck(),
        queryClient.invalidateQueries({ queryKey: MYPAGE_QUERY_KEYS.progressAll })
      );
    }
    await Promise.all(tasks);
  }, [
    isLinked,
    queryClient,
    refetchAdminCheck,
    refetchAvatarState,
    refetchCurrentUser,
    refetchProfileSummary,
    refetchProgressSummary,
  ]);

  // Refetch on returning to the My Page tab so quiz clears (1c) and avatar edits (2a)
  // are reflected immediately.
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      void refetchAll();
    }, [refetchAll])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refetchAll();
      }
    });
    return () => subscription.remove();
  }, [refetchAll]);

  const handlePullRefresh = useCallback(async () => {
    setIsManualRefreshing(true);
    try {
      await refetchAll();
    } finally {
      setIsManualRefreshing(false);
    }
  }, [refetchAll]);

  const handleTogglePrefecture = useCallback((prefName: string) => {
    if (!prefName) return;
    setOpenPrefectures((prev) => {
      const next = new Set(prev);
      if (next.has(prefName)) {
        next.delete(prefName);
      } else {
        next.add(prefName);
      }
      return next;
    });
  }, []);

  const handleSaveDisplayName = useCallback(
    async (rawName: string) => {
      return await updateNameMutation.mutateAsync(rawName);
    },
    [updateNameMutation]
  );

  const handleOpenSpotAdmin = useCallback(async () => {
    try {
      const url = getSpotAdminUrl();
      await Linking.openURL(url);
    } catch {
      Alert.alert(t('common.error'), t('mypage.spotAdminOpenFailed'));
    }
  }, [t]);

  const handleOpenLegalUrl = useCallback(async (url: string, label: string) => {
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      try {
        await Linking.openURL(url);
      } catch {
        Alert.alert(t('common.error'), t('common.openLinkFailed', { label }));
      }
    }
  }, [t]);

  const handleSwitchAccount = useCallback(async () => {
    if (isSwitchingAccount || isLoggingOut) return;
    setIsSwitchingAccount(true);
    try {
      const result = await signInWithGoogle();
      if (result.ok) {
        setOpenPrefectures(new Set());
        await refetchAll();
      } else if (result.reason !== 'cancelled') {
        Alert.alert(t('mypage.switchAccount'), result.message);
      }
    } finally {
      setIsSwitchingAccount(false);
    }
  }, [isLoggingOut, isSwitchingAccount, refetchAll, t]);

  const executeLogout = useCallback(async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await logout();
    } finally {
      setIsLoggingOut(false);
    }
  }, [isLoggingOut, logout]);

  const handleLogoutPress = useCallback(() => {
    if (isLoggingOut || isSwitchingAccount) return;
    Alert.alert(
      t('mypage.logout'),
      t('mypage.logoutConfirm'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('mypage.logout'),
          style: 'destructive',
          onPress: () => void executeLogout(),
        },
      ]
    );
  }, [executeLogout, isLoggingOut, isSwitchingAccount, t]);

  const handleConfirmDeleteAccount = useCallback(
    async (confirmText: string) => {
      const outcome = await deleteAccountMutation.mutateAsync(confirmText);
      if (outcome.ok) {
        Alert.alert(t('mypage.deleteSuccessTitle'), t('mypage.deleteSuccessBody'));
      }
      return outcome;
    },
    [deleteAccountMutation, t]
  );

  const handleOpenAvatarTab = useCallback(() => {
    router.navigate('/(tabs)/avatar');
  }, []);

  const palette = useMemo(
    () => ({
      pageBg: isDark ? '#0F172A' : '#F8F9FF',
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      secondary: isDark ? '#3B82F6' : '#0051D5',
      spinnerColor: isDark ? '#22C55E' : '#15803D',
      footerDot: isDark ? '#475569' : '#C6C6CF',
      footerLink: isDark ? '#60A5FA' : '#0051D5',
    }),
    [isDark]
  );

  const isInitialLoading =
    currentUserQuery.isLoading && !currentUserQuery.data && !storeUser;

  const progressSummary = progressSummaryQuery.data ?? null;
  const nationalSummary = progressSummary?.national ?? null;
  const prefectures = progressSummary?.prefectures ?? [];

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={[styles.scrollView, { backgroundColor: palette.pageBg }]}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isManualRefreshing}
            onRefresh={() => void handlePullRefresh()}
            tintColor={palette.secondary}
          />
        }
      >
        <View style={styles.innerContainer}>
          {isInitialLoading ? (
            <View
              accessibilityRole="progressbar"
              accessibilityLabel={t('common.loadingA11y')}
              style={[
                styles.loadingCard,
                {
                  backgroundColor: palette.cardBg,
                  borderColor: palette.cardBorder,
                },
              ]}
            >
              <ActivityIndicator size="large" color={palette.spinnerColor} />
              <Text style={[styles.loadingText, { color: palette.textSub }]}>
                {t('common.loading')}
              </Text>
            </View>
          ) : (
            <>
              <ProfileHeaderCard
                user={resolvedUser}
                isLinked={isLinked}
                isLoadingUser={currentUserQuery.isLoading}
                profileSummary={profileSummaryQuery.data}
                profileSummaryError={
                  profileSummaryQuery.isError && !profileSummaryQuery.data
                }
                onRetryProfileSummary={() => void refetchProfileSummary()}
                avatarState={avatarStateQuery.data}
                isSpotAdmin={isLinked && adminCheckQuery.data === true}
                isSwitchingAccount={isSwitchingAccount}
                isLoggingOut={isLoggingOut}
                isSavingName={updateNameMutation.isPending}
                onSaveDisplayName={handleSaveDisplayName}
                onOpenSpotAdmin={() => void handleOpenSpotAdmin()}
                onSwitchAccount={() => void handleSwitchAccount()}
                onLogout={handleLogoutPress}
                onOpenAvatarTab={handleOpenAvatarTab}
              />

              {isLinked ? (
                <>
                  <NationalSummaryCard
                    national={nationalSummary}
                    hasPrefectures={prefectures.length > 0}
                    isLoading={progressSummaryQuery.isLoading}
                    isError={progressSummaryQuery.isError}
                    onRetry={() => void refetchProgressSummary()}
                  />

                  {nationalSummary ? (
                    <AchievementsSectionCard
                      clearedSpots={Number(nationalSummary.earned_spots || 0)}
                    />
                  ) : null}

                  <PrefectureProgressCard
                    prefectures={prefectures}
                    openPrefectures={openPrefectures}
                    onTogglePrefecture={handleTogglePrefecture}
                  />

                  <AccountDeletionSection
                    visible={isLinked}
                    isDeleting={deleteAccountMutation.isPending}
                    onConfirmDelete={handleConfirmDeleteAccount}
                  />
                </>
              ) : (
                <View
                  style={[
                    styles.guestCard,
                    {
                      backgroundColor: palette.cardBg,
                      borderColor: palette.cardBorder,
                    },
                  ]}
                >
                  <Text style={[styles.guestTitle, { color: palette.textMain }]}>
                    {t('common.loginRequired')}
                  </Text>
                  <Text style={[styles.guestSubtitle, { color: palette.textSub }]}>
                    {t('mypage.guestSubtitle')}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('common.reload')}
                    onPress={() => void refetchAll()}
                    style={({ pressed }) => [
                      styles.retryButton,
                      { backgroundColor: palette.secondary },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.retryButtonText}>{t('common.reload')}</Text>
                  </Pressable>
                </View>
              )}

              {/* Legal footer links (matching Web html/mypage.html lines 162-166) */}
              <View style={styles.footer}>
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={t('common.terms')}
                  onPress={() => void handleOpenLegalUrl(getTermsUrl(), t('common.terms'))}
                  hitSlop={8}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <Text style={[styles.footerLink, { color: palette.footerLink }]}>
                    {t('common.terms')}
                  </Text>
                </Pressable>

                <View style={[styles.footerDot, { backgroundColor: palette.footerDot }]} />

                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={t('common.privacy')}
                  onPress={() =>
                    void handleOpenLegalUrl(getPrivacyUrl(), t('common.privacy'))
                  }
                  hitSlop={8}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <Text style={[styles.footerLink, { color: palette.footerLink }]}>
                    {t('common.privacy')}
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 36,
    alignItems: 'center',
  },
  innerContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 16,
  },
  loadingCard: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '500',
  },
  guestCard: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 28,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 10,
  },
  guestTitle: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  guestSubtitle: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: 4,
    minHeight: 38,
    paddingVertical: 6,
    paddingHorizontal: 18,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  footer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingVertical: 12,
  },
  footerLink: {
    fontSize: 13,
    fontWeight: '500',
  },
  footerDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  pressed: {
    opacity: 0.75,
  },
});
