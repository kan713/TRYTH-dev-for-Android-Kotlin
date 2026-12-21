import { SymbolView } from 'expo-symbols';
import { memo, useMemo } from 'react';
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { AREA_FILTER_ALL, NEARBY_LIST_MAX_ITEMS } from '@/constants/map';
import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { formatDistanceM } from '@/lib/geo';
import { buildNearbySpotItems } from '@/lib/map-search';
import type { Coordinates, MapSpot } from '@/types/map';

export interface MapSearchPanelProps {
  keyword: string;
  activeAreaFilter: string;
  areaCategories: readonly string[];
  listSpots: readonly MapSpot[];
  statusText: string;
  isListOpen: boolean;
  isSearching: boolean;
  userLocation: Coordinates | null;
  mapCenter: Coordinates;
  onChangeKeyword: (text: string) => void;
  onClearKeyword: () => void;
  onSubmitSearch: () => void;
  onSelectAreaFilter: (area: string) => void;
  onToggleListOpen: () => void;
  onSelectNearbySpot: (spot: MapSpot) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}

/**
 * Map search panel reproducing Web `html/map.html` `.search-panel` (lines 190-222),
 * `html/css/map/style.css` (lines 84-170), and `html/script/map/map.js`:
 * - Keyword input + submit button (disabled whenever input is empty, Issue #201)
 * - Collapsible section controlled by 「一覧を表示」 / 「一覧を非表示」 toggle (collapsed by default)
 *   - Area filter chips (`すべて` + distinct spot categories)
 *   - Status text (`#status`)
 *   - Nearby spots list (top 10 sorted by distance from user location or map center)
 */
export const MapSearchPanel = memo(function MapSearchPanel({
  keyword,
  activeAreaFilter,
  areaCategories,
  listSpots,
  statusText,
  isListOpen,
  isSearching,
  userLocation,
  mapCenter,
  onChangeKeyword,
  onClearKeyword,
  onSubmitSearch,
  onSelectAreaFilter,
  onToggleListOpen,
  onSelectNearbySpot,
  onLayout,
}: MapSearchPanelProps) {
  const isDark = useColorScheme() === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { t, localizeTerm } = useI18n();

  const hasKeyword = keyword.trim().length > 0;
  const searchDisabled = !hasKeyword || isSearching;

  const referencePoint = userLocation ?? mapCenter;

  // Only compute distances & sort top 10 when the list panel is expanded.
  const nearbyItems = useMemo(() => {
    if (!isListOpen) return [];
    return buildNearbySpotItems(listSpots, referencePoint, NEARBY_LIST_MAX_ITEMS);
  }, [isListOpen, listSpots, referencePoint]);

  const palette = useMemo(
    () => ({
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#E2E8F0',
      inputBg: isDark ? '#0F172A' : '#FFFFFF',
      inputBorder: isDark ? '#475569' : '#CBD5E1',
      inputText: isDark ? '#F8FAFC' : '#0F172A',
      placeholder: isDark ? '#64748B' : '#94A3B8',
      searchBtnBg: isDark ? '#2563EB' : '#1E293B',
      searchBtnDisabledBg: isDark ? '#334155' : '#94A3B8',
      searchBtnDisabledText: isDark ? '#94A3B8' : '#F1F5F9',
      chipInactiveBg: isDark ? '#0F172A' : '#F1F5F9',
      chipInactiveText: isDark ? '#CBD5E1' : '#475569',
      statusText: isDark ? '#CBD5E1' : '#475569',
      divider: isDark ? '#334155' : '#E2E8F0',
      rowDivider: isDark ? '#334155' : '#F1F5F9',
      nearbyHeaderText: isDark ? '#94A3B8' : '#64748B',
      nearbyRowBgPressed: isDark ? '#334155' : '#EFF6FF',
      distanceText: isDark ? '#60A5FA' : '#2563EB',
      toggleBg: isDark ? '#0F172A' : '#F8FAFC',
      toggleBorder: isDark ? '#475569' : '#CBD5E1',
      toggleText: isDark ? '#E2E8F0' : '#334155',
    }),
    [isDark]
  );

  return (
    <View
      pointerEvents="box-none"
      onLayout={onLayout}
      style={styles.wrapper}
    >
      <View
        style={[
          styles.panel,
          {
            backgroundColor: palette.cardBg,
            borderColor: palette.cardBorder,
          },
        ]}
      >
        {/* Search input row (#search-form / .search-row) */}
        <View style={styles.searchRow}>
          <View
            style={[
              styles.inputWrap,
              {
                backgroundColor: palette.inputBg,
                borderColor: palette.inputBorder,
              },
            ]}
          >
            <TextInput
              value={keyword}
              onChangeText={onChangeKeyword}
              onSubmitEditing={onSubmitSearch}
              placeholder={t('mapSearch.keywordPlaceholder')}
              placeholderTextColor={palette.placeholder}
              accessibilityLabel={t('mapSearch.keywordA11y')}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              style={[styles.input, { color: palette.inputText }]}
            />
            {keyword.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.clearSearch')}
                onPress={onClearKeyword}
                hitSlop={8}
                style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}
              >
                <SymbolView
                  name={{ ios: 'xmark.circle.fill', android: 'cancel', web: 'cancel' }}
                  tintColor={palette.placeholder}
                  size={16}
                />
              </Pressable>
            ) : null}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mapSearch.searchBtn')}
            accessibilityState={{ disabled: searchDisabled, busy: isSearching }}
            disabled={searchDisabled}
            onPress={onSubmitSearch}
            style={({ pressed }) => [
              styles.searchButton,
              {
                backgroundColor: searchDisabled
                  ? palette.searchBtnDisabledBg
                  : palette.searchBtnBg,
              },
              searchDisabled && styles.searchButtonDisabled,
              pressed && !searchDisabled && styles.pressed,
            ]}
          >
            {isSearching ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text
                style={[
                  styles.searchButtonText,
                  {
                    color: searchDisabled
                      ? palette.searchBtnDisabledText
                      : '#FFFFFF',
                  },
                ]}
              >
                {t('mapSearch.searchBtn')}
              </Text>
            )}
          </Pressable>
        </View>

        {/* Collapsible body: area filter chips, status line, nearby list */}
        {isListOpen ? (
          <View style={styles.collapsibleBody}>
            {/* Area filter chips (#area-filter-chips) */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              accessibilityRole="tablist"
              accessibilityLabel={t('mapSearch.areaFilterA11y')}
              contentContainerStyle={styles.chipsContent}
              style={styles.chipsScroll}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: activeAreaFilter === AREA_FILTER_ALL }}
                onPress={() => onSelectAreaFilter(AREA_FILTER_ALL)}
                style={({ pressed }) => [
                  styles.chip,
                  activeAreaFilter === AREA_FILTER_ALL
                    ? styles.chipActive
                    : { backgroundColor: palette.chipInactiveBg },
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    activeAreaFilter === AREA_FILTER_ALL
                      ? styles.chipTextActive
                      : { color: palette.chipInactiveText },
                  ]}
                  numberOfLines={1}
                >
                  {t('common.all')}
                </Text>
              </Pressable>

              {areaCategories.map((cat) => {
                const isActive = activeAreaFilter === cat;
                return (
                  <Pressable
                    key={cat}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isActive }}
                    onPress={() => onSelectAreaFilter(cat)}
                    style={({ pressed }) => [
                      styles.chip,
                      isActive
                        ? styles.chipActive
                        : { backgroundColor: palette.chipInactiveBg },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        isActive
                          ? styles.chipTextActive
                          : { color: palette.chipInactiveText },
                      ]}
                      numberOfLines={1}
                    >
                      {localizeTerm(cat)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {/* Status message (#status) */}
            <Text
              accessibilityLiveRegion="polite"
              style={[styles.statusText, { color: palette.statusText }]}
            >
              {statusText}
            </Text>

            {/* Nearby spots list (#nearby-list-container) */}
            <View
              style={[
                styles.nearbyContainer,
                { borderTopColor: palette.divider },
              ]}
            >
              <View style={styles.nearbyHeader}>
                <Text style={[styles.nearbyTitle, { color: palette.nearbyHeaderText }]}>
                  {t('mapSearch.nearbyTitle')}
                </Text>
                <Text style={[styles.nearbyNote, { color: palette.nearbyHeaderText }]}>
                  {userLocation
                    ? t('mapSearch.nearbyNoteUser')
                    : t('mapSearch.nearbyNoteCenter')}
                </Text>
              </View>

              {nearbyItems.length === 0 ? (
                <Text style={[styles.nearbyEmpty, { color: palette.placeholder }]}>
                  {t('mapSearch.nearbyEmpty')}
                </Text>
              ) : (
                <ScrollView
                  style={styles.nearbyList}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator
                >
                  {nearbyItems.map(({ spot, distanceM }, index) => (
                    <Pressable
                      key={spot.spotId}
                      accessibilityRole="button"
                      onPress={() => onSelectNearbySpot(spot)}
                      style={({ pressed }) => [
                        styles.nearbyRow,
                        index > 0 && {
                          borderTopWidth: StyleSheet.hairlineWidth,
                          borderTopColor: palette.rowDivider,
                        },
                        pressed && { backgroundColor: palette.nearbyRowBgPressed },
                      ]}
                    >
                      <Text
                        style={[styles.nearbySpotName, { color: colors.text }]}
                        numberOfLines={1}
                      >
                        {spot.name || t('mapSearch.spotFallbackName')}
                      </Text>
                      <Text style={[styles.nearbyDistance, { color: palette.distanceText }]}>
                        {formatDistanceM(distanceM)}
                      </Text>
                    </Pressable>
                  ))}
                </ScrollView>
              )}
            </View>
          </View>
        ) : null}

        {/* List expand/collapse toggle button (.card-collapse-toggle-btn) */}
        <View style={styles.toggleRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: isListOpen }}
            onPress={onToggleListOpen}
            hitSlop={4}
            style={({ pressed }) => [
              styles.toggleButton,
              {
                backgroundColor: palette.toggleBg,
                borderColor: palette.toggleBorder,
              },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.toggleButtonText, { color: palette.toggleText }]}>
              {isListOpen ? t('mapSearch.hideList') : t('mapSearch.showList')}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    top: 10,
    left: 12,
    right: 12,
    zIndex: 20,
    alignItems: 'flex-start',
  },
  panel: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 10,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 6,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 38,
  },
  input: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 0,
    height: '100%',
  },
  clearButton: {
    marginLeft: 4,
    padding: 2,
  },
  searchButton: {
    minHeight: 38,
    paddingVertical: 6,
    minWidth: 56,
    paddingHorizontal: 14,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchButtonDisabled: {
    opacity: 0.75,
  },
  searchButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  collapsibleBody: {
    marginTop: 8,
  },
  chipsScroll: {
    flexGrow: 0,
  },
  chipsContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
  },
  chipActive: {
    backgroundColor: '#2563EB',
  },
  chipText: {
    fontSize: 11,
    fontWeight: '500',
  },
  chipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  statusText: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 6,
  },
  nearbyContainer: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  nearbyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
    gap: 8,
  },
  nearbyTitle: {
    fontSize: 11,
    fontWeight: '700',
  },
  nearbyNote: {
    fontSize: 10,
    fontWeight: '400',
  },
  nearbyList: {
    maxHeight: 144,
  },
  nearbyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: 6,
    gap: 8,
  },
  nearbySpotName: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  nearbyDistance: {
    fontSize: 11,
    fontWeight: '600',
  },
  nearbyEmpty: {
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 10,
  },
  toggleRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
  },
  toggleButton: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9999,
    borderWidth: 1,
  },
  toggleButtonText: {
    fontSize: 11,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
