import { router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';

import { FacilityCard } from '@/components/facilities/FacilityCard';
import { FacilityDetailModal } from '@/components/facilities/FacilityDetailModal';
import { FacilityMapPreview } from '@/components/facilities/FacilityMapPreview';
import { Colors, MaxContentWidth } from '@/constants/theme';
import { useFacilities } from '@/hooks/use-facilities';
import { useI18n } from '@/i18n';
import { filterFacilities } from '@/lib/facilities-api';
import type { FacilityItem } from '@/types/facilities';

type FacilityListRow =
  | { type: 'loading'; key: string }
  | { type: 'error'; key: string }
  | { type: 'empty'; key: string }
  | { type: 'facilityRow'; key: string; items: FacilityItem[]; columns: number };

function chunkItems<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Facility directory view reproducing Web `html/kankoupage.html` (DB/API immediate render):
 * - Emerald Spot Directory summary header with total visible count (excluding `EXCLUDED_FACILITY_SPOT_NAMES`)
 *   and instant keyword search input
 * - Horizontal scrollable category filter chips (`すべて (N)` + distinct DB categories)
 * - Responsive 1-column (< 640px) / 2-column (>= 640px) virtualized card grid
 * - Canonical acquired state reused from slice 1d (`get_user_badges.php` via `STAMPS_QUERY_KEYS.userBadges`)
 * - Facility detail modal with in-app MapLibre preview (`z=16`) and map jump (`/(tabs)` with `spotId`, `lat`, `lng`, `name`, `focus=1`)
 * - Server-provided verified Wikipedia enrichment (delivered via `GET /api/spots.php`, silent DB fallback)
 * - Loading, error, empty, and non-blocking badge sync warning states
 */
export function FacilityListView() {
  const isDark = useColorScheme() === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { width: windowWidth } = useWindowDimensions();
  const { t, localizeTerm } = useI18n();

  const {
    facilities,
    facilitiesById,
    categories,
    hasLoadedSpots,
    isLoading,
    spotsError,
    badgeSyncError,
    refetchAll,
    refetchBadges,
  } = useFacilities();

  const [activeCategoryId, setActiveCategoryId] = useState<number>(0);
  const [searchKeyword, setSearchKeyword] = useState<string>('');
  const [selectedFacilityId, setSelectedFacilityId] = useState<number | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState<boolean>(false);

  const searchInputRef = useRef<ComponentRef<typeof TextInput> | null>(null);
  const hasFocusedOnceRef = useRef<boolean>(false);

  // Matches Web `grid-cols-1 sm:grid-cols-2` (kankoupage.html:139)
  const columns = windowWidth >= 640 ? 2 : 1;

  // If the active category disappears after a data reload, fall back to "all"
  // by derivation instead of syncing state in an effect.
  const effectiveCategoryId =
    activeCategoryId !== 0 &&
    hasLoadedSpots &&
    !categories.some((cat) => cat.id === activeCategoryId)
      ? 0
      : activeCategoryId;

  // Refresh canonical user badges on tab re-focus and app foregrounding so quiz clears sync immediately.
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      void refetchBadges();
    }, [refetchBadges])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void refetchBadges();
      }
    });
    return () => subscription.remove();
  }, [refetchBadges]);

  const filteredFacilities = useMemo(
    () => filterFacilities(facilities, effectiveCategoryId, searchKeyword),
    [effectiveCategoryId, facilities, searchKeyword]
  );

  const hasActiveFilter = effectiveCategoryId !== 0 || searchKeyword.trim().length > 0;

  const displayCategories = useMemo(
    () => [
      { id: 0, name: t('facilities.allCategoryChip', { count: facilities.length }) },
      ...categories.map((cat) => ({ id: cat.id, name: localizeTerm(cat.name) })),
    ],
    [categories, facilities.length, localizeTerm, t]
  );

  const rows = useMemo<FacilityListRow[]>(() => {
    if (isLoading && !hasLoadedSpots) {
      return [{ type: 'loading', key: 'loading' }];
    }

    if (spotsError) {
      return [{ type: 'error', key: 'error' }];
    }

    if (filteredFacilities.length === 0) {
      return [{ type: 'empty', key: 'empty' }];
    }

    return chunkItems(filteredFacilities, columns).map((items, index) => ({
      type: 'facilityRow',
      key: `facility-row-${index}-${items[0]?.id ?? index}`,
      items,
      columns,
    }));
  }, [columns, filteredFacilities, hasLoadedSpots, isLoading, spotsError]);

  const handleOpenDetail = useCallback((facilityId: number) => {
    setSelectedFacilityId(facilityId);
  }, []);

  const handleCloseDetail = useCallback(() => {
    setSelectedFacilityId(null);
  }, []);

  const handleOpenMap = useCallback((facility: FacilityItem) => {
    const params: Record<string, string> = {
      spotId: String(facility.id),
      name: facility.name,
      focus: '1',
      jumpTs: String(Date.now()),
    };
    if (facility.lat !== null && facility.lng !== null) {
      params.lat = String(facility.lat);
      params.lng = String(facility.lng);
    }
    router.navigate({
      pathname: '/(tabs)',
      params,
    });
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchKeyword('');
    searchInputRef.current?.focus();
  }, []);

  const handleResetFilters = useCallback(() => {
    setActiveCategoryId(0);
    setSearchKeyword('');
  }, []);

  const handlePullRefresh = useCallback(async () => {
    setIsManualRefreshing(true);
    try {
      await refetchAll();
    } finally {
      setIsManualRefreshing(false);
    }
  }, [refetchAll]);

  const selectedFacility =
    selectedFacilityId !== null ? (facilitiesById.get(selectedFacilityId) ?? null) : null;

  // Passed as a React element (not an inline render function) so TextInput preserves focus.
  const listHeader = (
    <View style={styles.headerWrapper}>
      {/* Emerald Spot Directory summary & search card (matches kankoupage.html:101-131) */}
      <View
        style={[
          styles.summaryCard,
          { backgroundColor: isDark ? '#065F46' : '#059669' },
        ]}
      >
        <View style={styles.summaryGlowCircle} pointerEvents="none" />

        <View style={styles.summaryTopRow}>
          <View style={styles.summaryTitleBlock}>
            <View style={styles.summaryKickerPill}>
              <Text style={styles.summaryKickerText}>{t('facilities.heroKicker')}</Text>
            </View>
            <Text style={styles.summaryTitle}>{t('facilities.heroTitle')}</Text>
          </View>

          <View style={styles.summaryCountBox}>
            <Text style={styles.summaryCountLabel}>{t('facilities.countLabel')}</Text>
            <Text style={styles.summaryCountValue}>
              {t('facilities.countValue', { count: hasLoadedSpots ? facilities.length : '-' })}
            </Text>
          </View>
        </View>

        <View style={styles.searchInputWrap}>
          <SymbolView
            name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
            tintColor="#94A3B8"
            size={15}
          />
          <TextInput
            ref={searchInputRef}
            value={searchKeyword}
            onChangeText={setSearchKeyword}
            placeholder={t('facilities.searchPlaceholder')}
            placeholderTextColor="#94A3B8"
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            accessibilityLabel={t('facilities.searchA11y')}
            style={styles.searchInput}
          />
          {searchKeyword.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.clearSearch')}
              onPress={handleClearSearch}
              hitSlop={8}
              style={({ pressed }) => [styles.searchClearButton, pressed && styles.pressed]}
            >
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                tintColor="#475569"
                size={11}
              />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Horizontal category filter chips (matches kankoupage.html:134-136 & 771-799) */}
      {hasLoadedSpots && !spotsError ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryScrollContent}
          accessibilityRole="tablist"
          accessibilityLabel={t('facilities.categoryFilterA11y')}
        >
          {displayCategories.map((cat) => {
            const isActive = cat.id === effectiveCategoryId;
            return (
              <Pressable
                key={cat.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                onPress={() => setActiveCategoryId(cat.id)}
                style={({ pressed }) => [
                  styles.categoryChip,
                  isActive
                    ? [
                        styles.categoryChipActive,
                        { backgroundColor: isDark ? '#059669' : '#13805B' },
                      ]
                    : {
                        backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                        borderColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
                      },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.categoryChipText,
                    isActive
                      ? styles.categoryChipTextActive
                      : { color: isDark ? '#CBD5E1' : '#475569' },
                  ]}
                >
                  {cat.name}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Non-blocking badge sync error banner (aligned with stamps.tsx slice 1d) */}
      {hasLoadedSpots && badgeSyncError ? (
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
    ({ item }: { item: FacilityListRow }) => {
      switch (item.type) {
        case 'loading':
          return (
            <View style={styles.loadingState}>
              <ActivityIndicator size="small" color={isDark ? '#34D399' : '#15803D'} />
              <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
                {t('facilities.loading')}
              </Text>
            </View>
          );

        case 'error':
          return (
            <View
              accessibilityRole="alert"
              style={[
                styles.stateCard,
                {
                  backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                  borderColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.85)',
                },
              ]}
            >
              <Text style={[styles.stateCardTitle, { color: isDark ? '#F1F5F9' : '#475569' }]}>
                {t('facilities.errorTitle')}
              </Text>
              <Text style={[styles.stateCardSubtitle, { color: isDark ? '#94A3B8' : '#94A3B8' }]}>
                {t('facilities.errorSubtitle')}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void refetchAll()}
                style={({ pressed }) => [
                  styles.stateActionButton,
                  { backgroundColor: isDark ? '#059669' : '#13805B' },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.stateActionButtonText}>{t('common.reload')}</Text>
              </Pressable>
            </View>
          );

        case 'empty':
          return (
            <View
              style={[
                styles.stateCard,
                {
                  backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                  borderColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.85)',
                },
              ]}
            >
              <Text style={[styles.stateCardTitle, { color: isDark ? '#F1F5F9' : '#475569' }]}>
                {t('facilities.emptyTitle')}
              </Text>
              <Text style={[styles.stateCardSubtitle, { color: isDark ? '#94A3B8' : '#94A3B8' }]}>
                {t('facilities.emptySubtitle')}
              </Text>
              {hasActiveFilter ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={handleResetFilters}
                  style={({ pressed }) => [
                    styles.stateActionButton,
                    { backgroundColor: isDark ? '#059669' : '#13805B' },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.stateActionButtonText}>{t('common.clearFilters')}</Text>
                </Pressable>
              ) : null}
            </View>
          );

        case 'facilityRow': {
          const emptySlots = item.columns - item.items.length;
          return (
            <View style={styles.gridRow}>
              {item.items.map((facility) => (
                <FacilityCard
                  key={facility.id}
                  facility={facility}
                  onOpenDetail={handleOpenDetail}
                  onOpenMap={handleOpenMap}
                />
              ))}
              {emptySlots > 0
                ? Array.from({ length: emptySlots }).map((_, idx) => (
                    <View key={`facility-spacer-${idx}`} style={styles.gridSpacer} />
                  ))
                : null}
            </View>
          );
        }
      }
    },
    [
      colors.textSecondary,
      handleOpenDetail,
      handleOpenMap,
      handleResetFilters,
      hasActiveFilter,
      isDark,
      refetchAll,
      t,
    ]
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={renderItem}
        ListHeaderComponent={listHeader}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={10}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
        refreshControl={
          <RefreshControl
            refreshing={isManualRefreshing}
            onRefresh={() => void handlePullRefresh()}
            tintColor={isDark ? '#34D399' : '#15803D'}
            colors={['#15803D']}
          />
        }
      />

      <FacilityDetailModal
        facility={selectedFacility}
        onClose={handleCloseDetail}
        onOpenMap={handleOpenMap}
        mapPreviewSlot={
          selectedFacility &&
          selectedFacility.lat !== null &&
          selectedFacility.lng !== null ? (
            <FacilityMapPreview
              key={selectedFacility.id}
              spotId={selectedFacility.id}
              name={selectedFacility.name}
              lat={selectedFacility.lat}
              lng={selectedFacility.lng}
              isAcquired={selectedFacility.isAcquired}
              badgeImageUrl={selectedFacility.badgeImageUrl}
            />
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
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
    gap: 12,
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
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 10,
  },
  summaryTitleBlock: {
    flex: 1,
    minWidth: 0,
  },
  summaryKickerPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
    marginBottom: 4,
  },
  summaryKickerText: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  summaryTitle: {
    color: '#FFFFFF',
    fontSize: 16.5,
    fontWeight: '800',
  },
  summaryCountBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 6,
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  summaryCountLabel: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 10.5,
    fontWeight: '600',
  },
  summaryCountValue: {
    color: '#FCD34D',
    fontSize: 15.5,
    fontWeight: '800',
  },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: 12,
    paddingHorizontal: 11,
    minHeight: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#1E293B',
    paddingVertical: 8,
  },
  searchClearButton: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryScrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 2,
  },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  categoryChipActive: {
    shadowColor: '#13805B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 4,
    elevation: 3,
  },
  categoryChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  categoryChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  syncErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  syncErrorText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  syncErrorRetry: {
    backgroundColor: '#D97706',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  syncErrorRetryText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontWeight: '700',
  },
  loadingState: {
    paddingVertical: 48,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  stateCard: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 36,
    alignItems: 'center',
    gap: 6,
  },
  stateCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  stateCardSubtitle: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  stateActionButton: {
    marginTop: 10,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 12,
  },
  stateActionButtonText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '800',
  },
  gridRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
  },
  gridSpacer: {
    flex: 1,
  },
  pressed: {
    opacity: 0.8,
  },
});
