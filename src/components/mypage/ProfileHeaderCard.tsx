import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { SymbolView } from 'expo-symbols';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { AvatarCompositeView } from '@/components/avatar/AvatarCompositeView';
import { useI18n } from '@/i18n';
import { AVATAR_BASE_FRONT_PATH, resolveAvatarAssetUrl } from '@/lib/avatar-api';
import { DISPLAY_NAME_MAX_LENGTH, validateDisplayName } from '@/lib/mypage-api';
import type { AuthUser } from '@/types/auth';
import type { AvatarCompositeLayer, AvatarStateData } from '@/types/avatar';
import type { ProfileSummaryData } from '@/types/mypage';

export interface ProfileHeaderCardProps {
  user: AuthUser | null;
  isLinked: boolean;
  isLoadingUser: boolean;
  profileSummary: ProfileSummaryData | undefined;
  profileSummaryError: boolean;
  onRetryProfileSummary: () => void;
  avatarState: AvatarStateData | undefined;
  isSpotAdmin: boolean;
  isSwitchingAccount: boolean;
  isLoggingOut: boolean;
  isSavingName: boolean;
  onSaveDisplayName: (rawName: string) => Promise<{ ok: boolean; errorMessage?: string }>;
  onOpenSpotAdmin: () => void;
  onSwitchAccount: () => void;
  onLogout: () => void;
  onOpenAvatarTab: () => void;
  onOpenRanking: () => void;
}

const RANKING_GRADIENT_COLORS = ['#0F766E', '#059669'] as const;

interface FeedbackState {
  message: string;
  isError: boolean;
}

function buildFrontAvatarLayers(frontPaths?: readonly string[]): AvatarCompositeLayer[] {
  const sourcePaths =
    Array.isArray(frontPaths) && frontPaths.length > 0 ? frontPaths : [AVATAR_BASE_FRONT_PATH];

  const layers: AvatarCompositeLayer[] = [];
  sourcePaths.forEach((path, index) => {
    const uri = resolveAvatarAssetUrl(path);
    if (uri) {
      layers.push({ key: `layer-${index}`, uri });
    }
  });
  return layers;
}

/**
 * Reproduces Web `html/mypage.html` `#profileCard` and `html/script/mypage/script.js`
 * (`updateCurrentUserUI`, `initProfileNameEditor`, `initSpotAdminLink`, `loadProfileProgress`):
 * - Profile avatar photo (or default person silhouette) + Google badge
 * - Display name + inline editor (`POST /api/update_profile.php`, max 50 chars)
 * - Email + account link status badge
 * - Account action buttons: Spot Admin (allowlisted only), Switch Account, Logout
 * - Progress block: layered 2D avatar thumbnail (from slice-2a `avatar/state.php`),
 *   level badge, coin balance pill, XP progress bar + next-level XP text, Avatar CTA
 */
export const ProfileHeaderCard = memo(function ProfileHeaderCard({
  user,
  isLinked,
  isLoadingUser,
  profileSummary,
  profileSummaryError,
  onRetryProfileSummary,
  avatarState,
  isSpotAdmin,
  isSwitchingAccount,
  isLoggingOut,
  isSavingName,
  onSaveDisplayName,
  onOpenSpotAdmin,
  onSwitchAccount,
  onLogout,
  onOpenAvatarTab,
  onOpenRanking,
}: ProfileHeaderCardProps) {
  const isDark = useColorScheme() === 'dark';
  const { t, localeTag } = useI18n();

  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [nameFeedback, setNameFeedback] = useState<FeedbackState | null>(null);
  const [photoLoadFailed, setPhotoLoadFailed] = useState(false);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const photoUrl = useMemo(() => {
    const raw = user?.picture?.trim() ?? '';
    return raw.length > 0 ? raw : null;
  }, [user?.picture]);

  useEffect(() => {
    setPhotoLoadFailed(false);
  }, [photoUrl]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isLinked) {
      setIsEditingName(false);
      setNameFeedback(null);
    }
  }, [isLinked]);

  const palette = useMemo(
    () => ({
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      borderLight: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      surfaceLow: isDark ? '#0F172A' : '#EFF4FF',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      secondary: isDark ? '#3B82F6' : '#0051D5',
      buttonBg: isDark ? '#0F172A' : '#FFFFFF',
      buttonBorder: isDark ? '#475569' : '#CBD5E1',
      inputBg: isDark ? '#0F172A' : '#FFFFFF',
      linkedBg: isDark ? '#064E3B' : '#ECFDF5',
      linkedText: isDark ? '#6EE7B7' : '#059669',
      logoutBorder: isDark ? '#991B1B' : '#FCA5A5',
      logoutText: isDark ? '#F87171' : '#DC2626',
      coinsBg: isDark ? '#451A03' : '#FEF3C7',
      coinsBorder: isDark ? '#B45309' : '#FDE68A',
      coinsText: isDark ? '#FDE68A' : '#92400E',
      xpTrackBg: isDark ? '#334155' : '#E2E8F0',
      xpFillBg: isDark ? '#3B82F6' : '#0051D5',
      avatarCtaBg: isDark ? '#059669' : '#0F766E',
      successText: isDark ? '#34D399' : '#059669',
      errorText: isDark ? '#F87171' : '#DC2626',
      errorBg: isDark ? '#450A0A' : '#FEF2F2',
      errorBorder: isDark ? '#7F1D1D' : '#FCA5A5',
      googleBadgeBg: isDark ? '#1E293B' : '#FFFFFF',
    }),
    [isDark]
  );

  const frontAvatarLayers = useMemo(
    () => buildFrontAvatarLayers(avatarState?.layers.front),
    [avatarState?.layers.front]
  );

  const displayName = isLoadingUser && !user
    ? t('common.loadingEllipsis')
    : isLinked && user
      ? user.name || t('mypage.nameUnset')
      : t('mypage.guestUser');

  const displayEmail = isLinked && user
    ? user.email || ''
    : isLoadingUser
      ? ''
      : t('mypage.notLinked');

  const linkStatusText = isLoadingUser && !user
    ? t('common.loadingEllipsis')
    : isLinked
      ? t('mypage.googleLinked')
      : t('mypage.notLinked');

  const clearFeedbackTimer = () => {
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  };

  const showNameFeedback = (message: string, isError: boolean) => {
    clearFeedbackTimer();
    setNameFeedback({ message, isError });
    if (!isError) {
      feedbackTimerRef.current = setTimeout(() => {
        setNameFeedback(null);
      }, 3000);
    }
  };

  const handleOpenEditName = () => {
    clearFeedbackTimer();
    setNameFeedback(null);
    setDraftName((user?.name ?? '').trim());
    setIsEditingName(true);
  };

  const handleCancelEditName = () => {
    clearFeedbackTimer();
    setNameFeedback(null);
    setIsEditingName(false);
  };

  const handleSubmitDisplayName = async () => {
    if (isSavingName) return;

    const validation = validateDisplayName(draftName);
    if (!validation.valid) {
      showNameFeedback(validation.errorMessage ?? t('mypage.nameFailErr'), true);
      return;
    }

    clearFeedbackTimer();
    setNameFeedback(null);
    const outcome = await onSaveDisplayName(draftName);
    if (!outcome.ok) {
      showNameFeedback(outcome.errorMessage ?? t('mypage.nameFailErr'), true);
      return;
    }

    setIsEditingName(false);
    showNameFeedback(t('mypage.nameUpdated'), false);
  };

  const resolvedLevel = profileSummary?.loggedIn
    ? profileSummary.level
    : avatarState?.loggedIn
      ? avatarState.level
      : 1;

  const xpText = useMemo(() => {
    if (!profileSummary || !profileSummary.loggedIn) {
      return '0 XP';
    }
    const formattedTotal = profileSummary.xpTotal.toLocaleString(localeTag);
    if (profileSummary.nextLevelXp === null) {
      return t('mypage.xpMaxLevel', { total: formattedTotal });
    }
    const remaining = Math.max(0, profileSummary.xpToNext ?? 0).toLocaleString(localeTag);
    return t('mypage.xpToNext', { total: formattedTotal, remaining });
  }, [localeTag, profileSummary, t]);

  const progressBarPercent = profileSummary?.loggedIn ? profileSummary.xpProgressPercent : 0;
  const showProgressBlock = isLinked && Boolean(profileSummary?.loggedIn);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.cardBg,
          borderColor: palette.cardBorder,
        },
      ]}
    >
      {/* Top row: Avatar photo + user name/email/status */}
      <View style={styles.profileTop}>
        <View style={[styles.avatarWrapper, { backgroundColor: palette.surfaceLow }]}>
          {photoUrl && !photoLoadFailed ? (
            <Image
              source={{ uri: photoUrl }}
              style={styles.profilePhoto}
              contentFit="cover"
              cachePolicy="memory-disk"
              onError={() => setPhotoLoadFailed(true)}
              accessibilityLabel={t('mypage.profilePhotoA11y')}
            />
          ) : (
            <SymbolView
              name={{ ios: 'person.fill', android: 'person', web: 'person' }}
              tintColor={isDark ? '#CBD5E1' : '#081534'}
              size={32}
            />
          )}
          <View style={[styles.googleBadge, { backgroundColor: palette.googleBadgeBg }]}>
            <Text style={styles.googleBadgeText}>G</Text>
          </View>
        </View>

        <View style={styles.userInfo}>
          <View style={styles.userNameRow}>
            <Text style={[styles.userName, { color: palette.textMain }]} numberOfLines={1}>
              {displayName}
            </Text>
            {isLinked && !isEditingName ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('mypage.editNameBtn')}
                onPress={handleOpenEditName}
                style={({ pressed }) => [
                  styles.editNameBtn,
                  {
                    backgroundColor: palette.buttonBg,
                    borderColor: palette.buttonBorder,
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.editNameBtnText, { color: palette.textMain }]}>
                  {t('mypage.editNameBtn')}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {isLinked && isEditingName ? (
            <View style={styles.editNameForm}>
              <TextInput
                value={draftName}
                onChangeText={setDraftName}
                maxLength={DISPLAY_NAME_MAX_LENGTH}
                placeholder={t('mypage.editNamePlaceholder')}
                placeholderTextColor={palette.textSub}
                editable={!isSavingName}
                returnKeyType="done"
                onSubmitEditing={() => void handleSubmitDisplayName()}
                accessibilityLabel={t('mypage.editNameA11y')}
                style={[
                  styles.editNameInput,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.buttonBorder,
                    color: palette.textMain,
                  },
                ]}
              />
              <View style={styles.editNameActions}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={isSavingName ? t('common.savingA11y') : t('common.save')}
                  accessibilityState={{ disabled: isSavingName, busy: isSavingName }}
                  disabled={isSavingName}
                  onPress={() => void handleSubmitDisplayName()}
                  style={({ pressed }) => [
                    styles.saveNameBtn,
                    { backgroundColor: palette.secondary },
                    isSavingName && styles.disabled,
                    pressed && !isSavingName && styles.pressed,
                  ]}
                >
                  <Text style={styles.saveNameBtnText}>
                    {isSavingName ? t('common.saving') : t('common.save')}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.cancel')}
                  disabled={isSavingName}
                  onPress={handleCancelEditName}
                  style={({ pressed }) => [
                    styles.cancelNameBtn,
                    {
                      backgroundColor: palette.buttonBg,
                      borderColor: palette.buttonBorder,
                    },
                    pressed && !isSavingName && styles.pressed,
                  ]}
                >
                  <Text style={[styles.cancelNameBtnText, { color: palette.textSub }]}>
                    {t('common.cancel')}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {nameFeedback ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[
                styles.feedbackText,
                { color: nameFeedback.isError ? palette.errorText : palette.successText },
              ]}
            >
              {nameFeedback.message}
            </Text>
          ) : null}

          {displayEmail.length > 0 ? (
            <Text style={[styles.userEmail, { color: palette.textSub }]} numberOfLines={1}>
              {displayEmail}
            </Text>
          ) : null}

          <View
            style={[
              styles.linkStatusBadge,
              {
                backgroundColor: isLinked ? palette.linkedBg : palette.surfaceLow,
              },
            ]}
          >
            <Text
              style={[
                styles.linkStatusText,
                { color: isLinked ? palette.linkedText : palette.textSub },
              ]}
            >
              {linkStatusText}
            </Text>
          </View>
        </View>
      </View>

      {/* Account action buttons: Spot Admin (allowlist-only), Switch Account, Logout */}
      <View style={[styles.accountActions, { borderTopColor: palette.borderLight }]}>
        {isSpotAdmin ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={t('mypage.spotAdminA11y')}
            onPress={onOpenSpotAdmin}
            style={({ pressed }) => [
              styles.actionButton,
              {
                backgroundColor: palette.buttonBg,
                borderColor: palette.buttonBorder,
              },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.actionButtonText, { color: palette.textMain }]}>
              {t('mypage.spotAdmin')}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('mypage.switchAccount')}
          accessibilityState={{ disabled: isSwitchingAccount, busy: isSwitchingAccount }}
          disabled={isSwitchingAccount || isLoggingOut}
          onPress={onSwitchAccount}
          style={({ pressed }) => [
            styles.actionButton,
            {
              backgroundColor: palette.buttonBg,
              borderColor: palette.buttonBorder,
            },
            (isSwitchingAccount || isLoggingOut) && styles.disabled,
            pressed && !isSwitchingAccount && !isLoggingOut && styles.pressed,
          ]}
        >
          {isSwitchingAccount ? (
            <ActivityIndicator size="small" color={palette.secondary} />
          ) : (
            <Text style={[styles.actionButtonText, { color: palette.textMain }]}>
              {t('mypage.switchAccount')}
            </Text>
          )}
        </Pressable>

        {isLinked ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mypage.logout')}
            accessibilityState={{ disabled: isLoggingOut, busy: isLoggingOut }}
            disabled={isLoggingOut || isSwitchingAccount}
            onPress={onLogout}
            style={({ pressed }) => [
              styles.actionButton,
              {
                backgroundColor: palette.buttonBg,
                borderColor: palette.logoutBorder,
              },
              (isLoggingOut || isSwitchingAccount) && styles.disabled,
              pressed && !isLoggingOut && !isSwitchingAccount && styles.pressed,
            ]}
          >
            {isLoggingOut ? (
              <ActivityIndicator size="small" color={palette.logoutText} />
            ) : (
              <Text style={[styles.actionButtonText, { color: palette.logoutText }]}>
                {t('mypage.logout')}
              </Text>
            )}
          </Pressable>
        ) : null}
      </View>

      {/* Game progress block: layered avatar preview + Level/Coins/XP bar + Avatar CTA */}
      {showProgressBlock && profileSummary ? (
        <View style={[styles.progressBlock, { borderTopColor: palette.borderLight }]}>
          <View style={styles.progressRow}>
            <View
              style={[
                styles.gameAvatarThumbWrap,
                {
                  borderColor: palette.secondary,
                  backgroundColor: isDark ? '#E2E8F0' : '#EFF4FF',
                },
              ]}
            >
              <AvatarCompositeView
                layers={frontAvatarLayers}
                accessibilityLabel={t('mypage.currentAvatarA11y')}
              />
            </View>

            <View style={styles.progressDetails}>
              <View style={styles.progressTop}>
                <View style={[styles.levelBadge, { backgroundColor: palette.secondary }]}>
                  <Text style={styles.levelBadgeText}>Lv {resolvedLevel}</Text>
                </View>

                <View
                  style={[
                    styles.coinsPill,
                    {
                      backgroundColor: palette.coinsBg,
                      borderColor: palette.coinsBorder,
                    },
                  ]}
                >
                  <Text style={[styles.coinsPillText, { color: palette.coinsText }]}>
                    {t('mypage.coinsPill', {
                      coins: profileSummary.coinBalance.toLocaleString(localeTag),
                    })}
                  </Text>
                </View>
              </View>

              <View
                accessibilityRole="progressbar"
                accessibilityValue={{
                  min: 0,
                  max: 100,
                  now: Math.round(progressBarPercent),
                }}
                style={[styles.xpBarTrack, { backgroundColor: palette.xpTrackBg }]}
              >
                <View
                  style={[
                    styles.xpBarFill,
                    {
                      width: `${progressBarPercent.toFixed(1)}%`,
                      backgroundColor: palette.xpFillBg,
                    },
                  ]}
                />
              </View>

              <Text style={[styles.xpText, { color: palette.textSub }]}>{xpText}</Text>
            </View>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mypage.dressAvatarCta')}
            onPress={onOpenAvatarTab}
            style={({ pressed }) => [
              styles.avatarCtaButton,
              { backgroundColor: palette.avatarCtaBg },
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.avatarCtaText}>{t('mypage.dressAvatarCta')}</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mypage.rankingCta')}
            onPress={onOpenRanking}
            style={({ pressed }) => [
              styles.rankingCtaWrapper,
              pressed && styles.rankingCtaPressed,
            ]}
          >
            <LinearGradient
              colors={RANKING_GRADIENT_COLORS}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.rankingCtaGradient}
            >
              <Text style={styles.rankingCtaText}>{t('mypage.rankingCta')}</Text>
            </LinearGradient>
          </Pressable>
        </View>
      ) : isLinked && profileSummaryError ? (
        <View
          style={[
            styles.progressErrorBox,
            {
              backgroundColor: palette.errorBg,
              borderColor: palette.errorBorder,
            },
          ]}
        >
          <Text style={[styles.progressErrorText, { color: palette.errorText }]}>
            {t('mypage.profileProgressError')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mypage.retryProgressA11y')}
            onPress={onRetryProfileSummary}
            style={({ pressed }) => [
              styles.retrySmallBtn,
              { backgroundColor: palette.secondary },
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.retrySmallBtnText}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 14,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  profileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarWrapper: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  profilePhoto: {
    width: 64,
    height: 64,
    borderRadius: 32,
  },
  googleBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 2,
  },
  googleBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#4285F4',
  },
  userInfo: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  userNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  userName: {
    fontSize: 20,
    fontWeight: '700',
    flexShrink: 1,
  },
  editNameBtn: {
    minHeight: 28,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editNameBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  editNameForm: {
    marginTop: 4,
    gap: 8,
  },
  editNameInput: {
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
  },
  editNameActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  saveNameBtn: {
    minHeight: 34,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveNameBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  cancelNameBtn: {
    minHeight: 34,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelNameBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  userEmail: {
    fontSize: 13,
  },
  linkStatusBadge: {
    alignSelf: 'flex-start',
    marginTop: 2,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  linkStatusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  accountActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  actionButton: {
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  progressBlock: {
    paddingTop: 14,
    borderTopWidth: 1,
    gap: 14,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  gameAvatarThumbWrap: {
    width: 54,
    height: 72,
    borderRadius: 12,
    borderWidth: 2,
    overflow: 'hidden',
    flexShrink: 0,
  },
  progressDetails: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  progressTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  levelBadge: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
  },
  levelBadgeText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  coinsPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  coinsPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  xpBarTrack: {
    width: '100%',
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
  },
  xpBarFill: {
    height: '100%',
    borderRadius: 999,
  },
  xpText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  avatarCtaButton: {
    minHeight: 44,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    elevation: 2,
  },
  avatarCtaText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  rankingCtaWrapper: {
    width: '100%',
    borderRadius: 12,
    shadowColor: '#059669',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 3,
  },
  rankingCtaPressed: {
    opacity: 0.92,
    transform: [{ scale: 0.99 }],
  },
  rankingCtaGradient: {
    width: '100%',
    minHeight: 44,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  rankingCtaText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  progressErrorBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  progressErrorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  retrySmallBtn: {
    minHeight: 32,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retrySmallBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.6,
  },
});
