import { memo, useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';

import { useI18n } from '@/i18n';
import type { AchievementsData } from '@/types/mypage';

export interface AchievementsSectionCardProps {
  achievements: AchievementsData | null;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}

function chunkItems<T>(items: readonly T[], columns: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
}

/**
 * Displays the user's cumulative-clear achievement tiers fetched from the server-side
 * aggregated endpoint (`GET /api/achievements.php`), whose single source of truth is
 * `progressAchievementThresholds()` in `html/api/lib/progress.php`.
 */
export const AchievementsSectionCard = memo(function AchievementsSectionCard({
  achievements,
  isLoading,
  isError,
  onRetry,
}: AchievementsSectionCardProps) {
  const isDark = useColorScheme() === 'dark';
  const { width: windowWidth } = useWindowDimensions();
  const columns = windowWidth >= 680 ? 4 : 2;
  const { t, localeTag } = useI18n();

  const clearedSpots = achievements?.clearedSpots ?? 0;
  const tiers = useMemo(() => achievements?.tiers ?? [], [achievements?.tiers]);
  const nextTier = achievements?.nextTier ?? null;
  const rows = useMemo(() => chunkItems(tiers, columns), [tiers, columns]);

  const reachedCount = useMemo(
    () => tiers.filter((tier) => tier.achieved).length,
    [tiers]
  );

  const palette = useMemo(
    () => ({
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      borderLight: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      secondary: isDark ? '#3B82F6' : '#0051D5',
      secondarySoftBg: isDark ? '#172554' : '#EFF4FF',
      reachedBg: isDark ? '#064E3B' : '#ECFDF5',
      reachedBorder: isDark ? '#10B981' : '#6EE7B7',
      reachedText: isDark ? '#6EE7B7' : '#059669',
      nextBg: isDark ? '#172554' : '#EFF4FF',
      nextBorder: isDark ? '#3B82F6' : '#93C5FD',
      lockedBg: isDark ? '#0F172A' : '#F8FAFC',
      lockedBorder: isDark ? '#334155' : '#E2E8F0',
      trackBg: isDark ? '#334155' : '#E2E8F0',
      errorBg: isDark ? '#450A0A' : '#FEF2F2',
      errorBorder: isDark ? '#991B1B' : '#FCA5A5',
      errorText: isDark ? '#FCA5A5' : '#DC2626',
    }),
    [isDark]
  );

  if (isLoading && !achievements) {
    return (
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={t('common.loadingA11y')}
        style={[
          styles.card,
          {
            backgroundColor: palette.cardBg,
            borderColor: palette.cardBorder,
          },
        ]}
      >
        <View style={[styles.header, { borderBottomColor: palette.borderLight }]}>
          <Text style={[styles.title, { color: palette.textMain }]}>
            {t('mypage.achievementsTitle')}
          </Text>
        </View>
        <View style={styles.centeredBox}>
          <ActivityIndicator size="small" color={palette.secondary} />
          <Text style={[styles.loadingText, { color: palette.textSub }]}>
            {t('common.loading')}
          </Text>
        </View>
      </View>
    );
  }

  if (isError && !achievements) {
    return (
      <View
        accessibilityRole="alert"
        style={[
          styles.card,
          {
            backgroundColor: palette.cardBg,
            borderColor: palette.cardBorder,
          },
        ]}
      >
        <View style={[styles.header, { borderBottomColor: palette.borderLight }]}>
          <Text style={[styles.title, { color: palette.textMain }]}>
            {t('mypage.achievementsTitle')}
          </Text>
        </View>
        <View
          style={[
            styles.errorBox,
            {
              backgroundColor: palette.errorBg,
              borderColor: palette.errorBorder,
            },
          ]}
        >
          <Text style={[styles.errorText, { color: palette.errorText }]}>
            {t('mypage.progressLoadError')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.reload')}
            onPress={onRetry}
            style={({ pressed }) => [
              styles.reloadBtn,
              { backgroundColor: palette.secondary },
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.reloadBtnText}>{t('common.reload')}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!achievements) {
    return null;
  }

  const nextProgressPct =
    nextTier && nextTier.threshold > 0
      ? Math.max(0, Math.min(100, Math.round((clearedSpots / nextTier.threshold) * 100)))
      : 100;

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
      <View style={[styles.header, { borderBottomColor: palette.borderLight }]}>
        <Text style={[styles.title, { color: palette.textMain }]}>
          {t('mypage.achievementsTitle')}
        </Text>
        <View style={[styles.countBadge, { backgroundColor: palette.secondarySoftBg }]}>
          <Text style={[styles.countBadgeText, { color: palette.secondary }]}>
            {t('mypage.achievementsCount', { reached: reachedCount, total: tiers.length })}
          </Text>
        </View>
      </View>

      <View
        style={[
          styles.summaryBanner,
          {
            backgroundColor: palette.lockedBg,
            borderColor: palette.borderLight,
          },
        ]}
      >
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryText, { color: palette.textMain }]}>
            {nextTier
              ? t('mypage.achievementsNext', {
                  threshold: nextTier.threshold.toLocaleString(localeTag),
                  remaining: nextTier.remaining.toLocaleString(localeTag),
                })
              : t('mypage.achievementsAllReached')}
          </Text>
          <Text style={[styles.summaryCount, { color: palette.secondary }]}>
            {t('mypage.achievementsCurrent', { count: clearedSpots.toLocaleString(localeTag) })}
          </Text>
        </View>
        {nextTier ? (
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: nextProgressPct }}
            style={[styles.track, { backgroundColor: palette.trackBg }]}
          >
            <View
              style={[
                styles.trackFill,
                { width: `${nextProgressPct}%`, backgroundColor: palette.secondary },
              ]}
            />
          </View>
        ) : null}
      </View>

      <View style={styles.grid}>
        {rows.map((row, rowIndex) => (
          <View key={`tier-row-${rowIndex}`} style={styles.gridRow}>
            {row.map((tier) => {
              const isNextTarget =
                !tier.achieved && nextTier !== null && tier.threshold === nextTier.threshold;
              const tileBg = tier.achieved
                ? palette.reachedBg
                : isNextTarget
                  ? palette.nextBg
                  : palette.lockedBg;
              const tileBorder = tier.achieved
                ? palette.reachedBorder
                : isNextTarget
                  ? palette.nextBorder
                  : palette.lockedBorder;
              const statusLabel = tier.achieved
                ? t('mypage.achievementsReached')
                : isNextTarget && nextTier
                  ? t('mypage.achievementsRemaining', { remaining: nextTier.remaining })
                  : t('mypage.achievementsLocked');
              const statusColor = tier.achieved
                ? palette.reachedText
                : isNextTarget
                  ? palette.secondary
                  : palette.textSub;

              return (
                <View
                  key={tier.threshold}
                  accessible
                  accessibilityLabel={t('mypage.achievementsTileA11y', {
                    threshold: tier.threshold,
                    bonus: tier.bonus_xp,
                    status: statusLabel,
                  })}
                  style={[
                    styles.tierTile,
                    {
                      backgroundColor: tileBg,
                      borderColor: tileBorder,
                    },
                  ]}
                >
                  <View style={styles.tierTop}>
                    <Text style={[styles.tierThreshold, { color: palette.textMain }]}>
                      {t('mypage.achievementsTileUnit', {
                        threshold: tier.threshold.toLocaleString(localeTag),
                      })}
                    </Text>
                    <Text style={[styles.tierStatus, { color: statusColor }]}>{statusLabel}</Text>
                  </View>
                  <Text
                    style={[
                      styles.tierBonus,
                      { color: tier.achieved ? palette.reachedText : palette.textSub },
                    ]}
                  >
                    +{tier.bonus_xp.toLocaleString(localeTag)} XP
                  </Text>
                </View>
              );
            })}

            {Array.from({ length: columns - row.length }).map((_, padIndex) => (
              <View key={`tier-pad-${rowIndex}-${padIndex}`} style={styles.tileSpacer} />
            ))}
          </View>
        ))}
      </View>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  centeredBox: {
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13,
    fontWeight: '600',
  },
  errorBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 16,
    alignItems: 'center',
    gap: 10,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  reloadBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    minWidth: 88,
    alignItems: 'center',
  },
  reloadBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
  countBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  countBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  summaryBanner: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  summaryText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  summaryCount: {
    fontSize: 12,
    fontWeight: '700',
  },
  track: {
    width: '100%',
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: 999,
  },
  grid: {
    gap: 10,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  tierTile: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 4,
  },
  tileSpacer: {
    flex: 1,
  },
  tierTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  tierThreshold: {
    fontSize: 14,
    fontWeight: '700',
  },
  tierStatus: {
    fontSize: 11,
    fontWeight: '700',
  },
  tierBonus: {
    fontSize: 12,
    fontWeight: '600',
  },
});
