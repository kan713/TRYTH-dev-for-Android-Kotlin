import { LinearGradient } from 'expo-linear-gradient';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  useColorScheme,
  View,
  type ListRenderItemInfo,
} from 'react-native';

import { NicknameModal } from '@/components/ranking/NicknameModal';
import { MaxContentWidth } from '@/constants/theme';
import { useRanking, useSaveRankingNickname } from '@/hooks/use-ranking';
import { useI18n, type TranslationKey } from '@/i18n';
import { ApiError } from '@/lib/api';
import {
  DEFAULT_RANKING_LIMIT,
  isRankingMetricAllowed,
  RANKING_METRICS,
  RANKING_PERIODS,
  resolveMetricForPeriod,
} from '@/lib/ranking-api';
import type { RankingMetric, RankingPeriod, RankingRow } from '@/types/ranking';

const PERIOD_ACTIVE_GRADIENT = ['#13805B', '#0E6648'] as const;
const HERO_GRADIENT = ['#059669', '#0F766E'] as const;

const PERIOD_LABEL_KEYS: Readonly<Record<RankingPeriod, TranslationKey>> = {
  total: 'ranking.periodTotal',
  weekly: 'ranking.periodWeekly',
  daily: 'ranking.periodDaily',
};

const METRIC_LABEL_KEYS: Readonly<Record<RankingMetric, TranslationKey>> = {
  level: 'ranking.metricLevel',
  stamps: 'ranking.metricStamps',
  steps: 'ranking.metricSteps',
};

/**
 * Full Ranking screen (follow-up #346 port of Web PR #346):
 * - Two tab rows: period (`total` / `weekly` / `daily`) and metric (`level` / `stamps` / `steps`).
 * - Disables invalid period × metric combinations (`weekly` / `daily` disallow `level`) and
 *   resets the metric to the first allowed one when switching periods.
 * - Shows a note explaining why Weekly and Daily rankings exclude Level.
 * - Fetches `GET /api/ranking.php?period=...&metric=...&limit=50` via `useRanking`.
 * - Renders rank (🥇/🥈/🥉 or `{{rank}}位`), nickname (+ `（あなた）` when `isMe`), and
 *   metric-formatted value (`Lv {value}`, `{value}個`, `{value}歩`).
 * - Prompts the first-time nickname registration modal when `my_nickname` is `null`.
 */
export default function RankingScreen() {
  const isDark = useColorScheme() === 'dark';
  const { t, localeTag } = useI18n();

  const [period, setPeriod] = useState<RankingPeriod>('total');
  const [metric, setMetric] = useState<RankingMetric>('level');
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const [isNicknameModalOpen, setIsNicknameModalOpen] = useState(false);

  const rankingQuery = useRanking(period, metric, DEFAULT_RANKING_LIMIT);
  const saveNicknameMutation = useSaveRankingNickname();
  const lastPromptedUpdateRef = useRef<number>(0);
  const nicknameModalDismissedRef = useRef(false);

  const refetchRanking = rankingQuery.refetch;

  useEffect(() => {
    if (!rankingQuery.data || rankingQuery.isError) {
      return;
    }
    if (rankingQuery.data.myNickname !== null) {
      return;
    }
    if (
      !nicknameModalDismissedRef.current &&
      rankingQuery.dataUpdatedAt > 0 &&
      lastPromptedUpdateRef.current !== rankingQuery.dataUpdatedAt
    ) {
      lastPromptedUpdateRef.current = rankingQuery.dataUpdatedAt;
      // Server response (my_nickname null) prompts first-time registration once per fetch.
      setIsNicknameModalOpen(true);
    }
  }, [rankingQuery.data, rankingQuery.dataUpdatedAt, rankingQuery.isError]);

  const handleSelectPeriod = useCallback(
    (nextPeriod: RankingPeriod) => {
      const nextMetric = resolveMetricForPeriod(nextPeriod, metric);
      if (nextPeriod === period && nextMetric === metric) {
        void refetchRanking();
        return;
      }
      setPeriod(nextPeriod);
      setMetric(nextMetric);
    },
    [metric, period, refetchRanking]
  );

  const handleSelectMetric = useCallback(
    (nextMetric: RankingMetric) => {
      if (!isRankingMetricAllowed(period, nextMetric)) {
        return;
      }
      if (nextMetric === metric) {
        void refetchRanking();
        return;
      }
      setMetric(nextMetric);
    },
    [metric, period, refetchRanking]
  );

  const handlePullRefresh = useCallback(async () => {
    setIsManualRefreshing(true);
    try {
      await refetchRanking();
    } finally {
      setIsManualRefreshing(false);
    }
  }, [refetchRanking]);

  const handleSubmitNickname = useCallback(
    async (rawNickname: string) => {
      const outcome = await saveNicknameMutation.mutateAsync(rawNickname);
      if (outcome.ok) {
        setIsNicknameModalOpen(false);
        await refetchRanking();
      }
      return outcome;
    },
    [refetchRanking, saveNicknameMutation]
  );

  const handleDismissNicknameModal = useCallback(() => {
    if (saveNicknameMutation.isPending) return;
    nicknameModalDismissedRef.current = true;
    setIsNicknameModalOpen(false);
  }, [saveNicknameMutation.isPending]);

  const palette = useMemo(
    () => ({
      pageBg: isDark ? '#0F172A' : '#F8F9FF',
      tabsBarBg: isDark ? '#0F172A' : '#F8F9FF',
      tabsBarBorder: isDark ? '#1E293B' : 'rgba(226, 232, 240, 0.8)',
      periodTrackBg: isDark ? '#064E3B' : '#E8F3EE',
      periodTrackBorder: isDark ? 'rgba(52, 211, 153, 0.25)' : 'rgba(19, 128, 91, 0.18)',
      periodInactiveText: isDark ? 'rgba(167, 243, 208, 0.85)' : 'rgba(19, 128, 91, 0.78)',
      periodInactivePressedBg: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.6)',
      metricActiveBg: '#13805B',
      metricActiveBorder: '#13805B',
      metricInactiveBg: isDark ? '#1E293B' : '#FFFFFF',
      metricInactiveBorder: isDark ? 'rgba(52, 211, 153, 0.4)' : 'rgba(19, 128, 91, 0.4)',
      metricInactiveText: isDark ? '#6EE7B7' : '#13805B',
      metricDisabledBg: isDark ? '#0F172A' : '#F8FAFC',
      metricDisabledBorder: isDark ? '#334155' : '#E2E8F0',
      metricDisabledText: isDark ? '#475569' : '#CBD5E1',
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#E2E8F0',
      divider: isDark ? '#334155' : '#F1F5F9',
      meRowBg: isDark ? '#064E3B' : '#ECFDF5',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      rankText: isDark ? '#CBD5E1' : '#334155',
      valueText: isDark ? '#34D399' : '#13805B',
      spinnerColor: isDark ? '#22C55E' : '#13805B',
      retryBtnBg: isDark ? '#3B82F6' : '#0051D5',
      errorText: isDark ? '#F87171' : '#DC2626',
      inlineErrorBg: isDark ? '#450A0A' : '#FEF2F2',
      inlineErrorBorder: isDark ? '#7F1D1D' : '#FECACA',
    }),
    [isDark]
  );

  const rows = rankingQuery.data?.ranking ?? [];
  const showNicknameEntry =
    !!rankingQuery.data && rankingQuery.data.myNickname === null && !isNicknameModalOpen;
  const activeDataMetric = rankingQuery.data?.metric ?? metric;
  const isInitialLoading = rankingQuery.isLoading && !rankingQuery.data;
  const isUnauthorized =
    rankingQuery.error instanceof ApiError && rankingQuery.error.status === 401;
  const isBlockingError = rankingQuery.isError && (!rankingQuery.data || isUnauthorized);
  const hasStaleRefetchError = rankingQuery.isError && !!rankingQuery.data && !isUnauthorized;

  const formatRankLabel = useCallback(
    (rank: number): string => {
      if (rank === 1) return '🥇';
      if (rank === 2) return '🥈';
      if (rank === 3) return '🥉';
      return t('ranking.rankNumber', { rank });
    },
    [t]
  );

  const formatMetricValue = useCallback(
    (rowMetric: RankingMetric, value: number): string => {
      if (rowMetric === 'level') {
        return t('ranking.levelValue', { value });
      }
      const formattedNumber = value.toLocaleString(localeTag);
      if (rowMetric === 'stamps') {
        return t('ranking.stampsValue', { value: formattedNumber });
      }
      return t('ranking.stepsValue', { value: formattedNumber });
    },
    [localeTag, t]
  );

  const renderItem = useCallback(
    ({ item, index }: ListRenderItemInfo<RankingRow>) => {
      const isFirst = index === 0;
      const isLast = index === rows.length - 1;
      const rankLabel = formatRankLabel(item.rank);
      const displayNickname = item.isMe
        ? `${item.nickname}${t('ranking.meSuffix')}`
        : item.nickname;
      const valueLabel = formatMetricValue(activeDataMetric, item.value);

      return (
        <View
          accessibilityLabel={`${rankLabel} ${displayNickname} ${valueLabel}`}
          style={[
            styles.row,
            {
              backgroundColor: item.isMe ? palette.meRowBg : palette.cardBg,
              borderColor: palette.cardBorder,
            },
            isFirst && styles.rowFirst,
            isLast && styles.rowLast,
            !isLast && {
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: palette.divider,
            },
          ]}
        >
          <Text
            style={[
              styles.rankCell,
              { color: palette.rankText },
              item.rank <= 3 && styles.medalRankCell,
            ]}
          >
            {rankLabel}
          </Text>

          <Text
            numberOfLines={1}
            style={[
              styles.nicknameCell,
              { color: palette.textMain },
              item.isMe && styles.meNicknameText,
            ]}
          >
            {displayNickname}
          </Text>

          <Text style={[styles.valueCell, { color: palette.valueText }]}>
            {valueLabel}
          </Text>
        </View>
      );
    },
    [activeDataMetric, formatMetricValue, formatRankLabel, palette, rows.length, t]
  );

  const keyExtractor = useCallback((item: RankingRow) => String(item.userId), []);

  const renderListHeader = useCallback(() => {
    return (
      <>
        <LinearGradient
          colors={HERO_GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View pointerEvents="none" style={styles.heroCircle} />
          <View style={styles.heroBadge}>
            <Text style={styles.heroBadgeText}>Landmark Collection</Text>
          </View>
          <Text accessibilityRole="header" style={styles.heroTitle}>
            {t('ranking.heroTitle')}
          </Text>
          <Text style={styles.heroDescription}>
            {t('ranking.heroDescription')}
          </Text>
        </LinearGradient>
        {showNicknameEntry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('ranking.nicknameRegisterEntry')}
            onPress={() => {
              nicknameModalDismissedRef.current = false;
              setIsNicknameModalOpen(true);
            }}
            style={({ pressed }) => [
              styles.nicknameEntryButton,
              {
                backgroundColor: palette.metricInactiveBg,
                borderColor: '#13805B',
              },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.nicknameEntryText, { color: palette.metricInactiveText }]}>
              {t('ranking.nicknameRegisterEntry')}
            </Text>
          </Pressable>
        ) : null}
        {hasStaleRefetchError ? (
          <View
            accessibilityRole="alert"
            style={[
              styles.inlineErrorCard,
              {
                backgroundColor: palette.inlineErrorBg,
                borderColor: palette.inlineErrorBorder,
              },
            ]}
          >
            <Text style={[styles.inlineErrorText, { color: palette.errorText }]}>
              {t('ranking.loadError')}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.retry')}
              onPress={() => void refetchRanking()}
              style={({ pressed }) => [
                styles.inlineRetryButton,
                { backgroundColor: palette.retryBtnBg },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.retryButtonText}>{t('common.retry')}</Text>
            </Pressable>
          </View>
        ) : null}
      </>
    );
  }, [hasStaleRefetchError, palette, refetchRanking, showNicknameEntry, t]);

  const renderEmptyState = useCallback(() => {
    if (isInitialLoading) {
      return (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={t('common.loadingA11y')}
          style={[
            styles.stateCard,
            {
              backgroundColor: palette.cardBg,
              borderColor: palette.cardBorder,
            },
          ]}
        >
          <ActivityIndicator size="large" color={palette.spinnerColor} />
          <Text style={[styles.stateText, { color: palette.textSub }]}>
            {t('common.loading')}
          </Text>
        </View>
      );
    }

    if (isBlockingError) {
      return (
        <View
          style={[
            styles.stateCard,
            {
              backgroundColor: palette.cardBg,
              borderColor: palette.cardBorder,
            },
          ]}
        >
          <Text style={[styles.errorText, { color: palette.errorText }]}>
            {isUnauthorized ? t('common.loginRequired') : t('ranking.loadError')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.retry')}
            onPress={() => void refetchRanking()}
            style={({ pressed }) => [
              styles.retryButton,
              { backgroundColor: palette.retryBtnBg },
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.retryButtonText}>{t('common.retry')}</Text>
          </Pressable>
        </View>
      );
    }

    return (
      <View
        style={[
          styles.stateCard,
          {
            backgroundColor: palette.cardBg,
            borderColor: palette.cardBorder,
          },
        ]}
      >
        <Text style={[styles.stateText, { color: palette.textSub }]}>
          {t('ranking.empty')}
        </Text>
      </View>
    );
  }, [
    isBlockingError,
    isInitialLoading,
    isUnauthorized,
    palette,
    refetchRanking,
    t,
  ]);

  // The tab rows live in the list header (not a sibling View above the list):
  // with a native-stack header, only a ScrollView/FlatList that is the screen's
  // root view gets the automatic top content inset.
  const tabsHeaderNode = (
    <View
      style={[
        styles.tabsHeader,
        {
          backgroundColor: palette.tabsBarBg,
          borderBottomColor: palette.tabsBarBorder,
        },
      ]}
    >
      {/* Row 1: Period tabs (累計 / 週間 / デイリー) */}
      <View
        accessibilityRole="tablist"
        accessibilityLabel={t('ranking.periodTabListA11y')}
        style={[
          styles.periodTrack,
          {
            backgroundColor: palette.periodTrackBg,
            borderColor: palette.periodTrackBorder,
          },
        ]}
      >
        {RANKING_PERIODS.map((tabPeriod) => {
          const isActive = tabPeriod === period;
          const label = t(PERIOD_LABEL_KEYS[tabPeriod]);

          return (
            <Pressable
              key={tabPeriod}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={label}
              onPress={() => handleSelectPeriod(tabPeriod)}
              style={({ pressed }) => [
                styles.periodTabPressable,
                isActive && styles.periodTabActiveShadow,
                !isActive &&
                  pressed && {
                    backgroundColor: palette.periodInactivePressedBg,
                  },
              ]}
            >
              {isActive ? (
                <LinearGradient
                  colors={PERIOD_ACTIVE_GRADIENT}
                  start={{ x: 0, y: 0.5 }}
                  end={{ x: 1, y: 0.5 }}
                  style={styles.periodTabActiveFill}
                >
                  <Text numberOfLines={1} style={styles.periodTabActiveText}>
                    {label}
                  </Text>
                </LinearGradient>
              ) : (
                <View style={styles.periodTabInactiveFill}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.periodTabInactiveText,
                      { color: palette.periodInactiveText },
                    ]}
                  >
                    {label}
                  </Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>

      {/* Row 2: Metric tabs (レベル / スタンプ / 歩数) */}
      <View
        accessibilityRole="tablist"
        accessibilityLabel={t('ranking.metricTabListA11y')}
        style={styles.metricRow}
      >
        {RANKING_METRICS.map((tabMetric) => {
          const isAllowed = isRankingMetricAllowed(period, tabMetric);
          const isActive = isAllowed && tabMetric === metric;
          const label = t(METRIC_LABEL_KEYS[tabMetric]);

          return (
            <Pressable
              key={tabMetric}
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive, disabled: !isAllowed }}
              accessibilityLabel={label}
              accessibilityHint={!isAllowed ? t('ranking.metricLevelNote') : undefined}
              disabled={!isAllowed}
              onPress={() => handleSelectMetric(tabMetric)}
              style={({ pressed }) => [
                styles.metricTab,
                !isAllowed
                  ? {
                      backgroundColor: palette.metricDisabledBg,
                      borderColor: palette.metricDisabledBorder,
                    }
                  : isActive
                    ? {
                        backgroundColor: palette.metricActiveBg,
                        borderColor: palette.metricActiveBorder,
                      }
                    : {
                        backgroundColor: palette.metricInactiveBg,
                        borderColor: palette.metricInactiveBorder,
                      },
                isAllowed && pressed && styles.pressed,
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.metricTabText,
                  !isAllowed
                    ? { color: palette.metricDisabledText }
                    : isActive
                      ? styles.metricTabActiveText
                      : { color: palette.metricInactiveText },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {period !== 'total' && (
        <Text style={[styles.metricNote, { color: palette.textSub }]}>
          {t('ranking.metricLevelNote')}
        </Text>
      )}
    </View>
  );

  return (
    <View style={[styles.screen, { backgroundColor: palette.pageBg }]}>
      <FlatList
        data={isInitialLoading || isBlockingError ? [] : rows}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        ListHeaderComponent={
          <>
            {tabsHeaderNode}
            <View style={styles.listHeaderBody}>{renderListHeader()}</View>
          </>
        }
        contentInsetAdjustmentBehavior="automatic"
        ListEmptyComponent={renderEmptyState}
        style={[styles.list, { backgroundColor: palette.pageBg }]}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={isManualRefreshing}
            onRefresh={() => void handlePullRefresh()}
            tintColor={palette.spinnerColor}
          />
        }
      />

      <NicknameModal
        visible={isNicknameModalOpen && rankingQuery.data?.myNickname === null}
        isSubmitting={saveNicknameMutation.isPending}
        onSubmit={handleSubmitNickname}
        onDismiss={handleDismissNicknameModal}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  tabsHeader: {
    marginHorizontal: -16,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  periodTrack: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 4,
    borderRadius: 16,
    borderWidth: 1,
  },
  periodTabPressable: {
    flex: 1,
    borderRadius: 12,
  },
  periodTabActiveShadow: {
    shadowColor: '#0E6648',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.24,
    shadowRadius: 6,
    elevation: 3,
  },
  periodTabActiveFill: {
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodTabInactiveFill: {
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  periodTabActiveText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  periodTabInactiveText: {
    fontSize: 13,
    fontWeight: '700',
  },
  metricRow: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metricTab: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricTabText: {
    fontSize: 13,
    fontWeight: '700',
  },
  metricTabActiveText: {
    color: '#FFFFFF',
  },
  metricNote: {
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    marginTop: 2,
    fontSize: 12,
    textAlign: 'center',
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 36,
  },
  listHeaderBody: {
    paddingTop: 14,
  },
  hero: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    padding: 16,
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 12,
    gap: 8,
  },
  heroCircle: {
    position: 'absolute',
    right: -32,
    bottom: -32,
    width: 128,
    height: 128,
    borderRadius: 64,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  heroBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
  },
  heroBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
  },
  heroDescription: {
    color: '#FFFFFF',
    fontSize: 13,
    lineHeight: 19,
    opacity: 0.9,
  },
  nicknameEntryButton: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: 16,
    marginBottom: 12,
    borderRadius: 12,
    borderWidth: 1.5,
  },
  nicknameEntryText: {
    fontSize: 14,
    fontWeight: '700',
  },
  inlineErrorCard: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  inlineErrorText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  inlineRetryButton: {
    minHeight: 32,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderLeftWidth: 1,
    borderRightWidth: 1,
  },
  rowFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  rowLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 16,
  },
  rankCell: {
    width: 48,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '800',
    flexShrink: 0,
  },
  medalRankCell: {
    fontSize: 18,
  },
  nicknameCell: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '500',
  },
  meNicknameText: {
    fontWeight: '700',
  },
  valueCell: {
    fontSize: 15,
    fontWeight: '800',
    flexShrink: 0,
  },
  stateCard: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 32,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  stateText: {
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
  },
  errorText: {
    fontSize: 14,
    fontWeight: '600',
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
  pressed: {
    opacity: 0.75,
  },
});
