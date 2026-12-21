import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import {
  DEFAULT_CHECKIN_RADIUS_M,
  EXPANDED_CHECKIN_RADIUS_M,
} from '@/constants/map';
import { Colors, Spacing } from '@/constants/theme';
import { MAP_QUERY_KEYS } from '@/hooks/use-map-spots';
import {
  getLocationPermissionInstructions,
  type LocationPermissionState,
} from '@/hooks/use-user-location';
import { useI18n } from '@/i18n';
import {
  calculateDistanceMeters,
  formatDistanceM,
  formatRemainingMinutes,
} from '@/lib/geo';
import {
  formatRouteDuration,
  getRouteProfileLabelKey,
} from '@/lib/route-api';
import { queryClient } from '@/lib/query-client';
import { invalidateAfterItemUse, consumeRangeTicket } from '@/lib/quiz-api';
import type {
  ActiveRouteState,
  Coordinates,
  MapItemEffects,
  MapSpot,
} from '@/types/map';

const BADGE_FALLBACK_ASSET = require('@/assets/images/badge-fallback.png');

export interface SpotCardProps {
  spot: MapSpot;
  userLocation: Coordinates | null;
  permissionState: LocationPermissionState;
  canAskAgain: boolean;
  gpsStatusMessage: string | null;
  itemEffects: MapItemEffects;
  isGpsAvailableForRoute: boolean;
  isRouteSearching: boolean;
  activeRoute: ActiveRouteState | null;
  routeStatusText: string;
  onClose: () => void;
  onRetryLocation: () => Promise<Coordinates | null>;
  onOpenSettings: () => Promise<void>;
  onSearchRoute: (spot: MapSpot) => Promise<void> | void;
  onViewRoutePanel: () => void;
  onClearRoute: () => void;
  onOpenQuiz: (params: {
    spot: MapSpot;
    mode: 'challenge' | 'peek';
    userLocation: Coordinates | null;
  }) => void;
}

/**
 * Spot popup card matching Web map.js `buildSpotPopupElement` (lines 913-1163):
 * - Spot name, area/category, acquired badge state (+ badge thumbnail)
 * - Haversine distance from user & 50m (or active 200m ticket) check-in range state
 * - Permission instructions + retry when location is denied
 * - Quiz CTA wired to the slice-1c placeholder route
 */
export function SpotCard({
  spot,
  userLocation,
  permissionState,
  canAskAgain,
  gpsStatusMessage,
  itemEffects,
  isGpsAvailableForRoute,
  isRouteSearching,
  activeRoute,
  routeStatusText,
  onClose,
  onRetryLocation,
  onOpenSettings,
  onSearchRoute,
  onViewRoutePanel,
  onClearRoute,
  onOpenQuiz,
}: SpotCardProps) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { lang, t, localizeTerm } = useI18n();

  // Re-evaluate expiring ticket timers every 15s while the card is open.
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [isUsingRangeTicket, setIsUsingRangeTicket] = useState<boolean>(false);
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => clearInterval(interval);
  }, []);

  const baseAllowedRadiusM = spot.allowedRadiusM || DEFAULT_CHECKIN_RADIUS_M;
  const rangeTicketQty = Math.max(0, Number(itemEffects.quantities.range_ticket || 0));
  const rawRangeEffect = itemEffects.radiusExpandBySpotId[spot.spotId];
  const rangeRemainingSec =
    rawRangeEffect !== undefined
      ? Math.floor((rawRangeEffect.expiresAtMs - nowMs) / 1000)
      : 0;
  const activeRangeEffect = rangeRemainingSec > 0 ? rawRangeEffect : null;

  const rawPeekEffect = itemEffects.peekBySpotId[spot.spotId];
  const peekRemainingSec =
    rawPeekEffect !== undefined
      ? Math.floor((rawPeekEffect.expiresAtMs - nowMs) / 1000)
      : 0;
  const activePeekEffect = peekRemainingSec > 0 ? rawPeekEffect : null;

  const effectiveAllowedRadiusM = activeRangeEffect
    ? activeRangeEffect.radiusM
    : baseAllowedRadiusM;

  const distanceM = userLocation
    ? calculateDistanceMeters(
        userLocation.lat,
        userLocation.lng,
        spot.latitude,
        spot.longitude
      )
    : spot.presetDistanceM;

  const isWithinRange = distanceM !== null && distanceM <= effectiveAllowedRadiusM;
  const canChallenge = isWithinRange;
  const canPeek = !canChallenge && Boolean(activePeekEffect);

  let statusText: string;
  let statusColor: string;
  let statusBold = false;

  if (distanceM === null) {
    statusColor = colors.textSecondary;
    if (activeRangeEffect) {
      const mins = formatRemainingMinutes(rangeRemainingSec);
      statusText = gpsStatusMessage
        ? t('spotCard.statusTicketLocError', {
            radius: effectiveAllowedRadiusM,
            mins,
            reason: gpsStatusMessage,
          })
        : t('spotCard.statusTicketLocating', {
            radius: effectiveAllowedRadiusM,
            mins,
          });
    } else {
      statusText = gpsStatusMessage
        ? t('spotCard.statusLocError', { reason: gpsStatusMessage })
        : t('spotCard.statusLocating');
    }
  } else if (isWithinRange) {
    statusColor = isDark ? '#4ADE80' : '#15803D';
    statusBold = true;
    if (activeRangeEffect) {
      const mins = formatRemainingMinutes(rangeRemainingSec);
      statusText = t('spotCard.statusTicketInRange', {
        radius: effectiveAllowedRadiusM,
        mins,
        distance: formatDistanceM(distanceM),
      });
    } else {
      statusText = t('spotCard.statusInRange', {
        distance: formatDistanceM(distanceM),
      });
    }
  } else {
    statusColor = isDark ? '#F87171' : '#B91C1C';
    const remainingM = Math.max(0, distanceM - effectiveAllowedRadiusM);
    if (activeRangeEffect) {
      const mins = formatRemainingMinutes(rangeRemainingSec);
      statusText = t('spotCard.statusTicketOutOfRange', {
        remaining: formatDistanceM(remainingM),
        radius: effectiveAllowedRadiusM,
        mins,
      });
    } else {
      statusText = t('spotCard.statusOutOfRange', {
        remaining: formatDistanceM(remainingM),
        distance: formatDistanceM(distanceM),
      });
    }
  }

  const canShowRangeTicketButton =
    !activeRangeEffect &&
    itemEffects.loggedIn &&
    distanceM !== null &&
    distanceM > baseAllowedRadiusM &&
    rangeTicketQty >= 1;

  const handleUseRangeTicket = () => {
    if (isUsingRangeTicket) return;
    Alert.alert(
      t('spotCard.rangeTicketTitle'),
      t('spotCard.rangeTicketConfirm'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('spotCard.useAction'),
          onPress: () => {
            void (async () => {
              setIsUsingRangeTicket(true);
              try {
                const outcome = await consumeRangeTicket(spot.spotId);
                const data = outcome.data;
                if (!outcome.ok || !data || data.status !== 'success') {
                  Alert.alert(
                    t('common.error'),
                    data?.message || t('spotCard.rangeTicketFailed')
                  );
                  return;
                }

                if (data.consumed === false) {
                  Alert.alert(
                    t('common.notice'),
                    data.message || t('spotCard.rangeTicketAdminNotice')
                  );
                  return;
                }

                const remSec = Math.max(1, Number(data.effect?.remaining_sec || 1800));
                const effRadiusM =
                  Number(data.effect?.radius_m) || EXPANDED_CHECKIN_RADIUS_M;
                const nextRemaining =
                  typeof data.remaining === 'number' && Number.isFinite(data.remaining)
                    ? Math.max(0, data.remaining)
                    : Math.max(0, rangeTicketQty - 1);

                const now = Date.now();
                queryClient.setQueryData<MapItemEffects>(
                  MAP_QUERY_KEYS.itemEffects,
                  (prev) => {
                    const base: MapItemEffects = prev ?? {
                      loggedIn: true,
                      quantities: {},
                      radiusExpandBySpotId: {},
                      peekBySpotId: {},
                    };
                    return {
                      ...base,
                      loggedIn: true,
                      quantities: {
                        ...base.quantities,
                        range_ticket: nextRemaining,
                      },
                      radiusExpandBySpotId: {
                        ...base.radiusExpandBySpotId,
                        [spot.spotId]: {
                          radiusM: effRadiusM,
                          expiresAt: data.effect?.expires_at || '',
                          expiresAtMs: now + remSec * 1000,
                        },
                      },
                    };
                  }
                );
                setNowMs(now);
                void invalidateAfterItemUse();
              } catch {
                Alert.alert(t('common.error'), t('spotCard.rangeTicketFailed'));
              } finally {
                setIsUsingRangeTicket(false);
              }
            })();
          },
        },
      ]
    );
  };

  const handleQuizPress = () => {
    if (canPeek) {
      onOpenQuiz({ spot, mode: 'peek', userLocation });
      return;
    }

    // Re-verify latest distance matching Web map.js `navigateToQuiz` (lines 953-966).
    if (!userLocation) {
      Alert.alert(
        t('spotCard.noLocationTitle'),
        t('spotCard.noLocationBody')
      );
      return;
    }

    const latestDistance = calculateDistanceMeters(
      userLocation.lat,
      userLocation.lng,
      spot.latitude,
      spot.longitude
    );
    if (latestDistance > effectiveAllowedRadiusM) {
      Alert.alert(
        t('spotCard.outOfRangeTitle'),
        t('spotCard.outOfRangeBody', {
          distance: formatDistanceM(latestDistance),
          radius: effectiveAllowedRadiusM,
        })
      );
      return;
    }

    onOpenQuiz({ spot, mode: 'challenge', userLocation });
  };

  const areaLabel = [spot.prefecture, spot.city].filter(Boolean).join(' ');

  const isActiveRouteForSpot = Boolean(
    activeRoute && activeRoute.destination.spotId === spot.spotId
  );
  const inlineRouteSummary = isActiveRouteForSpot
    ? routeStatusText ||
      (activeRoute?.geojson
        ? t('route.summaryLine', {
            profile: t(getRouteProfileLabelKey(activeRoute.profile)),
            distance: formatDistanceM(activeRoute.distanceM),
            duration: formatRouteDuration(activeRoute.durationSec, t),
          })
        : '')
    : '';

  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      exiting={FadeOutDown.duration(180)}
      style={[
        styles.card,
        {
          backgroundColor: colors.background,
          borderColor: colors.border,
        },
      ]}
    >
      <ScrollView
        style={styles.cardScroll}
        contentContainerStyle={styles.cardContent}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled>
      {/* Header row: badge preview + title + acquired status + close */}
      <View style={styles.headerRow}>
        {spot.isAcquired ? (
          <View style={styles.badgeThumbWrapper}>
            <Image
              source={{ uri: spot.badgeImageUrl }}
              placeholder={BADGE_FALLBACK_ASSET}
              placeholderContentFit="contain"
              contentFit="contain"
              cachePolicy="memory-disk"
              style={styles.badgeThumb}
              accessibilityLabel={t('spotCard.badgeA11y', { name: spot.name })}
            />
          </View>
        ) : (
          <View
            style={[
              styles.unacquiredPinIcon,
              { backgroundColor: isDark ? '#1E3A8A' : '#EFF6FF' },
            ]}
          >
            <SymbolView
              name={{ ios: 'mappin.circle.fill', android: 'location_on', web: 'location_on' }}
              tintColor="#2563EB"
              size={22}
            />
          </View>
        )}

        <View style={styles.titleBlock}>
          <View style={styles.badgeRow}>
            <View
              style={[
                styles.acquiredPill,
                spot.isAcquired
                  ? { backgroundColor: isDark ? '#064E3B' : '#DCFCE7' }
                  : { backgroundColor: colors.backgroundElement },
              ]}
            >
              <Text
                style={[
                  styles.acquiredPillText,
                  {
                    color: spot.isAcquired
                      ? isDark
                        ? '#6EE7B7'
                        : '#15803D'
                      : colors.textSecondary,
                  },
                ]}
              >
                {spot.isAcquired
                  ? spot.earnedDate && spot.earnedDate !== '獲得済み'
                    ? t('spotCard.acquiredWithDate', { date: spot.earnedDate })
                    : t('common.collected')
                  : t('common.uncollected')}
              </Text>
            </View>
            {spot.category ? (
              <Text style={[styles.categoryText, { color: colors.textSecondary }]} numberOfLines={1}>
                {localizeTerm(spot.category)}
              </Text>
            ) : null}
          </View>

          <Text style={[styles.spotName, { color: colors.text }]} numberOfLines={2}>
            {spot.name}
          </Text>

          {areaLabel ? (
            <Text style={[styles.areaText, { color: colors.textSecondary }]} numberOfLines={1}>
              {areaLabel}
            </Text>
          ) : null}
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('spotCard.closeA11y')}
          onPress={onClose}
          hitSlop={10}
          style={({ pressed }) => [
            styles.closeButton,
            { backgroundColor: colors.backgroundElement },
            pressed && styles.pressed,
          ]}
        >
          <SymbolView
            name={{ ios: 'xmark', android: 'close', web: 'close' }}
            tintColor={colors.textSecondary}
            size={14}
          />
        </Pressable>
      </View>

      {/* Distance & challenge range status */}
      <View
        style={[
          styles.statusBox,
          {
            backgroundColor: colors.backgroundElement,
            borderColor: colors.border,
          },
        ]}
      >
        <Text
          style={[
            styles.statusText,
            { color: statusColor, fontWeight: statusBold ? '700' : '500' },
          ]}
        >
          {statusText}
        </Text>
        <Text style={[styles.radiusNote, { color: colors.textSecondary }]}>
          {t('spotCard.checkinRadius', { radius: effectiveAllowedRadiusM })}
        </Text>
      </View>

      {/* Permission guide when location is denied (matches map.js:1035-1038) */}
      {distanceM === null && permissionState === 'denied' ? (
        <View
          style={[
            styles.guideBox,
            {
              backgroundColor: colors.backgroundElement,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.guideText, { color: colors.text }]}>
            {t('location.instructionsPrefix', {
              steps: getLocationPermissionInstructions(lang),
            })}
          </Text>
          <View style={styles.guideActions}>
            {!canAskAgain ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void onOpenSettings()}
                style={({ pressed }) => [
                  styles.guideSecondaryBtn,
                  { borderColor: colors.border, backgroundColor: colors.background },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.guideSecondaryBtnText, { color: colors.text }]}>
                  {t('common.openSettings')}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => void onRetryLocation()}
              style={({ pressed }) => [
                styles.guideRetryBtn,
                { backgroundColor: colors.background },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.guideRetryBtnText}>{t('location.retryLocationBtn')}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Range expansion ticket area matching map.js:1040-1134 */}
      {activeRangeEffect ? (
        <View
          style={[
            styles.ticketStatusBox,
            {
              backgroundColor: isDark ? '#172554' : '#EFF6FF',
              borderColor: isDark ? '#1D4ED8' : '#BFDBFE',
            },
          ]}
        >
          <Text
            style={[
              styles.ticketStatusText,
              { color: isDark ? '#93C5FD' : '#1D4ED8' },
            ]}
          >
            {t('spotCard.rangeTicketActive', {
              mins: formatRemainingMinutes(rangeRemainingSec),
            })}
          </Text>
        </View>
      ) : canShowRangeTicketButton ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{
            disabled: isUsingRangeTicket,
            busy: isUsingRangeTicket,
          }}
          disabled={isUsingRangeTicket}
          onPress={handleUseRangeTicket}
          style={({ pressed }) => [
            styles.ticketUseButton,
            {
              backgroundColor: isDark ? '#1E293B' : '#FFFBEB',
              borderColor: isDark ? '#D97706' : '#F59E0B',
            },
            isUsingRangeTicket && styles.disabledTicketBtn,
            pressed && !isUsingRangeTicket && styles.pressed,
          ]}
        >
          {isUsingRangeTicket ? (
            <ActivityIndicator size="small" color={isDark ? '#FBBF24' : '#B45309'} />
          ) : (
            <Text
              style={[
                styles.ticketUseButtonText,
                { color: isDark ? '#FDE68A' : '#92400E' },
              ]}
            >
              {t('spotCard.rangeTicketUseBtn', { count: rangeTicketQty })}
            </Text>
          )}
        </Pressable>
      ) : null}

      {/* Compact inline route summary when a route for this spot is active/loading */}
      {isActiveRouteForSpot && inlineRouteSummary ? (
        <View
          style={[
            styles.inlineRouteBanner,
            {
              backgroundColor: isDark ? '#172554' : '#EFF6FF',
              borderColor: isDark ? '#1D4ED8' : '#BFDBFE',
            },
          ]}
        >
          {isRouteSearching ? (
            <ActivityIndicator size="small" color="#2563EB" style={styles.inlineRouteSpinner} />
          ) : null}
          <Text
            style={[
              styles.inlineRouteText,
              { color: isDark ? '#DBEAFE' : '#1E3A8A' },
            ]}
            numberOfLines={1}
          >
            {inlineRouteSummary}
          </Text>
          {activeRoute?.geojson ? (
            <Pressable
              accessibilityRole="button"
              onPress={onViewRoutePanel}
              hitSlop={6}
              style={({ pressed }) => [
                styles.inlineRouteViewBtn,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.inlineRouteViewBtnText}>{t('route.viewPanelBtn')}</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('route.clearA11y')}
            onPress={onClearRoute}
            hitSlop={8}
            style={({ pressed }) => [styles.inlineRouteClearBtn, pressed && styles.pressed]}
          >
            <SymbolView
              name={{ ios: 'xmark', android: 'close', web: 'close' }}
              tintColor={isDark ? '#93C5FD' : '#3B82F6'}
              size={12}
            />
          </Pressable>
        </View>
      ) : null}

      {/* Route search button matching Web createRouteSearchButton (map.js:469-497, 950) */}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{
          disabled: !isGpsAvailableForRoute,
          busy: isRouteSearching && isActiveRouteForSpot,
        }}
        onPress={() => void onSearchRoute(spot)}
        style={({ pressed }) => [
          styles.routeButton,
          isGpsAvailableForRoute
            ? {
                backgroundColor: isDark ? colors.backgroundElement : '#FFFFFF',
                borderColor: '#2563EB',
              }
            : {
                backgroundColor: isDark ? '#1E293B' : '#F1F5F9',
                borderColor: isDark ? '#334155' : '#CBD5E1',
              },
          pressed && styles.pressed,
        ]}
      >
        {isRouteSearching && isActiveRouteForSpot ? (
          <ActivityIndicator size="small" color="#2563EB" />
        ) : (
          <Text
            style={[
              styles.routeButtonText,
              {
                color: isGpsAvailableForRoute
                  ? isDark
                    ? '#60A5FA'
                    : '#2563EB'
                  : isDark
                    ? '#64748B'
                    : '#94A3B8',
              },
            ]}
            numberOfLines={1}
          >
            {isGpsAvailableForRoute ? t('route.searchButton') : t('route.gpsOffButton')}
          </Text>
        )}
      </Pressable>

      {/* Quiz CTA matching map.js:1136-1158 */}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !canChallenge && !canPeek }}
        disabled={!canChallenge && !canPeek}
        onPress={handleQuizPress}
        style={({ pressed }) => [
          styles.quizButton,
          canChallenge
            ? styles.quizButtonChallenge
            : canPeek
              ? styles.quizButtonPeek
              : { backgroundColor: isDark ? '#334155' : '#CBD5E1' },
          pressed && (canChallenge || canPeek) && styles.pressed,
        ]}
      >
        <Text
          style={[
            styles.quizButtonText,
            {
              color:
                canChallenge || canPeek
                  ? '#FFFFFF'
                  : isDark
                    ? '#94A3B8'
                    : '#64748B',
            },
          ]}
        >
          {canChallenge
            ? t('spotCard.ctaChallenge')
            : canPeek
              ? t('spotCard.ctaPeek')
              : t('spotCard.ctaLocked', { radius: effectiveAllowedRadiusM })}
        </Text>
      </Pressable>
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    maxWidth: 560,
    marginHorizontal: 'auto',
    maxHeight: '72%',
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    elevation: 8,
  },
  cardScroll: {
    flexGrow: 0,
  },
  cardContent: {
    padding: Spacing.three,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  badgeThumbWrapper: {
    flexShrink: 0,
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: '#10B981',
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 2,
  },
  badgeThumb: {
    width: '100%',
    height: '100%',
  },
  unacquiredPinIcon: {
    flexShrink: 0,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  acquiredPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  acquiredPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '500',
  },
  spotName: {
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 21,
  },
  areaText: {
    fontSize: 12,
  },
  closeButton: {
    flexShrink: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBox: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
  },
  statusText: {
    fontSize: 13,
    lineHeight: 18,
  },
  radiusNote: {
    fontSize: 11,
  },
  guideBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  guideText: {
    fontSize: 12,
    lineHeight: 17,
  },
  guideActions: {
    flexDirection: 'row',
    gap: 8,
  },
  guideSecondaryBtn: {
    flex: 1,
    minHeight: 34,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideSecondaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  guideRetryBtn: {
    flex: 1,
    minHeight: 34,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideRetryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  ticketStatusBox: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  ticketStatusText: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  ticketUseButton: {
    minHeight: 38,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ticketUseButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  disabledTicketBtn: {
    opacity: 0.6,
  },
  inlineRouteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 6,
  },
  inlineRouteSpinner: {
    transform: [{ scale: 0.78 }],
  },
  inlineRouteText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  inlineRouteViewBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  inlineRouteViewBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  inlineRouteClearBtn: {
    padding: 2,
  },
  routeButton: {
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  routeButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  quizButton: {
    minHeight: 44,
    paddingVertical: 6,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  quizButtonChallenge: {
    backgroundColor: '#2563EB',
  },
  quizButtonPeek: {
    backgroundColor: '#0284C7',
  },
  quizButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
