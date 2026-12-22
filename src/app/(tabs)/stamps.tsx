import { useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { FacilityListView } from '@/components/facilities/FacilityListView';
import { BadgeDetailModal } from '@/components/stamps/BadgeDetailModal';
import { StampCard } from '@/components/stamps/StampCard';
import { StampsSectionSwitcher } from '@/components/stamps/StampsSectionSwitcher';
import { Colors, MaxContentWidth } from '@/constants/theme';
import { useAchievements } from '@/hooks/use-mypage';
import { useStamps } from '@/hooks/use-stamps';
import { useI18n, type TranslationKey } from '@/i18n';
import {
  ALL_SPOTS_BATCH_SIZE,
  ALL_SPOTS_INITIAL_COUNT,
  buildPrefectureStats,
  filterStamps,
  groupPrefectureStampsBySubArea,
  groupStampsByPrefectureFlat,
  groupStampsByRegionAndPrefecture,
  resolveStampPrefecture,
} from '@/lib/stamps-api';
import type { StampsSectionTab } from '@/types/facilities';
import type {
  PrefectureStats,
  StampBrowseMode,
  StampItem,
  StampStatusFilter,
} from '@/types/stamps';

type StampListRow =
  | { type: 'loading'; key: string }
  | { type: 'error'; key: string; message: string }
  | { type: 'emptyMaster'; key: string }
  | { type: 'prefListHeader'; key: string }
  | { type: 'regionHeader'; key: string; region: string; collected: number; total: number }
  | { type: 'prefectureRow'; key: string; prefectures: PrefectureStats[] }
  | { type: 'prefDetailHeader'; key: string; stats: PrefectureStats }
  | { type: 'subAreaHeader'; key: string; name: string; collected: number; total: number }
  | { type: 'allSpotsHeader'; key: string; collected: number; total: number }
  | { type: 'allSpotsFooter'; key: string; visibleCount: number; total: number; remaining: number }
  | { type: 'filterPrefHeader'; key: string; prefecture: string; total: number }
  | { type: 'emptyFilter'; key: string }
  | { type: 'stampRow'; key: string; stamps: StampItem[]; columns: number };

function chunkItems<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

const STATUS_OPTIONS: readonly { value: StampStatusFilter; labelKey: TranslationKey }[] = [
  { value: 'all', labelKey: 'common.all' },
  { value: 'collected', labelKey: 'common.collected' },
  { value: 'uncollected', labelKey: 'common.uncollected' },
];

/**
 * Stamp book screen reproducing Web `html/badge.html` and `html/script/badge/script.js`:
 * - Landmark Collection summary card (collected / total / percent / remaining + Reanimated bar)
 * - Search bar (NFKC + multi-token AND search) + 3-way status filter + active filter banner
 * - 4 views matching Web priority:
 *   1. Filtered results (grouped flat by prefecture in JIS order, or empty state)
 *   2. Prefecture detail (back button, prefecture summary, sub-area groups sorted by stampCategoryId)
 *   3. All spots (incremental batching 30 + 30 via FlatList virtualization + load-more footer)
 *   4. Prefecture list (9 regions in JIS order -> prefecture progress cards)
 * - Badge detail modal with per-spot quiz history (`GET /api/quiz_history.php`)
 * - Shared TanStack Query cache (`MAP_QUERY_KEYS.userBadges`, `['stamps']`, `['quizHistory']`)
 *   so quiz clears in slice 1c appear immediately without restart.
 */
export default function StampsScreen() {
  const isDark = useColorScheme() === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { width: windowWidth } = useWindowDimensions();
  const navigation = useNavigation();
  const { t, localizeRegion, localizeTerm } = useI18n();
  const { data: achievements, isError: achievementsError } = useAchievements(true);
  const conqueredPrefectures = useMemo(() => {
    const names = new Set<string>();
    if (!achievementsError && Array.isArray(achievements?.conquests)) {
      for (const entry of achievements.conquests) {
        if ((entry?.type === 'prefecture' || entry?.type === 'pref') && entry.achieved === true) {
          names.add(entry.name);
        }
      }
    }
    return names;
  }, [achievements, achievementsError]);
  const { section } = useLocalSearchParams<{ section?: string }>();

  const [sectionOverride, setSectionOverride] = useState<{
    param: string | undefined;
    value: StampsSectionTab;
  } | null>(null);
  const activeSection: StampsSectionTab =
    sectionOverride && sectionOverride.param === section
      ? sectionOverride.value
      : section === 'facilities'
        ? 'facilities'
        : 'stamps';
  const setActiveSection = (value: StampsSectionTab) =>
    setSectionOverride({ param: section, value });

  // Mirror Web badge.html / kankoupage.html: update page header title while keeping
  // the bottom navigation tab label fixed as 「スタンプ帳」.
  useEffect(() => {
    navigation.setOptions({
      headerTitle: activeSection === 'facilities' ? t('nav.facilities') : t('nav.stamps'),
    });
  }, [activeSection, navigation, t]);

  const {
    stamps,
    stampsById,
    summary,
    hasLoadedMaster,
    isLoading,
    masterError,
    badgeSyncError,
    refetchAll,
    refetchBadges,
  } = useStamps();

  const [rawBrowseMode, setBrowseMode] = useState<StampBrowseMode>('prefectures');
  const [rawSelectedPrefecture, setSelectedPrefecture] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StampStatusFilter>('all');
  const [allSpotsVisibleCount, setAllSpotsVisibleCount] = useState<number>(ALL_SPOTS_INITIAL_COUNT);
  const [selectedStampId, setSelectedStampId] = useState<number | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState<boolean>(false);

  const listRef = useRef<ComponentRef<typeof FlatList<StampListRow>> | null>(null);
  const searchInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const hasFocusedOnceRef = useRef<boolean>(false);

  // Responsive grid columns matching Web `grid-cols-3 sm:grid-cols-4 md:grid-cols-5`
  // and `grid-cols-1 sm:grid-cols-2` for prefecture cards.
  const stampColumns = windowWidth >= 768 ? 5 : windowWidth >= 640 ? 4 : 3;
  const prefColumns = windowWidth >= 640 ? 2 : 1;

  // Animated progress bar width (UI-thread Reanimated, matching Web `duration-500`)
  const progressWidth = useSharedValue(0);
  useEffect(() => {
    progressWidth.value = withTiming(hasLoadedMaster ? summary.percent : 0, {
      duration: 450,
      easing: Easing.out(Easing.cubic),
    });
  }, [hasLoadedMaster, progressWidth, summary.percent]);

  const progressBarAnimatedStyle = useAnimatedStyle(() => ({
    width: `${progressWidth.value}%`,
  }));

  // Refresh user badges when switching back to the Stamp Book tab or foregrounding the app.
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      if (activeSection === 'stamps') {
        void refetchBadges();
      }
    }, [activeSection, refetchBadges])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && activeSection === 'stamps') {
        void refetchBadges();
      }
    });
    return () => subscription.remove();
  }, [activeSection, refetchBadges]);

  const scrollToTop = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  const handleOpenPrefecture = useCallback(
    (prefName: string) => {
      setBrowseMode('prefecture');
      setSelectedPrefecture(prefName);
      setAllSpotsVisibleCount(ALL_SPOTS_INITIAL_COUNT);
      scrollToTop();
    },
    [scrollToTop]
  );

  const handleBackToPrefectures = useCallback(() => {
    setBrowseMode('prefectures');
    setSelectedPrefecture(null);
    setAllSpotsVisibleCount(ALL_SPOTS_INITIAL_COUNT);
    scrollToTop();
  }, [scrollToTop]);

  const handleOpenAllSpots = useCallback(() => {
    setBrowseMode('all');
    setSelectedPrefecture(null);
    setAllSpotsVisibleCount(ALL_SPOTS_INITIAL_COUNT);
    scrollToTop();
  }, [scrollToTop]);

  const handleClearFilters = useCallback(() => {
    setSearchQuery('');
    setStatusFilter('all');
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
    searchInputRef.current?.focus();
  }, []);

  const handleLoadMoreAllSpots = useCallback(() => {
    setAllSpotsVisibleCount((prev) => Math.min(prev + ALL_SPOTS_BATCH_SIZE, stamps.length));
  }, [stamps.length]);

  const handlePullRefresh = useCallback(async () => {
    setIsManualRefreshing(true);
    try {
      await refetchAll();
    } finally {
      setIsManualRefreshing(false);
    }
  }, [refetchAll]);

  const handleOpenStampModal = useCallback((stampId: number) => {
    setSelectedStampId(stampId);
  }, []);

  const handleCloseStampModal = useCallback(() => {
    setSelectedStampId(null);
  }, []);

  const filterActive = searchQuery.trim() !== '' || statusFilter !== 'all';

  const filteredStamps = useMemo(() => {
    if (!filterActive || !hasLoadedMaster) return [];
    return filterStamps(stamps, searchQuery, statusFilter);
  }, [filterActive, hasLoadedMaster, searchQuery, stamps, statusFilter]);

  const activeFilterSummary = useMemo(() => {
    if (!filterActive || !hasLoadedMaster) return '';
    const parts: string[] = [];
    if (searchQuery.trim() !== '') {
      parts.push(`「${searchQuery.trim()}」`);
    }
    if (statusFilter === 'collected') {
      parts.push(t('common.collected'));
    } else if (statusFilter === 'uncollected') {
      parts.push(t('common.uncollected'));
    }
    return t('stamps.activeFilterBanner', {
      parts: parts.join(' ・ '),
      count: filteredStamps.length,
    });
  }, [filterActive, filteredStamps.length, hasLoadedMaster, searchQuery, statusFilter, t]);

  // If the selected prefecture no longer has any stamps after a reload, fall back to prefecture list
  // (matches Web `renderPrefectureDetailView` lines 611-616).
  const selectedPrefectureStamps = useMemo(() => {
    if (rawBrowseMode !== 'prefecture' || !rawSelectedPrefecture) return [];
    return stamps.filter((s) => resolveStampPrefecture(s) === rawSelectedPrefecture);
  }, [rawBrowseMode, rawSelectedPrefecture, stamps]);

  const selectedPrefectureGone =
    hasLoadedMaster &&
    rawBrowseMode === 'prefecture' &&
    rawSelectedPrefecture !== null &&
    selectedPrefectureStamps.length === 0;
  const browseMode: StampBrowseMode = selectedPrefectureGone ? 'prefectures' : rawBrowseMode;
  const selectedPrefecture = selectedPrefectureGone ? null : rawSelectedPrefecture;

  // Flatten current view into virtualized FlatList rows.
  const rows = useMemo<StampListRow[]>(() => {
    if (isLoading && !hasLoadedMaster) {
      return [{ type: 'loading', key: 'loading' }];
    }

    if (masterError) {
      return [
        {
          type: 'error',
          key: 'master-error',
          message: t('stamps.masterLoadError'),
        },
      ];
    }

    if (stamps.length === 0) {
      return [{ type: 'emptyMaster', key: 'empty-master' }];
    }

    // 1. Filtered result view
    if (filterActive) {
      if (filteredStamps.length === 0) {
        return [{ type: 'emptyFilter', key: 'empty-filter' }];
      }
      const prefGroups = groupStampsByPrefectureFlat(filteredStamps);
      const out: StampListRow[] = [];
      for (const group of prefGroups) {
        out.push({
          type: 'filterPrefHeader',
          key: `filter-pref-${group.prefecture}`,
          prefecture: group.prefecture,
          total: group.total,
        });
        const chunks = chunkItems(group.stamps, stampColumns);
        chunks.forEach((chunk, idx) => {
          out.push({
            type: 'stampRow',
            key: `filter-row-${group.prefecture}-${idx}`,
            stamps: chunk,
            columns: stampColumns,
          });
        });
      }
      return out;
    }

    // 2. Prefecture detail view
    if (browseMode === 'prefecture' && selectedPrefecture && selectedPrefectureStamps.length > 0) {
      const stats = buildPrefectureStats(selectedPrefecture, selectedPrefectureStamps);
      const subAreas = groupPrefectureStampsBySubArea(selectedPrefectureStamps);
      const out: StampListRow[] = [
        {
          type: 'prefDetailHeader',
          key: `pref-detail-${selectedPrefecture}`,
          stats,
        },
      ];
      for (const group of subAreas) {
        out.push({
          type: 'subAreaHeader',
          key: `subarea-${selectedPrefecture}-${group.name}`,
          name: group.name,
          collected: group.collected,
          total: group.total,
        });
        const chunks = chunkItems(group.stamps, stampColumns);
        chunks.forEach((chunk, idx) => {
          out.push({
            type: 'stampRow',
            key: `subarea-row-${selectedPrefecture}-${group.name}-${idx}`,
            stamps: chunk,
            columns: stampColumns,
          });
        });
      }
      return out;
    }

    // 3. All spots view (incremental batching: 30 initial, +30 per batch)
    if (browseMode === 'all') {
      const visibleCount = Math.min(allSpotsVisibleCount, stamps.length);
      const remaining = stamps.length - visibleCount;
      const out: StampListRow[] = [
        {
          type: 'allSpotsHeader',
          key: 'all-spots-header',
          collected: summary.collected,
          total: summary.total,
        },
      ];
      const visibleSlice = stamps.slice(0, visibleCount);
      const chunks = chunkItems(visibleSlice, stampColumns);
      chunks.forEach((chunk, idx) => {
        out.push({
          type: 'stampRow',
          key: `all-row-${idx}`,
          stamps: chunk,
          columns: stampColumns,
        });
      });
      if (remaining > 0) {
        out.push({
          type: 'allSpotsFooter',
          key: 'all-spots-footer',
          visibleCount,
          total: stamps.length,
          remaining,
        });
      }
      return out;
    }

    // 4. Default: Region -> Prefecture list view
    const regions = groupStampsByRegionAndPrefecture(stamps);
    const out: StampListRow[] = [{ type: 'prefListHeader', key: 'pref-list-header' }];
    for (const regionGroup of regions) {
      out.push({
        type: 'regionHeader',
        key: `region-${regionGroup.region}`,
        region: regionGroup.region,
        collected: regionGroup.collected,
        total: regionGroup.total,
      });
      const prefChunks = chunkItems(regionGroup.prefectures, prefColumns);
      prefChunks.forEach((chunk, idx) => {
        out.push({
          type: 'prefectureRow',
          key: `pref-row-${regionGroup.region}-${idx}`,
          prefectures: chunk,
        });
      });
    }
    return out;
  }, [
    allSpotsVisibleCount,
    browseMode,
    filterActive,
    filteredStamps,
    hasLoadedMaster,
    isLoading,
    masterError,
    prefColumns,
    selectedPrefecture,
    selectedPrefectureStamps,
    stampColumns,
    stamps,
    summary.collected,
    summary.total,
    t,
  ]);

  const handleEndReached = useCallback(() => {
    if (!filterActive && browseMode === 'all' && allSpotsVisibleCount < stamps.length) {
      handleLoadMoreAllSpots();
    }
  }, [allSpotsVisibleCount, browseMode, filterActive, handleLoadMoreAllSpots, stamps.length]);

  const selectedStamp =
    selectedStampId !== null ? (stampsById.get(selectedStampId) ?? null) : null;

  const pageBg = isDark ? colors.background : '#F8FAFC';

  const summaryRemainingText = !hasLoadedMaster
    ? t('common.loading')
    : summary.remaining > 0
      ? t('stamps.remaining', { count: summary.remaining })
      : t('stamps.allCompleted');

  // Passed as a React element (not an inline render function) so TextInput preserves focus.
  const listHeader = (
    <View style={styles.headerWrapper}>
      {/* Summary card (matches badge.html lines 55-82) */}
      <View
        style={[
          styles.summaryCard,
          { backgroundColor: isDark ? '#065F46' : '#059669' },
        ]}
      >
        <View style={styles.summaryGlowCircle} pointerEvents="none" />
        <View style={styles.summaryTop}>
          <View style={styles.summaryKickerPill}>
            <Text style={styles.summaryKickerText}>{t('stamps.heroKicker')}</Text>
          </View>
          <Text style={styles.summaryTitle}>{t('stamps.heroTitle')}</Text>
        </View>

        <View style={styles.summaryStatsBox}>
          <View style={styles.summaryCountRow}>
            <Text style={styles.summaryLabel}>{t('stamps.collectedLabel')}</Text>
            <Text style={styles.summaryCollected}>
              {hasLoadedMaster ? summary.collected : '-'}
            </Text>
            <Text style={styles.summaryTotal}>
              {t('stamps.totalSuffix', { total: hasLoadedMaster ? summary.total : '-' })}
            </Text>
          </View>
          <View style={styles.summaryPercentBlock}>
            <Text style={styles.summaryLabel}>{t('stamps.percentLabel')}</Text>
            <Text style={styles.summaryPercent}>
              {hasLoadedMaster ? `${summary.percent}%` : '-%'}
            </Text>
          </View>
        </View>

        <View style={styles.summaryProgressTrack}>
          <Animated.View
            style={[styles.summaryProgressFill, progressBarAnimatedStyle]}
          />
        </View>

        <Text style={styles.summaryRemaining}>{summaryRemainingText}</Text>
      </View>

      {/* Search & Status filter bar (matches badge.html lines 85-107) */}
      <View
        style={[
          styles.filterBar,
          {
            backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
            borderColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
          },
        ]}
      >
        <View
          style={[
            styles.searchInputWrap,
            {
              backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
              borderColor: isDark ? '#334155' : '#E2E8F0',
            },
          ]}
        >
          <SymbolView
            name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
            tintColor={isDark ? '#64748B' : '#94A3B8'}
            size={16}
          />
          <TextInput
            ref={searchInputRef}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder={t('stamps.searchPlaceholder')}
            placeholderTextColor={isDark ? '#64748B' : '#94A3B8'}
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            accessibilityLabel={t('stamps.searchA11y')}
            style={[
              styles.searchInput,
              { color: isDark ? '#F1F5F9' : '#1E293B' },
            ]}
          />
          {searchQuery.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.clearSearch')}
              onPress={handleClearSearch}
              hitSlop={8}
              style={({ pressed }) => [
                styles.searchClearButton,
                { backgroundColor: isDark ? '#334155' : '#E2E8F0' },
                pressed && styles.pressed,
              ]}
            >
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                tintColor={isDark ? '#CBD5E1' : '#475569'}
                size={11}
              />
            </Pressable>
          ) : null}
        </View>

        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={t('stamps.statusFilterA11y')}
          style={[
            styles.statusGroup,
            { backgroundColor: isDark ? '#0F172A' : '#F1F5F9' },
          ]}
        >
          {STATUS_OPTIONS.map((option) => {
            const isActive = statusFilter === option.value;
            return (
              <Pressable
                key={option.value}
                accessibilityRole="radio"
                accessibilityState={{ selected: isActive }}
                onPress={() => setStatusFilter(option.value)}
                style={[
                  styles.statusButton,
                  isActive && [
                    styles.statusButtonActive,
                    { backgroundColor: isDark ? '#1E293B' : '#FFFFFF' },
                  ],
                ]}
              >
                <Text
                  style={[
                    styles.statusButtonText,
                    isActive
                      ? {
                          color: isDark ? '#34D399' : '#047857',
                          fontWeight: '700',
                        }
                      : {
                          color: isDark ? '#94A3B8' : '#475569',
                          fontWeight: '500',
                        },
                  ]}
                >
                  {t(option.labelKey)}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {filterActive && hasLoadedMaster ? (
          <View
            style={[
              styles.activeFilterBanner,
              { borderTopColor: isDark ? '#334155' : '#F1F5F9' },
            ]}
          >
            <Text
              style={[
                styles.activeFilterSummary,
                { color: isDark ? '#34D399' : '#047857' },
              ]}
            >
              {activeFilterSummary}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={handleClearFilters}
              style={({ pressed }) => [
                styles.clearFiltersButton,
                { backgroundColor: isDark ? '#334155' : '#F1F5F9' },
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.clearFiltersButtonText,
                  { color: isDark ? '#E2E8F0' : '#334155' },
                ]}
              >
                {t('common.clearFilters')}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Badge sync error banner (matches #badge-sync-error-slot in script.js lines 216-225) */}
      {hasLoadedMaster && badgeSyncError ? (
        <View
          accessibilityRole="alert"
          style={[
            styles.syncErrorBanner,
            {
              backgroundColor: isDark ? '#451A03' : '#FFFBEB',
              borderColor: isDark ? '#B45309' : '#FDE68A',
            },
          ]}
        >
          <Text
            style={[
              styles.syncErrorText,
              { color: isDark ? '#FDE68A' : '#92400E' },
            ]}
          >
            {t('stamps.syncError')}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void refetchAll()}
            style={({ pressed }) => [styles.syncErrorRetry, pressed && styles.pressed]}
          >
            <Text style={styles.syncErrorRetryText}>{t('common.reload')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );

  const renderItem = useCallback(
    ({ item }: { item: StampListRow }) => {
      switch (item.type) {
        case 'loading':
          return (
            <View style={styles.loadingState}>
              <ActivityIndicator size="small" color={isDark ? '#34D399' : '#059669'} />
              <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
                {t('stamps.loadingBadges')}
              </Text>
            </View>
          );

        case 'error':
          return (
            <View
              accessibilityRole="alert"
              style={[
                styles.errorCard,
                {
                  backgroundColor: isDark ? '#450A0A' : '#FFFFFF',
                  borderColor: isDark ? '#7F1D1D' : '#FECACA',
                },
              ]}
            >
              <Text style={[styles.errorCardText, { color: isDark ? '#FCA5A5' : '#DC2626' }]}>
                {item.message}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void refetchAll()}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
              >
                <Text style={styles.retryButtonText}>{t('common.reload')}</Text>
              </Pressable>
            </View>
          );

        case 'emptyMaster':
          return (
            <View
              style={[
                styles.emptyCard,
                {
                  backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                  borderColor: isDark ? '#334155' : '#E2E8F0',
                },
              ]}
            >
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {t('stamps.emptyMaster')}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void refetchAll()}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
              >
                <Text style={styles.retryButtonText}>{t('common.reload')}</Text>
              </Pressable>
            </View>
          );

        case 'prefListHeader':
          return (
            <View style={styles.sectionTopRow}>
              <Text style={[styles.sectionTopTitle, { color: colors.text }]}>
                {t('stamps.browseByPrefecture')}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={handleOpenAllSpots}
                style={({ pressed }) => [
                  styles.openAllButton,
                  {
                    backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                    borderColor: isDark ? '#059669' : '#A7F3D0',
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.openAllButtonText,
                    { color: isDark ? '#34D399' : '#047857' },
                  ]}
                >
                  {t('stamps.viewAllSpots')}
                </Text>
                <SymbolView
                  name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                  tintColor={isDark ? '#34D399' : '#047857'}
                  size={12}
                />
              </Pressable>
            </View>
          );

        case 'regionHeader':
          return (
            <View style={styles.regionHeaderRow}>
              <View style={styles.accentTitleGroup}>
                <View style={styles.emeraldAccentBar} />
                <Text style={[styles.regionTitle, { color: colors.text }]}>
                  {localizeRegion(item.region)}
                </Text>
              </View>
              <Text style={[styles.regionCount, { color: colors.textSecondary }]}>
                {item.collected} / {item.total}
              </Text>
            </View>
          );

        case 'prefectureRow': {
          const emptySlots = prefColumns - item.prefectures.length;
          return (
            <View style={styles.prefectureGridRow}>
              {item.prefectures.map((pref) => {
                const conquered = conqueredPrefectures.has(pref.prefecture);
                const barColor = pref.isCompleted ? '#FBBF24' : '#10B981';
                return (
                  <Pressable
                    key={pref.prefecture}
                    accessibilityRole="button"
                    accessibilityLabel={`${pref.prefecture}${conquered ? ' ' + t('stamps.conquest') : ''} ${pref.collected} / ${pref.total}`}
                    onPress={() => handleOpenPrefecture(pref.prefecture)}
                    style={({ pressed }) => [
                      styles.prefCard,
                      pref.isCompleted
                        ? {
                            backgroundColor: isDark ? '#292524' : '#FFFBEB',
                            borderColor: isDark ? '#D97706' : '#FCD34D',
                          }
                        : {
                            backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                            borderColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
                          },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.prefCardTop}>
                      <View style={[styles.prefCardNameWrap, conquered && { flexWrap: 'wrap' }]}>
                        <Text
                          style={[
                            styles.prefCardName,
                            { color: isDark ? '#F8FAFC' : '#0F172A' },
                          ]}
                        >
                          {pref.prefecture}
                        </Text>
                        {conquered ? (
                          <Text style={styles.conquestBadge}>{t('stamps.conquest')}</Text>
                        ) : null}
                        {pref.isCompleted ? (
                          <View
                            style={[
                              styles.prefCompletePill,
                              {
                                backgroundColor: isDark ? '#064E3B' : '#D1FAE5',
                                borderColor: isDark ? '#10B981' : '#A7F3D0',
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.prefCompletePillText,
                                { color: isDark ? '#6EE7B7' : '#047857' },
                              ]}
                            >
                              {t('stamps.prefCompleteShort')}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <View style={styles.prefCardCountWrap}>
                        <Text
                          style={[
                            styles.prefCardCollected,
                            { color: isDark ? '#F1F5F9' : '#1E293B' },
                          ]}
                        >
                          {pref.collected}{' '}
                          <Text
                            style={[
                              styles.prefCardTotal,
                              { color: isDark ? '#94A3B8' : '#94A3B8' },
                            ]}
                          >
                            / {pref.total}
                          </Text>
                        </Text>
                        <SymbolView
                          name={{
                            ios: 'chevron.right',
                            android: 'chevron_right',
                            web: 'chevron_right',
                          }}
                          tintColor={isDark ? '#64748B' : '#94A3B8'}
                          size={14}
                        />
                      </View>
                    </View>

                    <View
                      style={[
                        styles.progressTrack,
                        { backgroundColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.8)' },
                      ]}
                    >
                      <View
                        style={[
                          styles.progressFill,
                          { width: `${pref.percent}%`, backgroundColor: barColor },
                        ]}
                      />
                    </View>

                    <View style={styles.prefCardBottom}>
                      {pref.isCompleted ? (
                        <View
                          style={[
                            styles.completedBadgePill,
                            {
                              backgroundColor: isDark ? '#451A03' : '#FEF3C7',
                              borderColor: isDark ? '#D97706' : '#FCD34D',
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.completedBadgePillText,
                              { color: isDark ? '#FDE68A' : '#92400E' },
                            ]}
                          >
                            {t('stamps.prefCompletedBadge')}
                          </Text>
                        </View>
                      ) : (
                        <Text
                          style={[
                            styles.prefRemainingText,
                            { color: isDark ? '#94A3B8' : '#64748B' },
                          ]}
                        >
                          {t('stamps.prefRemaining', {
                            prefecture: localizeTerm(pref.prefecture),
                            remaining: pref.remaining,
                          })}
                        </Text>
                      )}
                      <Text
                        style={[
                          styles.prefPercentText,
                          {
                            color: pref.isCompleted
                              ? isDark
                                ? '#FBBF24'
                                : '#B45309'
                              : isDark
                                ? '#34D399'
                                : '#047857',
                          },
                        ]}
                      >
                        {pref.percent}%
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
              {emptySlots > 0
                ? Array.from({ length: emptySlots }).map((_, idx) => (
                    <View key={`pref-spacer-${idx}`} style={styles.gridSpacer} />
                  ))
                : null}
            </View>
          );
        }

        case 'prefDetailHeader': {
          const { stats } = item;
          const barColor = stats.isCompleted ? '#FBBF24' : '#10B981';
          return (
            <View style={styles.prefDetailHeaderWrap}>
              <Pressable
                accessibilityRole="button"
                onPress={handleBackToPrefectures}
                style={({ pressed }) => [
                  styles.backPillButton,
                  {
                    backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                    borderColor: isDark ? '#334155' : '#E2E8F0',
                  },
                  pressed && styles.pressed,
                ]}
              >
                <SymbolView
                  name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }}
                  tintColor={isDark ? '#E2E8F0' : '#334155'}
                  size={12}
                />
                <Text
                  style={[
                    styles.backPillButtonText,
                    { color: isDark ? '#E2E8F0' : '#334155' },
                  ]}
                >
                  {t('stamps.backToPrefectures')}
                </Text>
              </Pressable>

              <View
                style={[
                  styles.prefDetailSummaryCard,
                  {
                    backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                    borderColor: stats.isCompleted
                      ? isDark
                        ? '#D97706'
                        : '#FCD34D'
                      : isDark
                        ? '#334155'
                        : 'rgba(226, 232, 240, 0.9)',
                  },
                ]}
              >
                <View style={styles.prefDetailSummaryTop}>
                  <Text
                    style={[
                      styles.prefDetailTitle,
                      { color: isDark ? '#F8FAFC' : '#0F172A' },
                    ]}
                  >
                    {stats.prefecture}
                  </Text>
                  <View style={styles.prefDetailCountRow}>
                    <Text
                      style={[
                        styles.prefDetailCollected,
                        { color: isDark ? '#F8FAFC' : '#0F172A' },
                      ]}
                    >
                      {stats.collected}
                    </Text>
                    <Text
                      style={[
                        styles.prefDetailTotal,
                        { color: isDark ? '#94A3B8' : '#64748B' },
                      ]}
                    >
                      {t('stamps.totalSuffix', { total: stats.total })}
                    </Text>
                  </View>
                </View>

                <View
                  style={[
                    styles.progressTrack,
                    { backgroundColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.8)' },
                  ]}
                >
                  <View
                    style={[
                      styles.progressFill,
                      { width: `${stats.percent}%`, backgroundColor: barColor },
                    ]}
                  />
                </View>

                <View style={styles.prefCardBottom}>
                  {stats.isCompleted ? (
                    <View
                      style={[
                        styles.completedBadgePill,
                        {
                          backgroundColor: isDark ? '#451A03' : '#FEF3C7',
                          borderColor: isDark ? '#D97706' : '#FCD34D',
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.completedBadgePillText,
                          { color: isDark ? '#FDE68A' : '#92400E' },
                        ]}
                      >
                        {t('stamps.prefCompletedBadge')}
                      </Text>
                    </View>
                  ) : (
                    <Text
                      style={[
                        styles.prefRemainingText,
                        { color: isDark ? '#94A3B8' : '#64748B' },
                      ]}
                    >
                      {t('stamps.prefRemaining', {
                        prefecture: localizeTerm(stats.prefecture),
                        remaining: stats.remaining,
                      })}
                    </Text>
                  )}
                  <Text
                    style={[
                      styles.prefPercentText,
                      {
                        color: stats.isCompleted
                          ? isDark
                            ? '#FBBF24'
                            : '#B45309'
                          : isDark
                            ? '#34D399'
                            : '#047857',
                      },
                    ]}
                  >
                    {stats.percent}%
                  </Text>
                </View>
              </View>
            </View>
          );
        }

        case 'subAreaHeader':
          return (
            <View style={styles.subAreaHeaderRow}>
              <View style={styles.accentTitleGroup}>
                <View style={styles.subAreaAccentBar} />
                <Text
                  numberOfLines={1}
                  style={[styles.regionTitle, { color: colors.text }]}
                >
                  {localizeTerm(item.name)}
                </Text>
              </View>
              <View
                style={[
                  styles.subAreaCountPill,
                  { backgroundColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.75)' },
                ]}
              >
                <Text
                  style={[
                    styles.subAreaCountText,
                    { color: isDark ? '#CBD5E1' : '#334155' },
                  ]}
                >
                  {item.collected} / {item.total}
                </Text>
              </View>
            </View>
          );

        case 'allSpotsHeader':
          return (
            <View style={styles.allSpotsHeaderRow}>
              <Pressable
                accessibilityRole="button"
                onPress={handleBackToPrefectures}
                style={({ pressed }) => [
                  styles.backPillButton,
                  {
                    backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                    borderColor: isDark ? '#334155' : '#E2E8F0',
                  },
                  pressed && styles.pressed,
                ]}
              >
                <SymbolView
                  name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }}
                  tintColor={isDark ? '#E2E8F0' : '#334155'}
                  size={12}
                />
                <Text
                  style={[
                    styles.backPillButtonText,
                    { color: isDark ? '#E2E8F0' : '#334155' },
                  ]}
                >
                  {t('stamps.backToPrefectures')}
                </Text>
              </Pressable>

              <Text style={[styles.allSpotsCountText, { color: colors.textSecondary }]}>
                {t('stamps.allSpotsTitle', {
                  collected: item.collected,
                  total: item.total,
                })}
              </Text>
            </View>
          );

        case 'allSpotsFooter':
          return (
            <View style={styles.allSpotsFooter}>
              <Text style={[styles.allSpotsProgressText, { color: colors.textSecondary }]}>
                {t('stamps.showingCount', {
                  visible: item.visibleCount,
                  total: item.total,
                })}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={handleLoadMoreAllSpots}
                style={({ pressed }) => [
                  styles.loadMoreButton,
                  {
                    backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                    borderColor: isDark ? '#059669' : '#A7F3D0',
                  },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.loadMoreButtonText,
                    { color: isDark ? '#34D399' : '#047857' },
                  ]}
                >
                  {t('stamps.loadMore', { remaining: item.remaining })}
                </Text>
              </Pressable>
            </View>
          );

        case 'filterPrefHeader':
          return (
            <View style={styles.regionHeaderRow}>
              <View style={styles.accentTitleGroup}>
                <View style={styles.emeraldAccentBar} />
                <Text style={[styles.regionTitle, { color: colors.text }]}>
                  {localizeTerm(item.prefecture)}
                </Text>
              </View>
              <View
                style={[
                  styles.filterCountPill,
                  {
                    backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                    borderColor: isDark ? '#059669' : '#A7F3D0',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.filterCountPillText,
                    { color: isDark ? '#6EE7B7' : '#047857' },
                  ]}
                >
                  {t('stamps.filterCount', { count: item.total })}
                </Text>
              </View>
            </View>
          );

        case 'emptyFilter':
          return (
            <View
              style={[
                styles.emptyCard,
                {
                  backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                  borderColor: isDark ? '#334155' : '#E2E8F0',
                },
              ]}
            >
              <View
                style={[
                  styles.emptyIconCircle,
                  { backgroundColor: isDark ? '#334155' : '#F1F5F9' },
                ]}
              >
                <SymbolView
                  name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
                  tintColor={isDark ? '#94A3B8' : '#94A3B8'}
                  size={24}
                />
              </View>
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {t('stamps.emptyFilterTitle')}
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                {t('stamps.emptyFilterSubtitle')}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={handleClearFilters}
                style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
              >
                <Text style={styles.retryButtonText}>{t('common.clearFilters')}</Text>
              </Pressable>
            </View>
          );

        case 'stampRow': {
          const emptySlots = item.columns - item.stamps.length;
          return (
            <View style={styles.stampGridRow}>
              {item.stamps.map((stamp) => (
                <StampCard
                  key={stamp.id}
                  stamp={stamp}
                  onPress={handleOpenStampModal}
                />
              ))}
              {emptySlots > 0
                ? Array.from({ length: emptySlots }).map((_, idx) => (
                    <View key={`stamp-spacer-${idx}`} style={styles.gridSpacer} />
                  ))
                : null}
            </View>
          );
        }
      }
    },
    [
      colors.text,
      colors.textSecondary,
      handleBackToPrefectures,
      handleClearFilters,
      handleLoadMoreAllSpots,
      handleOpenAllSpots,
      handleOpenPrefecture,
      handleOpenStampModal,
      isDark,
      localizeRegion,
      localizeTerm,
      conqueredPrefectures,
      prefColumns,
      refetchAll,
      t,
    ]
  );

  return (
    <View style={[styles.screen, { backgroundColor: pageBg }]}>
      <StampsSectionSwitcher
        activeSection={activeSection}
        onChangeSection={setActiveSection}
      />

      {activeSection === 'facilities' ? (
        <FacilityListView />
      ) : (
        <>
          <FlatList
            ref={listRef}
            data={rows}
            keyExtractor={(row) => row.key}
            renderItem={renderItem}
            ListHeaderComponent={listHeader}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={12}
            maxToRenderPerBatch={10}
            windowSize={7}
            removeClippedSubviews={Platform.OS === 'android'}
            onEndReached={handleEndReached}
            onEndReachedThreshold={0.4}
            refreshControl={
              <RefreshControl
                refreshing={isManualRefreshing}
                onRefresh={() => void handlePullRefresh()}
                tintColor={isDark ? '#34D399' : '#059669'}
                colors={['#059669']}
              />
            }
          />

          <BadgeDetailModal stamp={selectedStamp} onClose={handleCloseStampModal} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  listContent: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 32,
  },
  headerWrapper: {
    gap: 14,
    marginBottom: 14,
  },
  summaryCard: {
    borderRadius: 18,
    padding: 16,
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#064E3B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 4,
  },
  summaryGlowCircle: {
    position: 'absolute',
    right: -18,
    bottom: -18,
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  summaryTop: {
    marginBottom: 12,
  },
  summaryKickerPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 9999,
    marginBottom: 5,
  },
  summaryKickerText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
  },
  summaryTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  summaryStatsBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  summaryCountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
  },
  summaryLabel: {
    color: 'rgba(255, 255, 255, 0.82)',
    fontSize: 11.5,
    fontWeight: '500',
  },
  summaryCollected: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    lineHeight: 24,
  },
  summaryTotal: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 12,
    fontWeight: '500',
  },
  summaryPercentBlock: {
    alignItems: 'flex-end',
  },
  summaryPercent: {
    color: '#FCD34D',
    fontSize: 16,
    fontWeight: '800',
    marginTop: 1,
  },
  summaryProgressTrack: {
    width: '100%',
    height: 8,
    borderRadius: 9999,
    backgroundColor: 'rgba(255, 255, 255, 0.26)',
    overflow: 'hidden',
  },
  summaryProgressFill: {
    height: '100%',
    borderRadius: 9999,
    backgroundColor: '#FBBF24',
  },
  summaryRemaining: {
    color: 'rgba(255, 255, 255, 0.88)',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 7,
  },
  filterBar: {
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    gap: 10,
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 11,
    height: 40,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  searchClearButton: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusGroup: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 12,
    gap: 5,
  },
  statusButton: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusButtonActive: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 1,
  },
  statusButtonText: {
    fontSize: 12,
  },
  activeFilterBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
  },
  activeFilterSummary: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  clearFiltersButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    flexShrink: 0,
  },
  clearFiltersButtonText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  syncErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  syncErrorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 17,
  },
  syncErrorRetry: {
    backgroundColor: '#D97706',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    flexShrink: 0,
  },
  syncErrorRetryText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  loadingState: {
    paddingVertical: 40,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13.5,
    fontWeight: '500',
  },
  errorCard: {
    paddingVertical: 32,
    paddingHorizontal: 16,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    gap: 12,
  },
  errorCardText: {
    fontSize: 13.5,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 20,
  },
  retryButton: {
    backgroundColor: '#059669',
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  emptyCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 32,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 10,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  sectionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  sectionTopTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  openAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9999,
    borderWidth: 1,
  },
  openAllButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  regionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
    marginTop: 10,
    marginBottom: 8,
  },
  accentTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  emeraldAccentBar: {
    width: 4,
    height: 16,
    borderRadius: 9999,
    backgroundColor: '#059669',
  },
  subAreaAccentBar: {
    width: 4,
    height: 16,
    borderRadius: 9999,
    backgroundColor: '#10B981',
  },
  regionTitle: {
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
  regionCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  prefectureGridRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  prefCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1,
  },
  prefCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  prefCardNameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  prefCardName: {
    fontSize: 15.5,
    fontWeight: '700',
  },
  conquestBadge: {
    backgroundColor: '#FEF3C7',
    color: '#92400E',
    borderRadius: 6,
    paddingHorizontal: 5,
    paddingVertical: 2,
    fontSize: 11,
    fontWeight: '700',
  },
  prefCompletePill: {
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: 9999,
    borderWidth: 1,
  },
  prefCompletePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  prefCardCountWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  prefCardCollected: {
    fontSize: 14,
    fontWeight: '800',
  },
  prefCardTotal: {
    fontSize: 12,
    fontWeight: '500',
  },
  progressTrack: {
    width: '100%',
    height: 8,
    borderRadius: 9999,
    overflow: 'hidden',
    marginBottom: 8,
  },
  progressFill: {
    height: '100%',
    borderRadius: 9999,
  },
  prefCardBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  completedBadgePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
    borderWidth: 1,
  },
  completedBadgePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  prefRemainingText: {
    fontSize: 11.5,
    fontWeight: '500',
    flexShrink: 1,
  },
  prefPercentText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  prefDetailHeaderWrap: {
    gap: 12,
    marginBottom: 10,
  },
  backPillButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6.5,
    borderRadius: 9999,
    borderWidth: 1,
  },
  backPillButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  prefDetailSummaryCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 15,
    gap: 10,
  },
  prefDetailSummaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  prefDetailTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  prefDetailCountRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
  },
  prefDetailCollected: {
    fontSize: 16,
    fontWeight: '800',
  },
  prefDetailTotal: {
    fontSize: 12,
    fontWeight: '500',
  },
  subAreaHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 2,
    marginTop: 12,
    marginBottom: 8,
  },
  subAreaCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 9999,
    flexShrink: 0,
  },
  subAreaCountText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  allSpotsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
    flexWrap: 'wrap',
  },
  allSpotsCountText: {
    fontSize: 12,
    fontWeight: '700',
  },
  allSpotsFooter: {
    paddingTop: 10,
    paddingBottom: 6,
    alignItems: 'center',
    gap: 8,
  },
  allSpotsProgressText: {
    fontSize: 12,
    fontWeight: '500',
  },
  loadMoreButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 9999,
    borderWidth: 1,
  },
  loadMoreButtonText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
  filterCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 9999,
    borderWidth: 1,
    flexShrink: 0,
  },
  filterCountPillText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  stampGridRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    marginBottom: 10,
  },
  gridSpacer: {
    flex: 1,
  },
  pressed: {
    opacity: 0.82,
  },
});
