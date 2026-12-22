import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LanguageSelector } from '@/components/i18n/LanguageSelector';
import { VersionHistoryModal } from '@/components/lp/VersionHistoryModal';
import { Colors, Spacing } from '@/constants/theme';
import { useLpFeed } from '@/hooks/use-lp-feed';
import { getLanguageOption, useI18n } from '@/i18n';
import { getApiBaseUrl } from '@/lib/api';
import { signInWithApple, signInWithGoogle } from '@/lib/auth';
import { resolveSafeAnnouncementUrl } from '@/lib/lp-api';
import { getPrivacyUrl, getTermsUrl } from '@/lib/mypage-api';
import type { AuthFlowPhase, AuthProvider } from '@/types/auth';
import type { LpReviewEntry, LpUpdateEntry } from '@/types/lp';

const DEFAULT_RATING_BARS = [80, 16, 4, 0, 0] as const;

const PREVIEW_STEP = 220 + 12;
const PREVIEW_IMAGES = [
  ['map.png', 'lp.previewMap'],
  ['quiz.png', 'lp.previewQuiz'],
  ['badge.png', 'lp.previewBadge'],
  ['mypage.png', 'lp.previewMypage'],
  ['abata.png', 'lp.previewAvatar'],
  ['gacha.png', 'lp.previewGacha'],
] as const;

function getDisplayHost(): string {
  try {
    return new URL(getApiBaseUrl()).host;
  } catch {
    return '';
  }
}

function getShareUrl(): string {
  try {
    return `${getApiBaseUrl()}/`;
  } catch {
    return 'https://map-riddle.zyuuuukak1n.dev/';
  }
}

function StarRow({ count, size = 12 }: { count: number; size?: number }) {
  const safeCount = Math.max(1, Math.min(5, Math.round(count)));
  return (
    <View style={styles.starRow}>
      {Array.from({ length: safeCount }).map((_, idx) => (
        <SymbolView
          key={`star-${idx}`}
          name={{ ios: 'star.fill', android: 'star', web: 'star' }}
          tintColor="#E68A00"
          size={size}
        />
      ))}
    </View>
  );
}

/**
 * Login / LP screen reproducing production `html/index.html` and `html/script/lp/app-store.js`:
 * - Top utility bar with `Landmark Collection` + 4-language selector
 * - Optional dynamic announcement banner (`lp-updates.json`)
 * - App Store-style header block (icon, title, subtitle, tagline, OS share button)
 * - Exact production login buttons (`Googleでログイン` / `Appleでサインイン`) + auth phase & error UI
 * - Info strip (Rating, Age 4+, Category, live spot count from `/api/health.php`, Language)
 * - What's New (`新規機能`) + Version display (`/version.json` + `/data/lp-updates.json`) + Version History modal
 * - Description + 3 feature highlights
 * - Ratings & Reviews (`評価とレビュー` / `参考プレビュー`) reproduced as-is per spec §11 decision 6
 * - Information table + Legal footer + subtle server host indicator (spec §3.2)
 */
export default function LoginScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { lang, t, pickLocalized } = useI18n();
  const { versionInfo, feed, liveSpotCount } = useLpFeed();

  const [activeProvider, setActiveProvider] = useState<AuthProvider | null>(null);
  const [phase, setPhase] = useState<AuthFlowPhase>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [historyModalVisible, setHistoryModalVisible] = useState(false);
  const previewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [previewOffset, setPreviewOffset] = useState(0);
  const [previewWidth, setPreviewWidth] = useState(0);
  const [previewContentWidth, setPreviewContentWidth] = useState(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const isBusy = activeProvider !== null;
  const displayHost = getDisplayHost();
  const langOption = getLanguageOption(lang);

  const phaseLabel = useMemo(() => {
    switch (phase) {
      case 'browser':
        return t('auth.phaseBrowser');
      case 'exchanging':
        return t('auth.phaseExchanging');
      case 'polling':
        return t('auth.phasePolling');
      default:
        return '';
    }
  }, [phase, t]);

  const handleSignIn = async (provider: AuthProvider) => {
    if (isBusy) return;

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setErrorMessage(null);
    setActiveProvider(provider);
    setPhase('browser');

    const signInFn = provider === 'google' ? signInWithGoogle : signInWithApple;
    const result = await signInFn({
      signal: controller.signal,
      onPhaseChange: setPhase,
    });

    abortControllerRef.current = null;
    setActiveProvider(null);
    setPhase('idle');

    if (!result.ok && result.reason !== 'cancelled') {
      setErrorMessage(result.message);
    }
  };

  const handleCancelPolling = () => {
    abortControllerRef.current?.abort();
  };

  const handleShare = async () => {
    const shareUrl = getShareUrl();
    const title = t('login.shareTitle');
    const text = t('login.shareText');
    try {
      await Share.share({
        title,
        message: `${title}\n${text}\n${shareUrl}`,
        url: shareUrl,
      });
    } catch {
      // User cancelled or OS share failed silently.
    }
  };

  const handleOpenExternalUrl = async (url: string, label: string) => {
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      try {
        await Linking.openURL(url);
      } catch {
        Alert.alert(t('common.error'), t('common.openLinkFailed', { label }));
      }
    }
  };

  // Announcement banner (from lp-updates.json)
  const announcement = feed?.announcement;
  const announcementTitle = announcement ? pickLocalized(announcement.title) : '';
  const announcementBody = announcement ? pickLocalized(announcement.body) : '';
  const showAnnouncement = Boolean(
    announcement?.enabled === true && (announcementTitle || announcementBody)
  );
  const announcementHref = announcement
    ? resolveSafeAnnouncementUrl(announcement.linkUrl)
    : null;
  const isAnnouncementWarning = announcement?.type === 'warning';

  // Updates (from lp-updates.json with static fallback matching html/index.html:356-364)
  const fallbackUpdates = useMemo<LpUpdateEntry[]>(
    () => [
      {
        version: versionInfo?.version ? versionInfo.version.replace(/\.0$/, '') : '2.0',
        date: t('lp.fallbackUpdateDate'),
        isNew: true,
        summary: t('lp.fallbackUpdateSummary'),
        highlights: [],
      },
    ],
    [t, versionInfo]
  );

  const updatesList: readonly LpUpdateEntry[] =
    Array.isArray(feed?.updates) && feed.updates.length > 0
      ? feed.updates
      : fallbackUpdates;
  const latestUpdate = updatesList[0] ?? null;
  const previousUpdate = updatesList[1] ?? null;
  const displayVersion = versionInfo?.version || latestUpdate?.version || '2.0.0';

  // Ratings & reviews (reproduced as-is per spec §11 decision 6)
  const ratingCfg = feed?.meta?.rating;
  const isRatingEnabled = ratingCfg?.enabled !== false;
  const ratingScore =
    typeof ratingCfg?.score === 'string' && ratingCfg.score.trim().length > 0
      ? ratingCfg.score.trim()
      : '4.8';
  const ratingBars =
    Array.isArray(ratingCfg?.bars) && ratingCfg.bars.length === 5
      ? ratingCfg.bars.map((pct) => Math.max(0, Math.min(100, Number(pct) || 0)))
      : [...DEFAULT_RATING_BARS];

  const fallbackReviews = useMemo<LpReviewEntry[]>(
    () => [
      {
        title: t('lp.fallbackReview1Title'),
        dateLabel: t('lp.fallbackReview1Date'),
        rating: 5,
        author: 'kobe_walker',
        body: t('lp.fallbackReview1Body'),
      },
      {
        title: t('lp.fallbackReview2Title'),
        dateLabel: t('lp.fallbackReview2Date'),
        rating: 5,
        author: 'minato_trip',
        body: t('lp.fallbackReview2Body'),
      },
    ],
    [t]
  );

  const reviewsList: readonly LpReviewEntry[] =
    Array.isArray(feed?.reviews) && feed.reviews.length > 0
      ? feed.reviews
      : fallbackReviews;

  const providerName =
    pickLocalized(feed?.meta?.provider) || t('lp.infoProviderFallback');
  const coverageAreaText =
    liveSpotCount !== null
      ? t('lp.infoAreaWithCount', { count: liveSpotCount })
      : t('lp.infoAreaFallback');

  const palette = useMemo(
    () => ({
      surface: isDark ? '#0F172A' : '#FFFFFF',
      surfaceLow: isDark ? '#1E293B' : '#F9F9FB',
      surfaceContainer: isDark ? '#1E293B' : '#F2F2F7',
      border: isDark ? '#334155' : '#E5E5EA',
      text: isDark ? '#F1F5F9' : '#181D17',
      textSub: isDark ? '#94A3B8' : '#636366',
      primary: isDark ? '#22C55E' : '#15803D',
      primaryContainer: isDark ? '#064E3B' : '#DCFCE7',
      onPrimaryContainer: isDark ? '#86EFAC' : '#003916',
      barFill: isDark ? '#E2E8F0' : '#181D17',
      barTrack: isDark ? '#334155' : '#E5E5EA',
    }),
    [isDark]
  );

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: palette.surface }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator
      >
        <View style={styles.pageContainer}>
          {/* Top Utility Bar (matches html/index.html lines 126-158) */}
          <View style={styles.topUtilityBar}>
            <View style={styles.brandRow}>
              <SymbolView
                name={{ ios: 'safari', android: 'explore', web: 'explore' }}
                tintColor={palette.primary}
                size={16}
              />
              <Text style={[styles.brandText, { color: palette.textSub }]} numberOfLines={1}>
                {t('common.brandEn')}
              </Text>
            </View>
            <LanguageSelector />
          </View>

          {/* Dynamic Announcement Banner (driven by /data/lp-updates.json) */}
          {showAnnouncement ? (
            <View style={styles.announcementSlot}>
              <View
                style={[
                  styles.announcementCard,
                  isAnnouncementWarning
                    ? {
                        backgroundColor: isDark ? '#451A03' : '#FFFBEB',
                        borderColor: isDark ? '#B45309' : 'rgba(230, 138, 0, 0.4)',
                      }
                    : {
                        backgroundColor: isDark ? '#064E3B' : 'rgba(220, 252, 231, 0.65)',
                        borderColor: isDark ? '#059669' : 'rgba(21, 128, 61, 0.25)',
                      },
                ]}
              >
                <View style={styles.announcementHeaderRow}>
                  <Text
                    style={[
                      styles.announcementTitle,
                      {
                        color: isAnnouncementWarning
                          ? isDark
                            ? '#FDE68A'
                            : '#78350F'
                          : palette.onPrimaryContainer,
                      },
                    ]}
                  >
                    {announcementTitle || announcementBody}
                  </Text>
                  {announcement?.date?.trim() ? (
                    <Text style={[styles.announcementDate, { color: palette.textSub }]}>
                      {announcement.date.trim()}
                    </Text>
                  ) : null}
                </View>

                {announcementTitle && announcementBody ? (
                  <Text style={[styles.announcementBody, { color: palette.text }]}>
                    {announcementBody}
                  </Text>
                ) : null}

                {announcementHref ? (
                  <Pressable
                    accessibilityRole="link"
                    onPress={() =>
                      void handleOpenExternalUrl(
                        announcementHref,
                        pickLocalized(announcement?.linkLabel) || t('lp.announcementLearnMore')
                      )
                    }
                    style={({ pressed }) => [pressed && styles.pressed]}
                  >
                    <Text style={[styles.announcementLink, { color: palette.primary }]}>
                      {pickLocalized(announcement?.linkLabel) || t('lp.announcementLearnMore')}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* 1. App Header Block + Login Buttons (matches html/index.html lines 166-239) */}
          <View style={styles.section}>
            <View style={styles.appHeaderRow}>
              <View
                style={[
                  styles.logoWrapper,
                  {
                    backgroundColor: palette.surfaceLow,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Image
                  source={require('@/assets/images/icon.png')}
                  style={styles.logo}
                  contentFit="cover"
                  accessibilityLabel={t('login.appIconA11y')}
                />
              </View>

              <View style={styles.appHeaderMeta}>
                <View style={styles.titleRow}>
                  <View style={styles.titleBlock}>
                    <Text style={[styles.title, { color: palette.text }]}>
                      {t('common.appName')}
                    </Text>
                    <Text style={[styles.subtitle, { color: palette.textSub }]}>
                      {t('common.appSubtitle')}
                    </Text>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('login.shareA11y')}
                    onPress={() => void handleShare()}
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.shareButton,
                      { backgroundColor: palette.surfaceContainer },
                      pressed && styles.pressed,
                    ]}
                  >
                    <SymbolView
                      name={{ ios: 'square.and.arrow.up', android: 'share', web: 'share' }}
                      tintColor={palette.primary}
                      size={17}
                    />
                  </Pressable>
                </View>

                <Text style={[styles.tagline, { color: palette.textSub }]}>
                  {t('login.tagline')}
                </Text>

                <View style={styles.versionPillRow}>
                  <View
                    style={[
                      styles.versionBadge,
                      { backgroundColor: palette.primaryContainer },
                    ]}
                  >
                    <Text style={[styles.versionBadgeText, { color: palette.onPrimaryContainer }]}>
                      v{displayVersion}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Login Buttons — EXACT production index.html wording */}
            <View style={styles.actionsSection}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('login.googleButton')}
                accessibilityState={{ disabled: isBusy, busy: activeProvider === 'google' }}
                disabled={isBusy}
                onPress={() => void handleSignIn('google')}
                style={({ pressed }) => [
                  styles.button,
                  styles.googleButton,
                  {
                    backgroundColor: isDark ? palette.surfaceLow : '#FFFFFF',
                    borderColor: isDark ? '#475569' : '#D1D1D6',
                  },
                  pressed && !isBusy && styles.buttonPressed,
                  isBusy && styles.buttonDisabled,
                ]}
              >
                {activeProvider === 'google' ? (
                  <ActivityIndicator size="small" color={palette.primary} />
                ) : (
                  <Text style={styles.googleBadge} aria-hidden>
                    G
                  </Text>
                )}
                <Text style={[styles.buttonText, { color: palette.text }]}>
                  {t('login.googleButton')}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('login.appleButton')}
                accessibilityState={{ disabled: isBusy, busy: activeProvider === 'apple' }}
                disabled={isBusy}
                onPress={() => void handleSignIn('apple')}
                style={({ pressed }) => [
                  styles.button,
                  styles.appleButton,
                  {
                    backgroundColor: isDark ? '#FFFFFF' : '#000000',
                  },
                  pressed && !isBusy && styles.buttonPressed,
                  isBusy && styles.buttonDisabled,
                ]}
              >
                {activeProvider === 'apple' ? (
                  <ActivityIndicator size="small" color={isDark ? '#000000' : '#FFFFFF'} />
                ) : (
                  <Text
                    style={[styles.appleGlyph, { color: isDark ? '#000000' : '#FFFFFF' }]}
                    aria-hidden
                  >
                    
                  </Text>
                )}
                <Text style={[styles.buttonText, { color: isDark ? '#000000' : '#FFFFFF' }]}>
                  {t('login.appleButton')}
                </Text>
              </Pressable>

              <Text style={[styles.helperCaption, { color: palette.textSub }]}>
                {t('login.helperCaption')}
              </Text>

              {isBusy && phaseLabel.length > 0 ? (
                <View style={styles.statusRow} accessibilityLiveRegion="polite">
                  <ActivityIndicator size="small" color={palette.primary} />
                  <Text style={[styles.statusText, { color: palette.textSub }]}>
                    {phaseLabel}
                  </Text>
                  {phase === 'polling' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={handleCancelPolling}
                      hitSlop={8}
                      style={styles.cancelLink}
                    >
                      <Text style={[styles.cancelText, { color: palette.primary }]}>
                        {t('common.cancel')}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}

              {errorMessage !== null ? (
                <View
                  accessibilityRole="alert"
                  accessibilityLiveRegion="assertive"
                  style={[
                    styles.errorBox,
                    {
                      backgroundColor: colors.errorBackground,
                      borderColor: colors.errorBorder,
                    },
                  ]}
                >
                  <Text style={[styles.errorText, { color: colors.error }]}>
                    {errorMessage}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: palette.border }]} />

          {/* 2. Info Strip (matches html/index.html lines 245-287) */}
          <View
            accessibilityLabel={t('lp.infoStripA11y')}
            style={styles.infoStrip}
          >
            {isRatingEnabled ? (
              <View style={[styles.infoCell, { borderRightColor: palette.border }]}>
                <Text style={[styles.infoCellLabel, { color: palette.textSub }]}>
                  {t('lp.ratingLabel')}
                </Text>
                <Text style={[styles.infoCellValue, { color: palette.text }]}>
                  {ratingScore}
                </Text>
                <StarRow count={5} size={9} />
              </View>
            ) : null}

            <View style={[styles.infoCell, { borderRightColor: palette.border }]}>
              <Text style={[styles.infoCellLabel, { color: palette.textSub }]}>
                {t('lp.ageLabel')}
              </Text>
              <Text style={[styles.infoCellValue, { color: palette.text }]}>4+</Text>
              <Text style={[styles.infoCellSub, { color: palette.textSub }]}>
                {t('lp.ageUnit')}
              </Text>
            </View>

            <View style={[styles.infoCell, { borderRightColor: palette.border }]}>
              <Text style={[styles.infoCellLabel, { color: palette.textSub }]}>
                {t('lp.categoryLabel')}
              </Text>
              <SymbolView
                name={{ ios: 'suitcase', android: 'luggage', web: 'luggage' }}
                tintColor={palette.text}
                size={16}
              />
              <Text style={[styles.infoCellSub, { color: palette.textSub }]}>
                {t('lp.categoryValue')}
              </Text>
            </View>

            <View style={[styles.infoCell, { borderRightColor: palette.border }]}>
              <Text style={[styles.infoCellLabel, { color: palette.textSub }]}>
                {t('lp.spotsLabel')}
              </Text>
              <Text style={[styles.infoCellValue, { color: palette.text }]}>
                {liveSpotCount !== null ? String(liveSpotCount) : '—'}
              </Text>
              <Text style={[styles.infoCellSub, { color: palette.textSub }]}>
                {t('lp.spotsUnit')}
              </Text>
            </View>

            <View style={[styles.infoCell, styles.infoCellLast]}>
              <Text style={[styles.infoCellLabel, { color: palette.textSub }]}>
                {t('lp.languageLabel')}
              </Text>
              <Text style={[styles.infoCellValue, { color: palette.text }]}>
                {langOption.shortCode}
              </Text>
              <Text
                style={[styles.infoCellSub, { color: palette.textSub }]}
                numberOfLines={1}
              >
                {t('lp.languageSub')}
              </Text>
            </View>
          </View>

          <View style={[styles.divider, { backgroundColor: palette.border }]} />

          {/* 3. Preview Carousel (matches html/index.html lines 290-336) */}
          <View style={styles.section}>
            <Text style={[styles.sectionHeading, { color: palette.text }]}>
              {t('lp.previewTitle')}
            </Text>
            <View style={styles.previewCarousel}>
              <ScrollView
                ref={previewRef}
                horizontal
                showsHorizontalScrollIndicator={false}
                snapToInterval={PREVIEW_STEP}
                decelerationRate="fast"
                contentContainerStyle={styles.previewCarouselContent}
                onLayout={({ nativeEvent }) => setPreviewWidth(nativeEvent.layout.width)}
                onContentSizeChange={(width) => setPreviewContentWidth(width)}
                onScroll={({ nativeEvent }) => setPreviewOffset(nativeEvent.contentOffset.x)}
                scrollEventThrottle={16}
              >
                {PREVIEW_IMAGES.map(([file, label]) => (
                  <View key={file} style={styles.previewShadow}>
                    <Image
                      source={{ uri: `${getApiBaseUrl()}/indexdata/${file}` }}
                      contentFit="contain"
                      style={[styles.previewImage, { backgroundColor: palette.surfaceContainer }]}
                      accessible
                      accessibilityRole="image"
                      accessibilityLabel={t(label)}
                    />
                  </View>
                ))}
              </ScrollView>
              {(['left', 'right'] as const).map((side) => {
                const prev = side === 'left';
                const disabled = prev
                  ? previewOffset <= 2
                  : previewOffset >= previewContentWidth - previewWidth - 2;
                return (
                  <Pressable
                    key={side}
                    accessibilityRole="button"
                    accessibilityLabel={t(prev ? 'lp.previewPrev' : 'lp.previewNext')}
                    accessibilityState={{ disabled }}
                    disabled={disabled}
                    onPress={() =>
                      previewRef.current?.scrollTo({
                        x: previewOffset + (prev ? -PREVIEW_STEP : PREVIEW_STEP),
                        animated: true,
                      })
                    }
                    style={[
                      styles.previewNavButton,
                      {
                        [side]: 8,
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                        opacity: disabled ? 0.4 : 1,
                      },
                    ]}
                  >
                    <SymbolView
                      name={
                        prev
                          ? { ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }
                          : { ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }
                      }
                      size={16}
                      tintColor={palette.text}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
          <View style={[styles.divider, { backgroundColor: palette.border }]} />

          {/* 4. What's New / Update History (driven by /version.json + /data/lp-updates.json) */}
          <View style={styles.section}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionHeading, { color: palette.text }]}>
                {t('lp.whatsNewTitle')}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('lp.versionHistory')}
                onPress={() => setHistoryModalVisible(true)}
                hitSlop={8}
                style={({ pressed }) => [pressed && styles.pressed]}
              >
                <Text style={[styles.sectionActionLink, { color: palette.primary }]}>
                  {t('lp.versionHistory')}
                </Text>
              </Pressable>
            </View>

            {latestUpdate ? (
              <View style={styles.updateArticle}>
                <View style={styles.updateHeaderRow}>
                  <View style={styles.updateVersionWrap}>
                    <Text style={[styles.updateVersionText, { color: palette.textSub }]}>
                      {t('lp.versionPrefix', { version: latestUpdate.version })}
                    </Text>
                    {latestUpdate.isNew === true ? (
                      <View
                        style={[
                          styles.latestPill,
                          { backgroundColor: palette.primaryContainer },
                        ]}
                      >
                        <Text
                          style={[
                            styles.latestPillText,
                            { color: palette.onPrimaryContainer },
                          ]}
                        >
                          {t('lp.latestBadge')}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {pickLocalized(latestUpdate.date) ? (
                    <Text style={[styles.updateDateText, { color: palette.textSub }]}>
                      {pickLocalized(latestUpdate.date)}
                    </Text>
                  ) : null}
                </View>

                {pickLocalized(latestUpdate.summary) ? (
                  <Text style={[styles.bodyText, { color: palette.text }]}>
                    {pickLocalized(latestUpdate.summary)}
                  </Text>
                ) : null}

                {Array.isArray(latestUpdate.highlights) && latestUpdate.highlights.length > 0 ? (
                  <View style={styles.highlightsList}>
                    {latestUpdate.highlights
                      .map((item) => pickLocalized(item))
                      .filter(Boolean)
                      .map((line, idx) => (
                        <View key={`latest-h-${idx}`} style={styles.highlightRow}>
                          <Text style={[styles.bullet, { color: palette.textSub }]}>•</Text>
                          <Text style={[styles.highlightText, { color: palette.textSub }]}>
                            {line}
                          </Text>
                        </View>
                      ))}
                  </View>
                ) : null}
              </View>
            ) : (
              <Text style={[styles.bodySubText, { color: palette.textSub }]}>
                {t('lp.emptyUpdates')}
              </Text>
            )}

            {previousUpdate ? (
              <View style={[styles.previousUpdateBlock, { borderTopColor: palette.border }]}>
                <View style={styles.updateHeaderRow}>
                  <Text style={[styles.updateVersionText, { color: palette.textSub }]}>
                    {t('lp.versionPrefix', { version: previousUpdate.version })}
                  </Text>
                  {pickLocalized(previousUpdate.date) ? (
                    <Text style={[styles.updateDateText, { color: palette.textSub }]}>
                      {pickLocalized(previousUpdate.date)}
                    </Text>
                  ) : null}
                </View>
                {pickLocalized(previousUpdate.summary) ? (
                  <Text style={[styles.bodySubText, { color: palette.textSub }]}>
                    {pickLocalized(previousUpdate.summary)}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          <View style={[styles.divider, { backgroundColor: palette.border }]} />

          {/* 5. Description Section (matches html/index.html lines 372-427) */}
          <View style={styles.section}>
            <Text style={[styles.sectionHeading, { color: palette.text }]}>
              {t('lp.descriptionTitle')}
            </Text>
            <Text style={[styles.bodyText, { color: palette.text }]}>
              {t('lp.descriptionLead')}
            </Text>

            <View style={styles.featureList}>
              <View style={styles.featureRow}>
                <View
                  style={[
                    styles.featureIconBox,
                    { backgroundColor: palette.primaryContainer },
                  ]}
                >
                  <SymbolView
                    name={{ ios: 'mappin.and.ellipse', android: 'location_on', web: 'location_on' }}
                    tintColor={palette.primary}
                    size={17}
                  />
                </View>
                <View style={styles.featureTextWrap}>
                  <Text style={[styles.featureTitle, { color: palette.text }]}>
                    {t('lp.featureGpsTitle')}
                  </Text>
                  <Text style={[styles.bodySubText, { color: palette.textSub }]}>
                    {t('lp.featureGpsBody')}
                  </Text>
                </View>
              </View>

              <View style={styles.featureRow}>
                <View
                  style={[
                    styles.featureIconBox,
                    { backgroundColor: palette.primaryContainer },
                  ]}
                >
                  <SymbolView
                    name={{ ios: 'questionmark.circle', android: 'help', web: 'help' }}
                    tintColor={palette.primary}
                    size={17}
                  />
                </View>
                <View style={styles.featureTextWrap}>
                  <Text style={[styles.featureTitle, { color: palette.text }]}>
                    {t('lp.featureQuizTitle')}
                  </Text>
                  <Text style={[styles.bodySubText, { color: palette.textSub }]}>
                    {t('lp.featureQuizBody')}
                  </Text>
                </View>
              </View>

              <View style={styles.featureRow}>
                <View
                  style={[
                    styles.featureIconBox,
                    { backgroundColor: palette.primaryContainer },
                  ]}
                >
                  <SymbolView
                    name={{ ios: 'rosette', android: 'workspace_premium', web: 'workspace_premium' }}
                    tintColor={palette.primary}
                    size={17}
                  />
                </View>
                <View style={styles.featureTextWrap}>
                  <Text style={[styles.featureTitle, { color: palette.text }]}>
                    {t('lp.featureBadgeTitle')}
                  </Text>
                  <Text style={[styles.bodySubText, { color: palette.textSub }]}>
                    {t('lp.featureBadgeBody')}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          {/* 6. Ratings and Reviews Section (reproduced as-is per spec §11 decision 6) */}
          {isRatingEnabled ? (
            <>
              <View style={[styles.divider, { backgroundColor: palette.border }]} />
              <View style={styles.reviewsSection}>
                <View style={styles.reviewsHeader}>
                  <Text style={[styles.sectionHeading, { color: palette.text }]}>
                    {t('lp.reviewsTitle')}
                  </Text>
                  <Text style={[styles.reviewsPreviewBadge, { color: palette.textSub }]}>
                    {t('lp.reviewsPreviewBadge')}
                  </Text>
                </View>

                <View style={styles.ratingSummaryRow}>
                  <View style={styles.ratingScoreCol}>
                    <Text style={[styles.ratingBigScore, { color: palette.text }]}>
                      {ratingScore}
                    </Text>
                    <Text style={[styles.ratingOutOfText, { color: palette.textSub }]}>
                      {t('lp.reviewsOutOf5')}
                    </Text>
                  </View>

                  <View style={styles.ratingBarsCol}>
                    {ratingBars.map((pct, idx) => {
                      const starNum = 5 - idx;
                      return (
                        <View key={`bar-${starNum}`} style={styles.ratingBarRow}>
                          <Text style={[styles.ratingBarNum, { color: palette.textSub }]}>
                            {starNum}
                          </Text>
                          <View
                            style={[
                              styles.ratingBarTrack,
                              { backgroundColor: palette.barTrack },
                            ]}
                          >
                            <View
                              style={[
                                styles.ratingBarFill,
                                {
                                  width: `${pct}%`,
                                  backgroundColor: palette.barFill,
                                },
                              ]}
                            />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.reviewsCarouselContent}
                >
                  {reviewsList.map((rev, idx) => {
                    const revTitle = pickLocalized(rev.title);
                    const revDate = pickLocalized(rev.dateLabel);
                    const revBody = pickLocalized(rev.body);
                    const starCount = Math.max(1, Math.min(5, Number(rev.rating) || 5));

                    return (
                      <View
                        key={`review-${idx}-${rev.author ?? ''}`}
                        style={[
                          styles.reviewCard,
                          { backgroundColor: palette.surfaceContainer },
                        ]}
                      >
                        <View style={styles.reviewCardHeader}>
                          <View style={styles.reviewTopRow}>
                            <Text
                              style={[styles.reviewTitle, { color: palette.text }]}
                              numberOfLines={2}
                            >
                              {revTitle}
                            </Text>
                            {revDate ? (
                              <Text style={[styles.reviewMetaText, { color: palette.textSub }]}>
                                {revDate}
                              </Text>
                            ) : null}
                          </View>
                          <View style={styles.reviewMetaRow}>
                            <View
                              accessibilityLabel={t('lp.ratingAria', { score: starCount })}
                            >
                              <StarRow count={starCount} size={12} />
                            </View>
                            {rev.author ? (
                              <Text style={[styles.reviewMetaText, { color: palette.textSub }]}>
                                {rev.author}
                              </Text>
                            ) : null}
                          </View>
                        </View>

                        <Text style={[styles.reviewBody, { color: palette.text }]}>
                          {revBody}
                        </Text>
                      </View>
                    );
                  })}
                </ScrollView>
              </View>
            </>
          ) : null}

          <View style={[styles.divider, { backgroundColor: palette.border }]} />

          {/* 7. Information Table (matches html/index.html lines 512-537) */}
          <View style={styles.section}>
            <Text style={[styles.sectionHeading, { color: palette.text }]}>
              {t('lp.infoTitle')}
            </Text>

            <View style={styles.infoTable}>
              <View style={[styles.infoTableRow, { borderBottomColor: palette.border }]}>
                <Text style={[styles.infoTableKey, { color: palette.textSub }]}>
                  {t('lp.infoProviderLabel')}
                </Text>
                <Text style={[styles.infoTableVal, { color: palette.text }]}>
                  {providerName}
                </Text>
              </View>

              <View style={[styles.infoTableRow, { borderBottomColor: palette.border }]}>
                <Text style={[styles.infoTableKey, { color: palette.textSub }]}>
                  {t('lp.categoryLabel')}
                </Text>
                <Text style={[styles.infoTableVal, { color: palette.text }]}>
                  {t('lp.categoryValue')}
                </Text>
              </View>

              <View style={[styles.infoTableRow, { borderBottomColor: palette.border }]}>
                <Text style={[styles.infoTableKey, { color: palette.textSub }]}>
                  {t('lp.infoVersionLabel')}
                </Text>
                <Text style={[styles.infoTableVal, { color: palette.text }]}>
                  {displayVersion}
                </Text>
              </View>

              <View style={[styles.infoTableRow, { borderBottomColor: palette.border }]}>
                <Text style={[styles.infoTableKey, { color: palette.textSub }]}>
                  {t('lp.languageLabel')}
                </Text>
                <Text style={[styles.infoTableVal, { color: palette.text }]}>
                  {t('lp.infoLanguageValue')}
                </Text>
              </View>

              <View style={styles.infoTableRowLast}>
                <Text style={[styles.infoTableKey, { color: palette.textSub }]}>
                  {t('lp.infoAreaLabel')}
                </Text>
                <Text style={[styles.infoTableVal, { color: palette.text }]}>
                  {coverageAreaText}
                </Text>
              </View>
            </View>
          </View>

          {/* 8. Legal Footer + Environment Host Indicator */}
          <View
            style={[
              styles.footer,
              {
                backgroundColor: palette.surfaceLow,
                borderTopColor: palette.border,
              },
            ]}
          >
            <View style={styles.footerLinksRow}>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={t('common.terms')}
                onPress={() => void handleOpenExternalUrl(getTermsUrl(), t('common.terms'))}
                hitSlop={8}
                style={({ pressed }) => [pressed && styles.pressed]}
              >
                <Text style={[styles.footerLink, { color: palette.primary }]}>
                  {t('common.terms')}
                </Text>
              </Pressable>
              <Text style={{ color: palette.border }}>|</Text>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={t('common.privacy')}
                onPress={() => void handleOpenExternalUrl(getPrivacyUrl(), t('common.privacy'))}
                hitSlop={8}
                style={({ pressed }) => [pressed && styles.pressed]}
              >
                <Text style={[styles.footerLink, { color: palette.primary }]}>
                  {t('common.privacy')}
                </Text>
              </Pressable>
            </View>

            <Text style={[styles.footerMeta, { color: palette.textSub }]}>
              {t('lp.footerBornInKobe')}
            </Text>
            <Text style={[styles.footerMeta, { color: palette.textSub }]}>
              {t('lp.footerCopyright')}
            </Text>

            {displayHost.length > 0 ? (
              <Text style={[styles.envHostText, { color: palette.textSub }]}>
                {t('login.envHost', { host: displayHost })}
              </Text>
            ) : null}
          </View>
        </View>
      </ScrollView>

      <VersionHistoryModal
        visible={historyModalVisible}
        updates={updatesList}
        onClose={() => setHistoryModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
  },
  pageContainer: {
    width: '100%',
    maxWidth: 640,
  },
  topUtilityBar: {
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  brandText: {
    fontSize: 12,
    fontWeight: '600',
  },
  announcementSlot: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 8,
  },
  announcementCard: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 4,
  },
  announcementHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  announcementTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  announcementDate: {
    fontSize: 11,
  },
  announcementBody: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  announcementLink: {
    fontSize: 12,
    fontWeight: '700',
    marginTop: 2,
  },
  section: {
    paddingHorizontal: 20,
    paddingVertical: 20,
    gap: 14,
  },
  appHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 16,
  },
  logoWrapper: {
    width: 92,
    height: 92,
    borderRadius: 22,
    borderWidth: 1,
    overflow: 'hidden',
    flexShrink: 0,
  },
  logo: {
    width: '100%',
    height: '100%',
  },
  appHeaderMeta: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 1,
  },
  tagline: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 2,
  },
  versionPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  versionBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  versionBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  shareButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionsSection: {
    gap: 10,
    marginTop: 4,
  },
  button: {
    minHeight: 48,
    paddingVertical: 6,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
  },
  googleButton: {
    borderWidth: 1,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  appleButton: {
    borderWidth: 0,
  },
  buttonPressed: {
    opacity: 0.85,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  googleBadge: {
    fontSize: 18,
    fontWeight: '800',
    color: '#4285F4',
  },
  appleGlyph: {
    fontSize: 19,
    fontWeight: '600',
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  helperCaption: {
    fontSize: 11.5,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 2,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    paddingVertical: Spacing.one,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '500',
  },
  cancelLink: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  cancelText: {
    fontSize: 13,
    fontWeight: '600',
  },
  errorBox: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
  },
  errorText: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: '500',
    textAlign: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 20,
  },
  infoStrip: {
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  infoCell: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 4,
    borderRightWidth: StyleSheet.hairlineWidth,
  },
  infoCellLast: {
    borderRightWidth: 0,
  },
  infoCellLabel: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  infoCellValue: {
    fontSize: 15,
    fontWeight: '700',
  },
  infoCellSub: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  starRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1.5,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
  },
  sectionHeading: {
    fontSize: 19,
    fontWeight: '700',
  },
  sectionActionLink: {
    fontSize: 13,
    fontWeight: '600',
  },
  previewCarousel: {
    position: 'relative',
    marginHorizontal: -20,
  },
  previewCarouselContent: {
    paddingHorizontal: 20,
    paddingVertical: 4,
    gap: 12,
  },
  previewShadow: {
    borderRadius: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  previewImage: {
    width: 220,
    height: 478,
    borderRadius: 12,
    overflow: 'hidden',
  },
  previewNavButton: {
    position: 'absolute',
    top: '50%',
    marginTop: -16,
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  updateArticle: {
    gap: 6,
  },
  updateHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  updateVersionWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  updateVersionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  latestPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  latestPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  updateDateText: {
    fontSize: 12.5,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 21,
  },
  bodySubText: {
    fontSize: 13,
    lineHeight: 19,
  },
  highlightsList: {
    marginTop: 4,
    gap: 4,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  bullet: {
    fontSize: 13,
    lineHeight: 19,
  },
  highlightText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 19,
  },
  previousUpdateBlock: {
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 4,
  },
  featureList: {
    gap: 14,
    marginTop: 2,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  featureIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  featureTextWrap: {
    flex: 1,
    gap: 2,
  },
  featureTitle: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  reviewsSection: {
    paddingVertical: 20,
    gap: 16,
  },
  reviewsHeader: {
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  reviewsPreviewBadge: {
    fontSize: 11,
    fontWeight: '600',
  },
  ratingSummaryRow: {
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  ratingScoreCol: {
    width: 84,
    alignItems: 'center',
  },
  ratingBigScore: {
    fontSize: 34,
    fontWeight: '800',
    lineHeight: 38,
  },
  ratingOutOfText: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 2,
  },
  ratingBarsCol: {
    flex: 1,
    gap: 5,
  },
  ratingBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  ratingBarNum: {
    width: 12,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'right',
  },
  ratingBarTrack: {
    flex: 1,
    height: 6,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  ratingBarFill: {
    height: '100%',
    borderRadius: 9999,
  },
  reviewsCarouselContent: {
    paddingHorizontal: 20,
    gap: 12,
  },
  reviewCard: {
    width: 288,
    borderRadius: 14,
    padding: 15,
    gap: 8,
  },
  reviewCardHeader: {
    gap: 5,
  },
  reviewTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  reviewTitle: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '700',
    lineHeight: 20,
  },
  reviewMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  reviewMetaText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  reviewBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  infoTable: {
    gap: 0,
  },
  infoTableRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  infoTableRowLast: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 12,
  },
  infoTableKey: {
    fontSize: 13,
    flexShrink: 0,
  },
  infoTableVal: {
    fontSize: 13,
    textAlign: 'right',
    flexShrink: 1,
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 28,
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    gap: 8,
  },
  footerLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
  },
  footerLink: {
    fontSize: 13,
    fontWeight: '600',
  },
  footerMeta: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  envHostText: {
    fontSize: 10.5,
    marginTop: 4,
    opacity: 0.75,
  },
  pressed: {
    opacity: 0.75,
  },
});
