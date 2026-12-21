import { memo, useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { usePrefectureProgressDetail } from '@/hooks/use-mypage';
import { useI18n } from '@/i18n';
import { clampProgressPercent } from '@/lib/mypage-api';
import type { MypagePrefectureSummary, MypageSpotDetail } from '@/types/mypage';

export interface PrefectureProgressCardProps {
  prefectures: readonly MypagePrefectureSummary[];
  openPrefectures: ReadonlySet<string>;
  onTogglePrefecture: (prefName: string) => void;
}

interface RegionGroup {
  region: string;
  items: MypagePrefectureSummary[];
}

interface SpotProgressCardProps {
  spot: MypageSpotDetail;
  isDark: boolean;
}

const SpotProgressCard = memo(function SpotProgressCard({
  spot,
  isDark,
}: SpotProgressCardProps) {
  const { t } = useI18n();
  const statusKind = spot.passed
    ? 'pass'
    : spot.answered_count > 0
      ? 'retry'
      : 'unattempted';

  const statusText =
    statusKind === 'pass'
      ? t('mypage.statusPass')
      : statusKind === 'retry'
        ? t('mypage.statusRetry')
        : t('mypage.statusUnattempted');

  const badgeColors =
    statusKind === 'pass'
      ? {
          bg: isDark ? '#064E3B' : '#ECFDF5',
          text: isDark ? '#6EE7B7' : '#059669',
        }
      : statusKind === 'retry'
        ? {
            bg: isDark ? '#451A03' : '#FEF3C7',
            text: isDark ? '#FCD34D' : '#B45309',
          }
        : {
            bg: isDark ? '#334155' : '#E2E8F0',
            text: isDark ? '#CBD5E1' : '#475569',
          };

  const cardBg = isDark ? '#1E293B' : '#FFFFFF';
  const cardBorder = isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)';
  const textMain = isDark ? '#F1F5F9' : '#0B1C30';
  const textSub = isDark ? '#94A3B8' : '#45464E';
  const primaryBlue = isDark ? '#60A5FA' : '#0051D5';
  const footerBorder = isDark ? '#334155' : '#F1F5F9';

  return (
    <View style={[styles.spotCard, { backgroundColor: cardBg, borderColor: cardBorder }]}>
      <View style={styles.spotCardTop}>
        <View style={styles.spotTitleWrap}>
          <Text style={[styles.spotTitle, { color: textMain }]}>{spot.spot_name}</Text>
          {spot.city ? (
            <Text style={[styles.spotCity, { color: textSub }]}>{spot.city}</Text>
          ) : null}
        </View>
        <View style={[styles.passBadge, { backgroundColor: badgeColors.bg }]}>
          <Text style={[styles.passBadgeText, { color: badgeColors.text }]}>{statusText}</Text>
        </View>
      </View>

      <View style={styles.quizResultsRow}>
        {(spot.quizzes ?? []).map((q) => {
          const qColors = q.is_correct
            ? {
                bg: isDark ? '#064E3B' : '#ECFDF5',
                border: isDark ? '#10B981' : '#6EE7B7',
                text: isDark ? '#6EE7B7' : '#059669',
                label: t('mypage.qCorrect', { order: q.question_order }),
              }
            : q.answered
              ? {
                  bg: isDark ? '#450A0A' : '#FEE2E2',
                  border: isDark ? '#B91C1C' : '#FCA5A5',
                  text: isDark ? '#FCA5A5' : '#DC2626',
                  label: t('mypage.qWrong', { order: q.question_order }),
                }
              : {
                  bg: isDark ? '#0F172A' : '#F1F5F9',
                  border: isDark ? '#475569' : '#CBD5E1',
                  text: isDark ? '#94A3B8' : '#64748B',
                  label: t('mypage.qUnanswered', { order: q.question_order }),
                };

          return (
            <View
              key={`${spot.spot_id}-q-${q.quiz_id}-${q.question_order}`}
              style={[
                styles.qBadge,
                { backgroundColor: qColors.bg, borderColor: qColors.border },
              ]}
            >
              <Text style={[styles.qBadgeText, { color: qColors.text }]}>{qColors.label}</Text>
            </View>
          );
        })}

        <Text style={[styles.qSummary, { color: textSub }]}>
          {t('mypage.spotQuizSummary', {
            total: spot.total_count,
            correct: spot.correct_count,
          })}
        </Text>
      </View>

      <View style={[styles.spotCardFooter, { borderTopColor: footerBorder }]}>
        <Text style={[styles.spotFooterText, { color: textSub }]}>
          {t('mypage.scorePrefix')}
          <Text style={[styles.scoreHighlight, { color: primaryBlue }]}>
            {t('mypage.scorePoints', { score: spot.score })}
          </Text>
          {t('mypage.scoreOutOf')}
        </Text>
        <Text style={[styles.spotFooterText, { color: textSub }]}>・</Text>
        <Text style={[styles.spotFooterText, { color: textSub }]}>
          {t('mypage.achievedCount', { count: spot.achieved_count })}
        </Text>
        <Text style={[styles.spotFooterText, { color: textSub }]}>・</Text>
        <Text style={[styles.spotFooterText, { color: textSub }]}>
          {t('mypage.takenCount', { count: spot.taken_count })}
        </Text>
      </View>
    </View>
  );
});

interface PrefectureDetailSectionProps {
  prefecture: string;
  isDark: boolean;
}

const PrefectureDetailSection = memo(function PrefectureDetailSection({
  prefecture,
  isDark,
}: PrefectureDetailSectionProps) {
  const { t } = useI18n();
  const { data, isLoading, isError, refetch } = usePrefectureProgressDetail(prefecture, true);

  const surfaceBg = isDark ? '#0F172A' : '#F8F9FF';
  const borderLight = isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)';
  const textMain = isDark ? '#F1F5F9' : '#0B1C30';
  const textSub = isDark ? '#94A3B8' : '#45464E';
  const secondary = isDark ? '#3B82F6' : '#0051D5';

  if (isLoading && !data) {
    return (
      <View style={[styles.prefDetails, { backgroundColor: surfaceBg, borderTopColor: borderLight }]}>
        <View style={styles.detailLoadingBox}>
          <ActivityIndicator size="small" color={secondary} />
          <Text style={[styles.detailLoadingText, { color: textSub }]}>
            {t('mypage.prefLoadingDetail')}
          </Text>
        </View>
      </View>
    );
  }

  if (isError && !data) {
    return (
      <View style={[styles.prefDetails, { backgroundColor: surfaceBg, borderTopColor: borderLight }]}>
        <View
          style={[
            styles.detailErrorBox,
            { backgroundColor: isDark ? '#450A0A' : '#FEF2F2' },
          ]}
        >
          <Text style={[styles.detailErrorText, { color: isDark ? '#FCA5A5' : '#DC2626' }]}>
            {t('mypage.prefDetailError')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.retry')}
            onPress={() => void refetch()}
            style={({ pressed }) => [
              styles.retryBtn,
              { backgroundColor: secondary },
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.retryBtnText}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const spots = data?.spots ?? [];
  if (spots.length === 0) {
    return (
      <View style={[styles.prefDetails, { backgroundColor: surfaceBg, borderTopColor: borderLight }]}>
        <Text style={[styles.detailEmptyText, { color: textSub }]}>
          {t('mypage.prefEmptyDetail')}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.prefDetails, { backgroundColor: surfaceBg, borderTopColor: borderLight }]}>
      <Text style={[styles.detailsHeader, { color: textMain }]}>
        {t('mypage.prefHeaderInfo', {
          name: prefecture,
          total: data?.total_quizzes ?? 0,
          correct: data?.correct_quizzes ?? 0,
        })}
      </Text>
      <View style={styles.spotList}>
        {spots.map((spot) => (
          <SpotProgressCard key={spot.spot_id} spot={spot} isDark={isDark} />
        ))}
      </View>
    </View>
  );
});

/**
 * Reproduces Web `html/mypage.html` `#prefectureProgressCard` and
 * `html/script/mypage/script.js` (`renderMypageProgress` lines 626-699, `buildPrefectureDetailHtml`,
 * `buildSpotCardsHtml`): region-grouped prefecture rows with lazy-loaded spot/quiz progress cards.
 */
export const PrefectureProgressCard = memo(function PrefectureProgressCard({
  prefectures,
  openPrefectures,
  onTogglePrefecture,
}: PrefectureProgressCardProps) {
  const isDark = useColorScheme() === 'dark';
  const { t, localizeRegion } = useI18n();

  const regionGroups = useMemo<RegionGroup[]>(() => {
    const groups: RegionGroup[] = [];
    const groupMap = new Map<string, RegionGroup>();

    for (const pref of prefectures) {
      const regionKey = String(pref.region || 'その他');
      let group = groupMap.get(regionKey);
      if (!group) {
        group = { region: regionKey, items: [] };
        groupMap.set(regionKey, group);
        groups.push(group);
      }
      group.items.push(pref);
    }
    return groups;
  }, [prefectures]);

  const palette = useMemo(
    () => ({
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      borderLight: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      openBorder: isDark ? '#3B82F6' : 'rgba(0, 81, 213, 0.35)',
      openRowBg: isDark ? '#172554' : '#EFF4FF',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      secondary: isDark ? '#60A5FA' : '#0051D5',
      secondarySolid: isDark ? '#3B82F6' : '#0051D5',
      spotPillBg: isDark ? '#064E3B' : '#ECFDF5',
      spotPillBorder: isDark ? '#10B981' : '#6EE7B7',
      spotPillText: isDark ? '#6EE7B7' : '#059669',
      ratePillBg: isDark ? '#172554' : '#EFF4FF',
      ratePillText: isDark ? '#93C5FD' : '#0051D5',
      trackBg: isDark ? '#334155' : '#E2E8F0',
    }),
    [isDark]
  );

  if (prefectures.length === 0) {
    return null;
  }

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
      <View style={[styles.sectionHeader, { borderBottomColor: palette.borderLight }]}>
        <Text style={[styles.sectionTitle, { color: palette.textMain }]}>
          {t('mypage.prefListTitle')}
        </Text>
      </View>

      {regionGroups.map((group) => (
        <View key={group.region} style={styles.regionGroup}>
          <View style={styles.regionGroupHeader}>
            <Text style={[styles.regionGroupTitle, { color: palette.secondary }]}>
              {localizeRegion(group.region)}
            </Text>
            <Text style={[styles.regionGroupCount, { color: palette.textSub }]}>
              {t('mypage.prefCount', { count: group.items.length })}
            </Text>
          </View>

          {group.items.map((pref) => {
            const prefName = String(pref.prefecture || '');
            const isOpen = openPrefectures.has(prefName);
            const prefQuizRate = clampProgressPercent(pref.quiz_rate);
            const toggleLabel = isOpen ? t('common.close') : t('common.open');

            return (
              <View
                key={prefName}
                style={[
                  styles.prefItem,
                  {
                    backgroundColor: palette.cardBg,
                    borderColor: isOpen ? palette.openBorder : palette.borderLight,
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  accessibilityLabel={`${prefName} ${toggleLabel}`}
                  onPress={() => onTogglePrefecture(prefName)}
                  style={({ pressed }) => [
                    styles.prefRow,
                    isOpen && { backgroundColor: palette.openRowBg },
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.prefRowTop}>
                    <View style={styles.prefTitleGroup}>
                      <Text style={styles.pinIcon} aria-hidden>
                        📍
                      </Text>
                      <Text
                        style={[
                          styles.prefName,
                          { color: isOpen ? palette.secondary : palette.textMain },
                        ]}
                      >
                        {prefName}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.togglePill,
                        { backgroundColor: palette.secondarySolid },
                      ]}
                    >
                      <Text style={styles.togglePillText}>{toggleLabel}</Text>
                    </View>
                  </View>

                  <View style={styles.prefStatsRow}>
                    <View
                      style={[
                        styles.spotPill,
                        {
                          backgroundColor: palette.spotPillBg,
                          borderColor: palette.spotPillBorder,
                        },
                      ]}
                    >
                      <Text style={[styles.spotPillText, { color: palette.spotPillText }]}>
                        {t('mypage.prefSpotPill', {
                          earned: pref.earned_spots ?? 0,
                          total: pref.total_spots ?? 0,
                        })}
                      </Text>
                    </View>

                    <View
                      style={[styles.ratePill, { backgroundColor: palette.ratePillBg }]}
                    >
                      <Text style={[styles.ratePillText, { color: palette.ratePillText }]}>
                        {t('mypage.prefRatePill', {
                          correct: pref.correct_quizzes ?? 0,
                          total: pref.total_quizzes ?? 0,
                          rate: prefQuizRate,
                        })}
                      </Text>
                    </View>
                  </View>

                  <View style={[styles.progressTrack, { backgroundColor: palette.trackBg }]}>
                    <View
                      style={[
                        styles.progressFill,
                        {
                          width: `${prefQuizRate}%`,
                          backgroundColor: palette.secondarySolid,
                        },
                      ]}
                    />
                  </View>
                </Pressable>

                {isOpen ? (
                  <PrefectureDetailSection prefecture={prefName} isDark={isDark} />
                ) : null}
              </View>
            );
          })}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 16,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  sectionHeader: {
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  regionGroup: {
    gap: 10,
  },
  regionGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    paddingVertical: 2,
  },
  regionGroupTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  regionGroupCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  prefItem: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  prefRow: {
    paddingVertical: 13,
    paddingHorizontal: 14,
    gap: 10,
  },
  prefRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  prefTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  pinIcon: {
    fontSize: 14,
  },
  prefName: {
    fontSize: 15,
    fontWeight: '700',
  },
  togglePill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  togglePillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  prefStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  spotPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  spotPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  ratePill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  ratePillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  progressTrack: {
    width: '100%',
    height: 7,
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
  },
  prefDetails: {
    borderTopWidth: 1,
    padding: 12,
    gap: 12,
  },
  detailsHeader: {
    fontSize: 13,
    fontWeight: '700',
  },
  detailLoadingBox: {
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  detailLoadingText: {
    fontSize: 13,
    fontWeight: '600',
  },
  detailEmptyText: {
    paddingVertical: 14,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
  },
  detailErrorBox: {
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    gap: 10,
  },
  detailErrorText: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  spotList: {
    gap: 10,
  },
  spotCard: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  spotCardTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  spotTitleWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  spotTitle: {
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 19,
  },
  spotCity: {
    fontSize: 12,
    fontWeight: '500',
  },
  passBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    flexShrink: 0,
  },
  passBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  quizResultsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  qBadge: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  qBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  qSummary: {
    fontSize: 12,
    fontWeight: '600',
  },
  spotCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 6,
    borderTopWidth: 1,
  },
  spotFooterText: {
    fontSize: 12,
  },
  scoreHighlight: {
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
