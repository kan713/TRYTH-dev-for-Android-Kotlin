import { memo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { useI18n } from '@/i18n';
import { clampProgressPercent } from '@/lib/mypage-api';
import type { MypageNationalSummary } from '@/types/mypage';

export interface NationalSummaryCardProps {
  national: MypageNationalSummary | null;
  hasPrefectures: boolean;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}

/**
 * Reproduces Web `html/mypage.html` `#nationalSummaryCard` and
 * `html/script/mypage/script.js` (`renderMypageProgress`, lines 573-625).
 */
export const NationalSummaryCard = memo(function NationalSummaryCard({
  national,
  hasPrefectures,
  isLoading,
  isError,
  onRetry,
}: NationalSummaryCardProps) {
  const { width: windowWidth } = useWindowDimensions();
  const isTwoColumn = windowWidth >= 520;
  const { t } = useI18n();

  if (isLoading && !national) {
    return (
      <View
        style={styles.heroCard}
        accessibilityRole="progressbar"
        accessibilityLabel={t('common.loadingA11y')}
      >
        <View style={styles.centeredBox}>
          <ActivityIndicator size="small" color="#FFFFFF" />
          <Text style={styles.loadingText}>{t('common.loading')}</Text>
        </View>
      </View>
    );
  }

  if (isError && !national) {
    return (
      <View style={styles.errorCard} accessibilityRole="alert">
        <Text style={styles.errorText}>{t('mypage.progressLoadError')}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.reload')}
          onPress={onRetry}
          style={({ pressed }) => [styles.reloadBtn, pressed && styles.pressed]}
        >
          <Text style={styles.reloadBtnText}>{t('common.reload')}</Text>
        </Pressable>
      </View>
    );
  }

  if (!national || (!hasPrefectures && national.total_spots === 0)) {
    return (
      <View style={styles.heroCard}>
        <Text style={styles.emptyText}>{t('mypage.progressEmpty')}</Text>
      </View>
    );
  }

  const spotRate = clampProgressPercent(national.spot_rate);
  const quizRate = clampProgressPercent(national.quiz_rate);

  return (
    <View style={styles.heroCard}>
      <Text style={styles.title}>{t('mypage.nationalTitle')}</Text>

      <View style={[styles.kpiGrid, isTwoColumn && styles.kpiGridRow]}>
        <View style={[styles.kpiBox, isTwoColumn && styles.kpiBoxHalf]}>
          <Text style={styles.kpiLabel}>{t('mypage.earnedSpotsLabel')}</Text>
          <View style={styles.kpiRow}>
            <Text style={styles.kpiValue}>
              {Number(national.earned_spots || 0)} / {Number(national.total_spots || 0)}
            </Text>
            <Text style={styles.kpiRate}>{spotRate}%</Text>
          </View>
        </View>

        <View style={[styles.kpiBox, isTwoColumn && styles.kpiBoxHalf]}>
          <Text style={styles.kpiLabel}>{t('mypage.correctQuizzesLabel')}</Text>
          <View style={styles.kpiRow}>
            <Text style={styles.kpiValue}>
              {Number(national.correct_quizzes || 0)} / {Number(national.total_quizzes || 0)}
            </Text>
            <Text style={styles.kpiRate}>{quizRate}%</Text>
          </View>
        </View>
      </View>

      <View style={styles.progressWrap}>
        <View style={styles.progressMeta}>
          <Text style={styles.progressLabel}>{t('mypage.overallProgressLabel')}</Text>
          <Text style={styles.progressPercent}>{quizRate}%</Text>
        </View>
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 0, max: 100, now: quizRate }}
          style={styles.progressTrack}
        >
          <View style={[styles.progressFill, { width: `${quizRate}%` }]} />
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  heroCard: {
    width: '100%',
    backgroundColor: '#1E2A4A',
    borderRadius: 20,
    padding: 18,
    gap: 14,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 18,
    elevation: 4,
  },
  centeredBox: {
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 13,
    fontWeight: '600',
  },
  emptyText: {
    paddingVertical: 14,
    textAlign: 'center',
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 13,
    fontWeight: '600',
  },
  errorCard: {
    width: '100%',
    backgroundColor: '#FEF2F2',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    padding: 20,
    alignItems: 'center',
    gap: 10,
  },
  errorText: {
    color: '#DC2626',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  reloadBtn: {
    backgroundColor: '#0051D5',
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
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  kpiGrid: {
    gap: 12,
  },
  kpiGridRow: {
    flexDirection: 'row',
  },
  kpiBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    gap: 6,
  },
  kpiBoxHalf: {
    flex: 1,
  },
  kpiLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.86)',
  },
  kpiRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  kpiRate: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FBBF24',
  },
  progressWrap: {
    gap: 6,
  },
  progressMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  progressLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.9)',
  },
  progressPercent: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  progressTrack: {
    width: '100%',
    height: 8,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: '#6EE7B7',
  },
  pressed: {
    opacity: 0.8,
  },
});
