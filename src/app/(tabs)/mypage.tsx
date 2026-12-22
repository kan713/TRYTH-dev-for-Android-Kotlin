import { useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import * as Updates from 'expo-updates';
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
  Switch,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { LanguageSelector } from '@/components/i18n/LanguageSelector';
import { SettingsButton } from '@/components/settings/SettingsButton';
import { AccountDeletionSection } from '@/components/mypage/AccountDeletionSection';
import { AchievementsSectionCard } from '@/components/mypage/AchievementsSectionCard';
import { BonusSectionCard } from '@/components/mypage/BonusSectionCard';
import { DebugModeSection } from '@/components/mypage/DebugModeSection';
import { FootprintStepsCard } from '@/components/mypage/FootprintStepsCard';
import { ProfileHeaderCard } from '@/components/mypage/ProfileHeaderCard';
import { MaxContentWidth } from '@/constants/theme';
import { useAvatarState } from '@/hooks/use-avatar';
import { DEBUG_QUERY_KEYS } from '@/hooks/use-debug';
import {
  useAchievements,
  useCurrentUser,
  useDeleteAccount,
  useProfileSummary,
  useSpotAdminCheck,
  useUpdateProfileName,
} from '@/hooks/use-mypage';
import { useFootprints } from '@/hooks/use-footprints';
import { useSteps } from '@/hooks/use-steps';
import { useI18n } from '@/i18n';
import { signInWithGoogle } from '@/lib/auth';
import { isStoreBuild } from '@/lib/build-channel';
import { getPrivacyUrl, getSpotAdminUrl, getTermsUrl } from '@/lib/mypage-api';
import {
  disableNotifications,
  enableNotifications,
  isPushOptIn,
  unregisterCurrentDeviceToken,
} from '@/lib/notifications';
import { fetchAnnouncements } from '@/lib/notifications-api';
import { useAuthStore } from '@/stores/auth-store';

function formatOtaDiagnostics(): string {
  const channel =
    typeof Updates.channel === 'string' && Updates.channel.length > 0
      ? Updates.channel
      : '—';
  const runtimeVersion =
    typeof Updates.runtimeVersion === 'string' && Updates.runtimeVersion.length > 0
      ? Updates.runtimeVersion
      : '—';

  if (Updates.isEmbeddedLaunch) {
    return `OTA: ${channel} / rt ${runtimeVersion} / embedded`;
  }

  const updateId =
    typeof Updates.updateId === 'string' && Updates.updateId.length > 0
      ? Updates.updateId.slice(0, 8)
      : '—';

  return `OTA: ${channel} / rt ${runtimeVersion} / upd ${updateId} / ota`;
}

/**
 * My Page screen reproducing Web `html/mypage.html`, `html/script/mypage/script.js`,
 * and `html/css/mypage/style.css` (slice 2b):
 * - Profile header card: user photo/name/email/link badge, inline display-name edit
 *   (`POST /api/update_profile.php`), allowlist-gated Spot Admin link (`GET /api/admin/check.php`),
 *   Switch Account, Logout, and layered 2D avatar + Level/XP/Coins block
 *   (`GET /api/profile_summary.php` + slice-2a `GET /api/avatar/state.php`).
 * - Cumulative-clear achievements card (`GET /api/achievements.php` — session cookie only).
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
  const isSignedIn = useAuthStore((state) => state.status === 'signedIn');
  const [unreadCount, setUnreadCount] = useState(0);
  const [pushEnabled, setPushEnabled] = useState<boolean | null>(null);

  useFocusEffect(useCallback(() => {
    let active = true;
    if (isSignedIn) {
      void fetchAnnouncements().then((data) => {
        if (active) setUnreadCount(data.unreadCount);
      }).catch(() => undefined);
      void isPushOptIn().then((enabled) => {
        if (active) setPushEnabled(enabled);
      });
    }
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- upstream develop code; intentional (see V272_README.md)
  }, [isSignedIn, storeUser?.id]));

  async function togglePush(enabled: boolean) {
    setPushEnabled(null);
    try {
      if (enabled) {
        const result = await enableNotifications();
        setPushEnabled(result === 'granted');
        if (result === 'denied') Alert.alert(t('notifications.permissionDenied'));
      } else {
        await disableNotifications();
        setPushEnabled(false);
      }
    } catch {
      setPushEnabled(await isPushOptIn());
      Alert.alert(t('common.error'));
    }
  }

  const currentUserQuery = useCurrentUser();
  const isLinked = currentUserQuery.data
    ? currentUserQuery.data.isLinked
    : Boolean(storeUser?.id);
  const resolvedUser = currentUserQuery.data
    ? currentUserQuery.data.user
    : storeUser;

  const canShowSpotAdmin = !isStoreBuild();

  const profileSummaryQuery = useProfileSummary(isLinked);
  const avatarStateQuery = useAvatarState(isLinked);
  const adminCheckQuery = useSpotAdminCheck(isLinked && canShowSpotAdmin);
  const achievementsQuery = useAchievements(isLinked);
  const steps = useSteps(isLinked);
  const footprints = useFootprints(isLinked);

  const updateNameMutation = useUpdateProfileName();
  const deleteAccountMutation = useDeleteAccount();

  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isSwitchingAccount, setIsSwitchingAccount] = useState(false);

  const hasFocusedOnceRef = useRef(false);

  const refetchCurrentUser = currentUserQuery.refetch;
  const refetchProfileSummary = profileSummaryQuery.refetch;
  const refetchAvatarState = avatarStateQuery.refetch;
  const refetchAchievements = achievementsQuery.refetch;
  const refetchAdminCheck = adminCheckQuery.refetch;
  const refreshSteps = steps.refresh;
  const refreshFootprints = footprints.refresh;

  const refetchAll = useCallback(async () => {
    const tasks: Promise<unknown>[] = [refetchCurrentUser()];
    if (isLinked) {
      tasks.push(
        refetchProfileSummary(),
        refetchAvatarState(),
        refetchAchievements(),
        refreshSteps(),
        refreshFootprints()
      );
      if (canShowSpotAdmin) {
        tasks.push(
          refetchAdminCheck(),
          queryClient.invalidateQueries({ queryKey: DEBUG_QUERY_KEYS.state })
        );
      }
    }
    await Promise.all(tasks);
  }, [
    canShowSpotAdmin,
    isLinked,
    queryClient,
    refetchAchievements,
    refetchAdminCheck,
    refetchAvatarState,
    refetchCurrentUser,
    refetchProfileSummary,
    refreshFootprints,
    refreshSteps,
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
      try {
        await unregisterCurrentDeviceToken();
      } catch {
        // Always continue with logout.
      }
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

  const handleOpenRanking = useCallback(() => {
    router.push('/ranking');
  }, []);

  const handleOpenFootprintMap = useCallback(() => {
    router.push('/footprints');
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
                isSpotAdmin={canShowSpotAdmin && isLinked && adminCheckQuery.data === true}
                isSwitchingAccount={isSwitchingAccount}
                isLoggingOut={isLoggingOut}
                isSavingName={updateNameMutation.isPending}
                onSaveDisplayName={handleSaveDisplayName}
                onOpenSpotAdmin={() => void handleOpenSpotAdmin()}
                onSwitchAccount={() => void handleSwitchAccount()}
                onLogout={handleLogoutPress}
                onOpenAvatarTab={handleOpenAvatarTab}
                onOpenRanking={handleOpenRanking}
              />

              {isLinked ? (
                <>
                  <FootprintStepsCard
                    status={steps.status}
                    todaySteps={steps.todaySteps}
                    weekSteps={steps.weekSteps}
                    isRequestingPermission={steps.isRequestingPermission}
                    onRequestPermission={() => void steps.requestPermission()}
                    footprintSupported={footprints.isSupported}
                    footprintEnabled={footprints.isEnabled}
                    footprintBusy={footprints.isBusy}
                    todayDistanceM={footprints.todayDistanceM}
                    footprintPermissionNote={footprints.permissionNote}
                    showDisclosureModal={footprints.showDisclosureModal}
                    showAlwaysUpgradeModal={footprints.showAlwaysUpgradeModal}
                    onToggleFootprint={(nextValue) => void footprints.onToggleRecording(nextValue)}
                    onConfirmDisclosure={() => void footprints.onConfirmDisclosure()}
                    onCancelDisclosure={footprints.onCancelDisclosure}
                    onConfirmAlwaysUpgrade={() => void footprints.onConfirmAlwaysUpgrade()}
                    onDismissAlwaysUpgrade={footprints.onDismissAlwaysUpgrade}
                    onDeleteFootprintData={() => void footprints.onDeleteAllData()}
                    onOpenFootprintMap={handleOpenFootprintMap}
                  />

                  <AchievementsSectionCard
                    achievements={achievementsQuery.data ?? null}
                    isLoading={achievementsQuery.isLoading}
                    isError={achievementsQuery.isError}
                    onRetry={() => void refetchAchievements()}
                  />

                  <BonusSectionCard bonus={profileSummaryQuery.data?.bonus ?? null} />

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

              <View style={[styles.notificationCard, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push('/announcements')}
                  style={({ pressed }) => [styles.notificationRow, pressed && styles.pressed]}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ color: palette.textMain }}>{t('notifications.title')}</Text>
                    {unreadCount > 0 && <Text style={styles.unreadBadge}>{unreadCount}</Text>}
                  </View>
                  <SymbolView
                    name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                    tintColor={palette.textSub}
                    size={14}
                  />
                </Pressable>
                <View style={[styles.notificationRow, { borderTopWidth: 1, borderColor: palette.cardBorder }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: palette.textMain }}>{t('notifications.settings')}</Text>
                    <Text style={{ color: palette.textSub, fontSize: 12 }}>{t('notifications.settingsDesc')}</Text>
                  </View>
                  <Switch
                    accessibilityLabel={t('notifications.settings')}
                    value={pushEnabled === true}
                    disabled={pushEnabled === null}
                    onValueChange={togglePush}
                  />
                </View>
              </View>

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

              <DebugModeSection isLinked={isLinked} />

              <Text style={[styles.otaDiagnostics, { color: palette.textSub }]}>
                {formatOtaDiagnostics()}
              </Text>
            </>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  notificationCard: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 16 },
  notificationRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, paddingVertical: 14,
  },
  unreadBadge: {
    backgroundColor: '#B91C1C', color: '#FFFFFF', fontWeight: '700',
    borderRadius: 12, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden',
  },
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
  otaDiagnostics: {
    fontSize: 11,
    lineHeight: 15,
    textAlign: 'center',
    marginTop: 4,
  },
  pressed: {
    opacity: 0.75,
  },
});
