import { memo, useMemo } from 'react';
import { StyleSheet, Text, useColorScheme, useWindowDimensions, View } from 'react-native';

import { useI18n } from '@/i18n';
import { computeAchievementTiers } from '@/lib/mypage-api';
import type { AchievementTierState } from '@/types/mypage';

export interface AchievementsSectionCardProps {
  clearedSpots: number;
}

function chunkItems<T>(items: readonly T[], columns: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
}

/**
 * Displays the 8 cumulative-clear achievement tiers defined by `html/api/lib/progress.php`
 * (`progressAchievementThresholds`: 10/30/50/100/200/300/500/1000 cleared spots ->
 * +100/+200/+300/+500/+800/+1200/+2000/+5000 XP), computing each tier's reached/next/locked
 * state from the signed-in user's `national.earned_spots`.
 */
export const AchievementsSectionCard = memo(function AchievementsSectionCard({
  clearedSpots,
}: AchievementsSectionCardProps) {
  const isDark = useColorScheme() === 'dark';
  const { width: windowWidth } = useWindowDimensions();
  const columns = windowWidth >= 680 ? 4 : 2;
  const { t, localeTag } = useI18n();

  const tiers = useMemo(() => computeAchievementTiers(clearedSpots), [clearedSpots]);
  const rows = useMemo(() => chunkItems(tiers, columns), [tiers, columns]);

  const reachedCount = useMemo(
    () => tiers.filter((tier) => tier.reached).length,
    [tiers]
  );

  const nextTarget = useMemo<AchievementTierState | null>(
    () => tiers.find((tier) => tier.isNextTarget) ?? null,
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
    }),
    [isDark]
  );

  const nextProgressPct = nextTarget
    ? Math.max(0, Math.min(100, Math.round((clearedSpots / nextTarget.threshold) * 100)))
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
            {nextTarget
              ? t('mypage.achievementsNext', {
                  threshold: nextTarget.threshold.toLocaleString(localeTag),
                  remaining: nextTarget.remaining.toLocaleString(localeTag),
                })
              : t('mypage.achievementsAllReached')}
          </Text>
          <Text style={[styles.summaryCount, { color: palette.secondary }]}>
            {t('mypage.achievementsCurrent', { count: clearedSpots.toLocaleString(localeTag) })}
          </Text>
        </View>
        {nextTarget ? (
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
              const tileBg = tier.reached
                ? palette.reachedBg
                : tier.isNextTarget
                  ? palette.nextBg
                  : palette.lockedBg;
              const tileBorder = tier.reached
                ? palette.reachedBorder
                : tier.isNextTarget
                  ? palette.nextBorder
                  : palette.lockedBorder;
              const statusLabel = tier.reached
                ? t('mypage.achievementsReached')
                : tier.isNextTarget
                  ? t('mypage.achievementsRemaining', { remaining: tier.remaining })
                  : t('mypage.achievementsLocked');
              const statusColor = tier.reached
                ? palette.reachedText
                : tier.isNextTarget
                  ? palette.secondary
                  : palette.textSub;

              return (
                <View
                  key={tier.threshold}
                  accessible
                  accessibilityLabel={t('mypage.achievementsTileA11y', {
                    threshold: tier.threshold,
                    bonus: tier.bonusXp,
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
                      { color: tier.reached ? palette.reachedText : palette.textSub },
                    ]}
                  >
                    +{tier.bonusXp.toLocaleString(localeTag)} XP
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
