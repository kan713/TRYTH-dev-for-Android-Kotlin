import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';

import { AvatarCompositeView } from '@/components/avatar/AvatarCompositeView';
import { AvatarPartCard } from '@/components/avatar/AvatarPartCard';
import { GachaSection } from '@/components/avatar/GachaSection';
import { ItemsSection } from '@/components/avatar/ItemsSection';
import { MaxContentWidth } from '@/constants/theme';
import { useAvatarList, useSaveAvatarEquipped } from '@/hooks/use-avatar';
import { useItemsList } from '@/hooks/use-items-gacha';
import { useI18n, type TranslationKey } from '@/i18n';
import {
  AVATAR_SLOT_DEFINITIONS,
  buildPreviewLayersFromEquipped,
  createEmptyEquippedMap,
  findPartBySlotAndCode,
  formatAvatarUnlockCondition,
  getAvatarSlotLabel,
  hasPendingAvatarChanges,
  isSlotModified,
} from '@/lib/avatar-api';
import { playSound } from '@/lib/sound';
import type {
  AvatarEquippedMap,
  AvatarPageSubTab,
  AvatarPartItem,
  AvatarSlotKey,
} from '@/types/avatar';

interface AvatarSubTabDef {
  readonly key: AvatarPageSubTab;
  readonly labelKey: TranslationKey;
}

const AVATAR_PAGE_SUB_TABS: readonly AvatarSubTabDef[] = [
  { key: 'avatar', labelKey: 'avatar.subTabDressing' },
  { key: 'item', labelKey: 'avatar.subTabItems' },
  { key: 'gacha', labelKey: 'avatar.subTabGacha' },
] as const;

type GridEntry =
  | { kind: 'none'; key: string }
  | { kind: 'part'; key: string; part: AvatarPartItem };

interface AvatarFeedbackState {
  message: string;
  isError: boolean;
}

function chunkEntries<T>(items: readonly T[], columns: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += columns) {
    rows.push(items.slice(i, i + columns));
  }
  return rows;
}

/**
 * Avatar screen reproducing Web `html/avatar.html`, `html/script/avatar/script.js`,
 * and `html/css/mypage/style.css` (slice 2a parts & dressing + slice 2c items & gacha):
 * - Sub-tab bar (`着せ替え` / `アイテム` / `ガチャ`)
 * - Dressing subtab: live composite preview, 6 slot tabs, draft selection + `決定` save
 * - Items subtab: owned items with live active-effect badges, `xp_boost` use flow, and coin exchange
 * - Gacha subtab: coin balance, draw action (`POST /api/gacha/draw.php`), probability rates modal
 *   (`GET /api/gacha/rates.php`), result modal (with Slice 3 video insertion hook), and shared cache
 *   refreshes across `['avatar']`, `['items']`, `['map', 'itemEffects']`, and `['profile']`
 */
export default function AvatarScreen() {
  const isDark = useColorScheme() === 'dark';
  const { width: windowWidth } = useWindowDimensions();
  const { t, lang } = useI18n();

  const { data, isLoading, isError, error, refetch } = useAvatarList();
  const {
    data: itemsData,
    isLoading: isItemsLoading,
    isError: isItemsError,
    error: itemsError,
    refetch: refetchItems,
  } = useItemsList();
  const saveMutation = useSaveAvatarEquipped();

  const [activeSubTab, setActiveSubTab] = useState<AvatarPageSubTab>('avatar');
  const [activeSlot, setActiveSlot] = useState<AvatarSlotKey>('tops');
  const [appliedEquipped, setAppliedEquipped] = useState<AvatarEquippedMap>(createEmptyEquippedMap);
  const [previewEquipped, setPreviewEquipped] = useState<AvatarEquippedMap>(createEmptyEquippedMap);
  const [feedback, setFeedback] = useState<AvatarFeedbackState | null>(null);
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const hasInitializedFromServerRef = useRef(false);
  const hasFocusedOnceRef = useRef(false);
  const previewRef = useRef(previewEquipped);
  const appliedRef = useRef(appliedEquipped);
  useEffect(() => {
    previewRef.current = previewEquipped;
    appliedRef.current = appliedEquipped;
  }, [previewEquipped, appliedEquipped]);

  const isWideViewport = windowWidth >= 769;
  const isCompactViewport = windowWidth <= 640;
  const gridColumns = isWideViewport ? 4 : 3;

  // Sync local applied/preview state from server `GET /api/avatar/list.php`.
  // On initial mount (or when no local unsaved changes exist), sync both `applied` and `preview`
  // so persisted equipment is verified directly against the server response.
  useEffect(() => {
    if (!data) {
      return;
    }
    if (!data.loggedIn) {
      hasInitializedFromServerRef.current = false;
      return;
    }

    const serverEquipped: AvatarEquippedMap = { ...data.equipped };
    const hadPendingChanges =
      hasInitializedFromServerRef.current &&
      hasPendingAvatarChanges(previewRef.current, appliedRef.current);

    // Server sync: local applied/preview state mirrors the fetched equipped map.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAppliedEquipped(serverEquipped);

    if (!hadPendingChanges) {
      setPreviewEquipped(serverEquipped);
      hasInitializedFromServerRef.current = true;
    }
  }, [data]);

  // Refetch on returning to the Avatar tab or foregrounding the app so level/badge unlocks,
  // coin changes, and active item effects from Quiz/Map appear immediately.
  useFocusEffect(
    useCallback(() => {
      if (!hasFocusedOnceRef.current) {
        hasFocusedOnceRef.current = true;
        return;
      }
      void Promise.all([refetch(), refetchItems()]);
    }, [refetch, refetchItems])
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void Promise.all([refetch(), refetchItems()]);
      }
    });
    return () => subscription.remove();
  }, [refetch, refetchItems]);

  const activeSlotDef = useMemo(
    () => AVATAR_SLOT_DEFINITIONS.find((s) => s.key === activeSlot) ?? AVATAR_SLOT_DEFINITIONS[0],
    [activeSlot]
  );

  const previewLayers = useMemo(() => {
    if (!data || !data.loggedIn) {
      return [];
    }
    return buildPreviewLayersFromEquipped(data.slots, previewEquipped);
  }, [data, previewEquipped]);

  const previewSummaryText = useMemo(() => {
    if (!data || !data.loggedIn) {
      return t('avatar.previewPlaceholder');
    }
    const previewCode = previewEquipped[activeSlotDef.key] ?? null;
    const part = findPartBySlotAndCode(data.slots, activeSlotDef.key, previewCode);
    const itemName = part ? part.name : t('avatar.none');
    return t('avatar.previewSummary', {
      slot: getAvatarSlotLabel(activeSlotDef.key, lang),
      item: itemName,
    });
  }, [activeSlotDef, data, lang, previewEquipped, t]);

  const pendingChanges = useMemo(
    () => hasPendingAvatarChanges(previewEquipped, appliedEquipped),
    [previewEquipped, appliedEquipped]
  );

  const isSaving = saveMutation.isPending;

  const gridEntries = useMemo<GridEntry[]>(() => {
    if (!data || !data.loggedIn) {
      return [];
    }
    const entries: GridEntry[] = [];
    if (activeSlotDef.nullable) {
      entries.push({ kind: 'none', key: `${activeSlotDef.key}:__none__` });
    }
    const parts = data.slots[activeSlotDef.key] ?? [];
    for (const part of parts) {
      entries.push({ kind: 'part', key: `${activeSlotDef.key}:${part.code}`, part });
    }
    return entries;
  }, [activeSlotDef, data]);

  const gridRows = useMemo(
    () => chunkEntries(gridEntries, gridColumns),
    [gridEntries, gridColumns]
  );

  const showAvatarFeedback = useCallback((message: string, isError: boolean) => {
    playSound(isError ? 'error' : 'success');
    setFeedback({ message, isError });
  }, []);

  const handleSelectSlotTab = useCallback(
    (slotKey: AvatarSlotKey) => {
      if (isSaving || slotKey === activeSlot) return;
      setActiveSlot(slotKey);
    },
    [activeSlot, isSaving]
  );

  const handlePressLockedPart = useCallback(() => {
    playSound('error');
  }, []);

  const handleSelectNone = useCallback(() => {
    if (isSaving || !activeSlotDef.nullable) return;
    if (previewRef.current[activeSlotDef.key] == null) return;
    setPreviewEquipped((prev) => ({
      ...prev,
      [activeSlotDef.key]: null,
    }));
    setFeedback(null);
    playSound('avatarRemove');
  }, [activeSlotDef, isSaving]);

  const handleSelectPart = useCallback(
    (part: AvatarPartItem) => {
      if (isSaving || !part.unlocked) return;
      if (previewRef.current[activeSlotDef.key] === part.code) return;
      setPreviewEquipped((prev) => ({
        ...prev,
        [activeSlotDef.key]: part.code,
      }));
      setFeedback(null);
      playSound('avatarSelect');
    },
    [activeSlotDef.key, isSaving]
  );

  const handleApplyChanges = useCallback(async () => {
    if (isSaving || !pendingChanges) return;
    setFeedback(null);

    try {
      const result = await saveMutation.mutateAsync({
        previewEquipped,
        appliedEquipped,
      });

      setAppliedEquipped(result.appliedEquipped);

      if (result.failedCount > 0) {
        showAvatarFeedback(
          result.firstErrorMessage || t('avatar.savePartialError'),
          true
        );
      } else {
        setPreviewEquipped({ ...result.appliedEquipped });
        showAvatarFeedback(t('avatar.saveSuccess'), false);
      }
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : t('avatar.saveNetworkError');
      showAvatarFeedback(message, true);
    }
  }, [appliedEquipped, isSaving, pendingChanges, previewEquipped, saveMutation, showAvatarFeedback, t]);

  const handlePullRefresh = useCallback(async () => {
    setIsManualRefreshing(true);
    try {
      await Promise.all([refetch(), refetchItems()]);
    } finally {
      setIsManualRefreshing(false);
    }
  }, [refetch, refetchItems]);

  const palette = useMemo(
    () => ({
      pageBg: isDark ? '#0F172A' : '#F8F9FF',
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      surfaceBg: isDark ? '#0F172A' : '#F8F9FF',
      borderLight: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      subTabBarBg: isDark ? '#1E293B' : '#EFF4FF',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      secondary: isDark ? '#3B82F6' : '#0051D5',
      secondaryFixed: isDark ? '#334155' : '#DBE1FF',
      previewFrameBg: isDark ? '#E2E8F0' : '#FFFFFF',
      spinnerColor: isDark ? '#22C55E' : '#15803D',
      errorBg: isDark ? '#450A0A' : '#FEF2F2',
      errorBorder: isDark ? '#7F1D1D' : '#FCA5A5',
      errorText: isDark ? '#F87171' : '#DC2626',
      successText: isDark ? '#34D399' : '#059669',
    }),
    [isDark]
  );

  const appliedForActiveSlot = appliedEquipped[activeSlotDef.key] ?? null;
  const previewForActiveSlot = previewEquipped[activeSlotDef.key] ?? null;

  return (
    <ScrollView
      style={[styles.scrollView, { backgroundColor: palette.pageBg }]}
      contentContainerStyle={styles.scrollContent}
      refreshControl={
        <RefreshControl
          refreshing={isManualRefreshing}
          onRefresh={() => void handlePullRefresh()}
          tintColor={palette.secondary}
        />
      }
    >
      <View style={styles.innerContainer}>
        {/* Sub-tab bar: 着せ替え / アイテム / ガチャ (matching Web .avatar-page-tabs) */}
        <View
          accessibilityRole="tablist"
          accessibilityLabel={t('avatar.menuA11y')}
          style={[
            styles.subTabBar,
            {
              backgroundColor: palette.subTabBarBg,
              borderColor: palette.borderLight,
            },
          ]}
        >
          {AVATAR_PAGE_SUB_TABS.map((tab) => {
            const isActive = activeSubTab === tab.key;
            const tabLabel = t(tab.labelKey);
            return (
              <Pressable
                key={tab.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={tabLabel}
                onPress={() => setActiveSubTab(tab.key)}
                style={({ pressed }) => [
                  styles.subTabButton,
                  isActive && [
                    styles.subTabButtonActive,
                    { backgroundColor: palette.secondary, borderColor: palette.secondary },
                  ],
                  pressed && !isActive && styles.subTabButtonPressed,
                ]}
              >
                <Text
                  style={[
                    styles.subTabText,
                    { color: isActive ? '#FFFFFF' : palette.textSub },
                  ]}
                >
                  {tabLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Sub-tab 1: 着せ替え (Slice 2a full implementation) */}
        {activeSubTab === 'avatar' ? (
          isLoading && !data ? (
            <View
              accessibilityRole="progressbar"
              accessibilityLabel={t('common.loadingA11y')}
              style={[
                styles.loadingCard,
                {
                  backgroundColor: palette.cardBg,
                  borderColor: palette.cardBorder,
                },
              ]}
            >
              <ActivityIndicator size="large" color={palette.spinnerColor} />
              <Text style={[styles.loadingText, { color: palette.textSub }]}>
                {t('common.loading')}
              </Text>
            </View>
          ) : isError && !data ? (
            <View
              style={[
                styles.errorCard,
                {
                  backgroundColor: palette.errorBg,
                  borderColor: palette.errorBorder,
                },
              ]}
            >
              <Text style={[styles.errorText, { color: palette.errorText }]}>
                {error instanceof Error && error.message
                  ? error.message
                  : t('avatar.listFetchError')}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.retry')}
                onPress={() => void refetch()}
                style={({ pressed }) => [
                  styles.retryButton,
                  { backgroundColor: palette.secondary },
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.retryButtonText}>{t('common.retry')}</Text>
              </Pressable>
            </View>
          ) : data && !data.loggedIn ? (
            <View
              style={[
                styles.card,
                styles.emptyCard,
                {
                  backgroundColor: palette.cardBg,
                  borderColor: palette.cardBorder,
                },
              ]}
            >
              <Text style={[styles.emptyTitle, { color: palette.textMain }]}>
                {t('common.loginRequired')}
              </Text>
              <Text style={[styles.emptySubtitle, { color: palette.textSub }]}>
                {t('avatar.loginSubtitle')}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.reload')}
                onPress={() => void refetch()}
                style={({ pressed }) => [
                  styles.retryButton,
                  { backgroundColor: palette.secondary },
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.retryButtonText}>{t('common.reload')}</Text>
              </Pressable>
            </View>
          ) : (
            <View
              style={[
                styles.card,
                isCompactViewport ? styles.avatarSectionCompact : styles.avatarSectionWide,
                {
                  backgroundColor: palette.cardBg,
                  borderColor: palette.cardBorder,
                },
              ]}
            >
              {/* Section header */}
              <View
                style={[styles.sectionHeader, { borderBottomColor: palette.borderLight }]}
              >
                <Text style={[styles.sectionTitle, { color: palette.textMain }]}>
                  {t('avatar.sectionTitle')}
                </Text>
              </View>

              {/* Composite preview area */}
              <View
                style={[
                  styles.previewArea,
                  {
                    backgroundColor: palette.surfaceBg,
                    borderColor: palette.borderLight,
                  },
                ]}
              >
                <View
                  style={[
                    styles.previewFrame,
                    isCompactViewport ? styles.previewFrameCompact : styles.previewFrameWide,
                    {
                      backgroundColor: palette.previewFrameBg,
                      borderColor: palette.secondaryFixed,
                    },
                  ]}
                >
                  <AvatarCompositeView
                    layers={previewLayers}
                    accessibilityLabel={t('avatar.previewA11y')}
                  />
                </View>

                <View style={styles.previewInfo}>
                  <Text style={[styles.previewSummary, { color: palette.textMain }]}>
                    {previewSummaryText}
                  </Text>

                  <View style={styles.previewActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={isSaving ? t('common.savingA11y') : t('avatar.applyBtn')}
                      accessibilityState={{ disabled: isSaving || !pendingChanges, busy: isSaving }}
                      disabled={isSaving || !pendingChanges}
                      onPress={() => void handleApplyChanges()}
                      style={({ pressed }) => [
                        styles.applyButton,
                        {
                          backgroundColor:
                            isSaving || !pendingChanges ? '#94A3B8' : palette.secondary,
                        },
                        (isSaving || !pendingChanges) && styles.applyButtonDisabled,
                        pressed && !isSaving && pendingChanges && styles.buttonPressed,
                      ]}
                    >
                      <Text style={styles.applyButtonText}>
                        {isSaving ? t('common.saving') : t('avatar.applyBtn')}
                      </Text>
                    </Pressable>
                  </View>

                  {feedback ? (
                    <Text
                      accessibilityLiveRegion="polite"
                      style={[
                        styles.feedbackText,
                        { color: feedback.isError ? palette.errorText : palette.successText },
                      ]}
                    >
                      {feedback.message}
                    </Text>
                  ) : null}
                </View>
              </View>

              {/* 6 Slot tabs */}
              <View
                accessibilityRole="tablist"
                accessibilityLabel={t('avatar.slotTabsA11y')}
                style={styles.slotTabs}
              >
                {AVATAR_SLOT_DEFINITIONS.map((slotDef) => {
                  const isActive = activeSlot === slotDef.key;
                  const modified = isSlotModified(slotDef.key, previewEquipped, appliedEquipped);
                  const slotLabel = getAvatarSlotLabel(slotDef.key, lang);
                  return (
                    <Pressable
                      key={slotDef.key}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: isActive, disabled: isSaving }}
                      accessibilityLabel={
                        modified
                          ? t('avatar.slotModifiedA11y', { label: slotLabel })
                          : slotLabel
                      }
                      disabled={isSaving}
                      onPress={() => handleSelectSlotTab(slotDef.key)}
                      style={({ pressed }) => [
                        styles.slotTab,
                        {
                          backgroundColor: isActive
                            ? palette.secondary
                            : isDark
                              ? '#0F172A'
                              : '#FFFFFF',
                          borderColor: isActive ? palette.secondary : palette.borderLight,
                        },
                        pressed && !isSaving && !isActive && styles.buttonPressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.slotTabText,
                          { color: isActive ? '#FFFFFF' : palette.textSub },
                        ]}
                      >
                        {slotLabel}
                      </Text>
                      {modified ? (
                        <View
                          style={[
                            styles.slotModifiedDot,
                            { backgroundColor: isActive ? '#FDE68A' : '#F59E0B' },
                          ]}
                        />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>

              {/* Parts grid (3 columns mobile / 4 columns >= 769px) */}
              {gridEntries.length === 0 ? (
                <View style={styles.emptySlotBox}>
                  <Text style={[styles.emptySlotText, { color: palette.textSub }]}>
                    {t('avatar.emptySlot')}
                  </Text>
                </View>
              ) : (
                <View style={[styles.partsGrid, { gap: isWideViewport ? 12 : 10 }]}>
                  {gridRows.map((row, rowIndex) => (
                    <View
                      key={`${activeSlotDef.key}-row-${rowIndex}`}
                      style={[styles.partsGridRow, { gap: isWideViewport ? 12 : 10 }]}
                    >
                      {row.map((entry) => {
                        if (entry.kind === 'none') {
                          return (
                            <AvatarPartCard
                              key={entry.key}
                              name={t('avatar.none')}
                              imagePath={null}
                              unlocked
                              isApplied={appliedForActiveSlot === null}
                              isPreview={previewForActiveSlot === null}
                              disabled={isSaving}
                              onPress={handleSelectNone}
                            />
                          );
                        }

                        const { part } = entry;
                        return (
                          <AvatarPartCard
                            key={entry.key}
                            name={part.name}
                            imagePath={part.image_path}
                            unlocked={part.unlocked}
                            isApplied={appliedForActiveSlot === part.code}
                            isPreview={previewForActiveSlot === part.code}
                            unlockConditionText={
                              part.unlocked ? undefined : formatAvatarUnlockCondition(part, lang)
                            }
                            disabled={isSaving}
                            onPress={() => handleSelectPart(part)}
                            onLockedPress={handlePressLockedPart}
                          />
                        );
                      })}

                      {/* Fill trailing cells so the last row keeps identical column widths */}
                      {Array.from({ length: gridColumns - row.length }).map((_, padIndex) => (
                        <View
                          key={`${activeSlotDef.key}-pad-${rowIndex}-${padIndex}`}
                          style={styles.gridSpacer}
                        />
                      ))}
                    </View>
                  ))}
                </View>
              )}
            </View>
          )
        ) : activeSubTab === 'item' ? (
          <ItemsSection
            data={itemsData}
            isLoading={isItemsLoading}
            isError={isItemsError}
            error={itemsError}
            onRetry={refetchItems}
          />
        ) : (
          <GachaSection
            data={itemsData}
            isLoading={isItemsLoading}
            isError={isItemsError}
            error={itemsError}
            onRetry={refetchItems}
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
    alignItems: 'center',
  },
  innerContainer: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 16,
  },
  subTabBar: {
    flexDirection: 'row',
    gap: 6,
    padding: 6,
    borderRadius: 16,
    borderWidth: 1,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 1,
  },
  subTabButton: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  subTabButtonActive: {
    shadowColor: '#0051D5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 2,
  },
  subTabButtonPressed: {
    opacity: 0.8,
  },
  subTabText: {
    fontSize: 13,
    fontWeight: '700',
  },
  card: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  avatarSectionCompact: {
    padding: 16,
    gap: 16,
  },
  avatarSectionWide: {
    padding: 20,
    gap: 16,
  },
  sectionHeader: {
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  previewArea: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  previewFrame: {
    borderRadius: 16,
    borderWidth: 2,
    padding: 4,
    overflow: 'hidden',
    flexShrink: 0,
  },
  previewFrameCompact: {
    width: 96,
    height: 128,
  },
  previewFrameWide: {
    width: 120,
    height: 160,
  },
  previewInfo: {
    flex: 1,
    minWidth: 0,
    gap: 10,
  },
  previewSummary: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 21,
  },
  previewActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  applyButton: {
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 22,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyButtonDisabled: {
    opacity: 0.7,
  },
  applyButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  slotTabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  slotTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1.5,
  },
  slotTabText: {
    fontSize: 12,
    fontWeight: '700',
  },
  slotModifiedDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  partsGrid: {
    width: '100%',
  },
  partsGridRow: {
    flexDirection: 'row',
    width: '100%',
  },
  gridSpacer: {
    flex: 1,
  },
  loadingCard: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    fontWeight: '500',
  },
  errorCard: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    gap: 12,
  },
  errorText: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 20,
  },
  retryButton: {
    minHeight: 38,
    paddingVertical: 6,
    paddingHorizontal: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  emptyCard: {
    padding: 24,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySubtitle: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  emptySlotBox: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  emptySlotText: {
    fontSize: 13,
    fontWeight: '500',
  },
  buttonPressed: {
    opacity: 0.82,
  },
});
