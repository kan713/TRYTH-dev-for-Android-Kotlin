import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';

import { useExchangeItem, useUseXpBoost } from '@/hooks/use-items-gacha';
import { useI18n, type TranslationKey } from '@/i18n';
import { formatRemainingMinutes } from '@/lib/geo';
import {
  formatCoinAmount,
  getMatchedActiveItemEffects,
} from '@/lib/items-gacha-api';
import { playSound } from '@/lib/sound';
import type { ItemListEntry, ItemsListData } from '@/types/items-gacha';

const USAGE_GUIDE_KEYS: Record<string, TranslationKey | undefined> = {
  xp_boost: 'items.usageGuide.xp_boost',
  range_ticket: 'items.usageGuide.range_ticket',
  hint_ticket: 'items.usageGuide.hint_ticket',
  peek_ticket: 'items.usageGuide.peek_ticket',
};

interface ItemFeedbackState {
  message: string;
  isError: boolean;
}

export interface ItemsSectionProps {
  data: ItemsListData | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => Promise<unknown>;
}

/**
 * Items subtab reproducing Web `html/avatar.html` (`#itemSection`, lines 90-104),
 * `html/script/avatar/script.js` (lines 689-916), and `html/css/mypage/style.css` (lines 1888-2089):
 * - Owned items list (`所持アイテム`) with counts (`×N`), descriptions, and live active-effect
 *   badges (`効果中（残り約N分）`) synced with `GET /api/items/list.php` (including `range_ticket`
 *   and `peek_ticket` effects activated on Map / Quiz).
 * - Direct `使う` / `効果中` action for `xp_boost` with Web's confirmation prompt
 *   (`POST /api/items/use.php` `{ item_code: 'xp_boost' }`).
 * - Coin exchange shop (`コイン交換所`) for items with non-null `coin_price`
 *   (`POST /api/items/exchange.php`), enforcing affordability and `max_hold` disablement
 *   matching Web while the server remains authoritative.
 */
export function ItemsSection({
  data,
  isLoading,
  isError,
  error,
  onRetry,
}: ItemsSectionProps) {
  const isDark = useColorScheme() === 'dark';
  const { width: windowWidth } = useWindowDimensions();
  const { t } = useI18n();
  const isCompactViewport = windowWidth <= 640;
  const isWideViewport = windowWidth >= 769;

  const useXpBoostMutation = useUseXpBoost();
  const exchangeMutation = useExchangeItem();

  const [feedback, setFeedback] = useState<ItemFeedbackState | null>(null);
  const [exchangingCode, setExchangingCode] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Re-evaluate expiring active-effect badges every 15s while open (consistent with SpotCard.tsx).
  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => clearInterval(interval);
  }, []);

  const isBusy = useXpBoostMutation.isPending || exchangeMutation.isPending;

  const palette = useMemo(
    () => ({
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      surfaceBg: isDark ? '#0F172A' : '#F8F9FF',
      exchangeCardBg: isDark ? '#0F172A' : '#FFFFFF',
      borderLight: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      primaryBlue: isDark ? '#3B82F6' : '#0051D5',
      disabledBg: isDark ? '#475569' : '#94A3B8',
      spinnerColor: isDark ? '#22C55E' : '#15803D',
      activeBadgeBg: isDark ? '#0C4A6E' : '#E0F2FE',
      activeBadgeBorder: isDark ? '#0284C7' : '#BAE6FD',
      activeBadgeText: isDark ? '#7DD3FC' : '#0369A1',
      coinPillBg: isDark ? '#451A03' : '#FEF3C7',
      coinPillBorder: isDark ? '#B45309' : '#FDE68A',
      coinPillText: isDark ? '#FDE68A' : '#92400E',
      priceText: isDark ? '#FBBF24' : '#92400E',
      successBg: isDark ? '#064E3B' : '#ECFDF5',
      successBorder: isDark ? '#10B981' : '#6EE7B7',
      successText: isDark ? '#6EE7B7' : '#065F46',
      errorBg: isDark ? '#450A0A' : '#FEF2F2',
      errorBorder: isDark ? '#7F1D1D' : '#FCA5A5',
      errorText: isDark ? '#FCA5A5' : '#991B1B',
    }),
    [isDark]
  );

  const showItemFeedback = useCallback((message: string, isError: boolean) => {
    playSound(isError ? 'error' : 'success');
    setFeedback({ message, isError });
  }, []);

  const handleConfirmUseXpBoost = useCallback(() => {
    if (isBusy) return;

    Alert.alert(
      t('items.xpBoostTitle'),
      t('items.xpBoostConfirm'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('items.useBtn'),
          onPress: () => {
            void (async () => {
              setFeedback(null);
              try {
                const outcome = await useXpBoostMutation.mutateAsync();
                if (!outcome.ok) {
                  showItemFeedback(outcome.message || t('items.useFailed'), true);
                  return;
                }
                setNowMs(Date.now());
                showItemFeedback(t('items.xpBoostSuccess'), false);
              } catch {
                showItemFeedback(t('items.useNetworkError'), true);
              }
            })();
          },
        },
      ]
    );
  }, [isBusy, showItemFeedback, t, useXpBoostMutation]);

  const handleExchangeItem = useCallback(
    async (item: ItemListEntry) => {
      if (isBusy) return;
      const targetName = item.name || item.code;
      setFeedback(null);
      setExchangingCode(item.code);

      try {
        const outcome = await exchangeMutation.mutateAsync(item.code);
        if (!outcome.ok) {
          showItemFeedback(outcome.message || t('items.exchangeFailed'), true);
          return;
        }
        showItemFeedback(t('items.exchangeSuccess', { name: targetName }), false);
      } catch {
        showItemFeedback(t('items.exchangeNetworkError'), true);
      } finally {
        setExchangingCode(null);
      }
    },
    [exchangeMutation, isBusy, showItemFeedback, t]
  );

  if (isLoading && !data) {
    return (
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
    );
  }

  if (isError && !data) {
    return (
      <View
        style={[
          styles.errorCard,
          {
            backgroundColor: palette.errorBg,
            borderColor: palette.errorBorder,
          },
        ]}
      >
        <Text style={[styles.errorCardText, { color: palette.errorText }]}>
          {error instanceof Error && error.message
            ? error.message
            : t('items.fetchError')}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.retry')}
          onPress={() => void onRetry()}
          style={({ pressed }) => [
            styles.retryButton,
            { backgroundColor: palette.primaryBlue },
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.retryButtonText}>{t('common.retry')}</Text>
        </Pressable>
      </View>
    );
  }

  if (!data || !data.loggedIn) {
    return (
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
          {t('items.loginSubtitle')}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.reload')}
          onPress={() => void onRetry()}
          style={({ pressed }) => [
            styles.retryButton,
            { backgroundColor: palette.primaryBlue },
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.retryButtonText}>{t('common.reload')}</Text>
        </Pressable>
      </View>
    );
  }

  const items = data.items;
  const coinBalance = Math.max(0, Number(data.coinBalance || 0));
  const exchangeableItems = items.filter(
    (item) => item.coin_price !== null && item.coin_price !== undefined
  );

  return (
    <View
      style={[
        styles.card,
        isCompactViewport ? styles.sectionCompact : styles.sectionWide,
        {
          backgroundColor: palette.cardBg,
          borderColor: palette.cardBorder,
        },
      ]}
    >
      {/* Section header */}
      <View style={[styles.sectionHeader, { borderBottomColor: palette.borderLight }]}>
        <Text style={[styles.sectionTitle, { color: palette.textMain }]}>
          {t('items.sectionTitle')}
        </Text>
      </View>

      {/* Coin balance summary row (Web #373: 所持コイン) */}
      <View
        style={[
          styles.summaryRow,
          {
            backgroundColor: palette.surfaceBg,
            borderColor: palette.borderLight,
          },
        ]}
      >
        <Text style={[styles.summaryLabel, { color: palette.textSub }]}>
          {t('gacha.heldCoinsLabel')}
        </Text>
        <View
          style={[
            styles.coinPill,
            {
              backgroundColor: palette.coinPillBg,
              borderColor: palette.coinPillBorder,
            },
          ]}
        >
          <Text style={[styles.coinPillText, { color: palette.coinPillText }]}>
            {t('items.priceCoins', { coins: formatCoinAmount(coinBalance) })}
          </Text>
        </View>
      </View>

      {/* Feedback banner (matching .item-feedback) */}
      {feedback ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.feedbackBanner,
            {
              backgroundColor: feedback.isError ? palette.errorBg : palette.successBg,
              borderColor: feedback.isError ? palette.errorBorder : palette.successBorder,
            },
          ]}
        >
          <Text
            style={[
              styles.feedbackText,
              { color: feedback.isError ? palette.errorText : palette.successText },
            ]}
          >
            {feedback.message}
          </Text>
        </View>
      ) : null}

      {/* Subsection 1: Owned items (所持アイテム) */}
      <View style={styles.subsection}>
        <Text style={[styles.subsectionTitle, { color: palette.textMain }]}>
          {t('items.ownedTitle')}
        </Text>

        {items.length === 0 ? (
          <Text style={[styles.emptyListText, { color: palette.textSub }]}>
            {t('items.emptyOwned')}
          </Text>
        ) : (
          <View style={styles.itemList}>
            {items.map((item) => {
              const qty = Math.max(0, Number(item.quantity || 0));
              const matchedEffects = getMatchedActiveItemEffects(item, data.activeEffects, nowMs);
              const isEffectActive = matchedEffects.length > 0;
              const maxRemainingSec = isEffectActive
                ? Math.max(...matchedEffects.map((entry) => entry.remainingSec))
                : 0;

              const isXpBoost = item.code === 'xp_boost';
              const usageGuideKey = USAGE_GUIDE_KEYS[item.code];
              const useDisabled = isBusy || qty <= 0 || isEffectActive;
              const useLabel = isEffectActive ? t('items.activeShort') : t('items.useBtn');

              return (
                <View
                  key={item.code}
                  style={[
                    styles.itemRow,
                    isCompactViewport ? styles.itemRowCompact : styles.itemRowWide,
                    {
                      backgroundColor: palette.surfaceBg,
                      borderColor: palette.borderLight,
                    },
                  ]}
                >
                  <View style={styles.itemRowInfo}>
                    <View style={styles.itemRowHeader}>
                      <Text style={[styles.itemName, { color: palette.textMain }]}>
                        {item.name || item.code}
                      </Text>
                      {isEffectActive ? (
                        <View
                          style={[
                            styles.activeBadge,
                            {
                              backgroundColor: palette.activeBadgeBg,
                              borderColor: palette.activeBadgeBorder,
                            },
                          ]}
                        >
                          <Text
                            style={[styles.activeBadgeText, { color: palette.activeBadgeText }]}
                          >
                            {t('items.activeBadge', {
                              mins: formatRemainingMinutes(maxRemainingSec),
                            })}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    {item.description ? (
                      <Text style={[styles.itemDesc, { color: palette.textSub }]}>
                        {item.description}
                      </Text>
                    ) : null}
                    {usageGuideKey ? (
                      <Text style={[styles.itemDesc, { color: palette.textSub }]}>
                        {t(usageGuideKey)}
                      </Text>
                    ) : null}
                  </View>

                  <View
                    style={[
                      styles.itemRowRight,
                      isCompactViewport && [
                        styles.itemRowRightCompact,
                        { borderTopColor: palette.borderLight },
                      ],
                    ]}
                  >
                    <Text
                      style={[
                        styles.itemQty,
                        isCompactViewport && styles.itemQtyCompact,
                        { color: palette.textMain },
                      ]}
                    >
                      {`×${qty}`}
                    </Text>

                    {isXpBoost ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('items.useA11y', {
                          name: item.name || item.code,
                          action: useLabel,
                        })}
                        accessibilityState={{
                          disabled: useDisabled,
                          busy: useXpBoostMutation.isPending,
                        }}
                        disabled={useDisabled}
                        onPress={handleConfirmUseXpBoost}
                        style={({ pressed }) => [
                          styles.actionButton,
                          {
                            backgroundColor: useDisabled ? palette.disabledBg : palette.primaryBlue,
                          },
                          useDisabled && styles.actionButtonDisabled,
                          pressed && !useDisabled && styles.buttonPressed,
                        ]}
                      >
                        {useXpBoostMutation.isPending ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Text style={styles.actionButtonText}>{useLabel}</Text>
                        )}
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* Subsection 2: Coin exchange shop (コイン交換所) */}
      <View style={styles.subsection}>
        <View style={styles.subsectionHeaderRow}>
          <Text style={[styles.subsectionTitle, { color: palette.textMain }]}>
            {t('items.exchangeTitle')}
          </Text>
          <View
            style={[
              styles.coinPill,
              {
                backgroundColor: palette.coinPillBg,
                borderColor: palette.coinPillBorder,
              },
            ]}
          >
            <Text style={[styles.coinPillText, { color: palette.coinPillText }]}>
              {t('items.heldCoins', { coins: formatCoinAmount(data.coinBalance) })}
            </Text>
          </View>
        </View>

        {exchangeableItems.length === 0 ? (
          <Text style={[styles.emptyListText, { color: palette.textSub }]}>
            {t('items.emptyExchange')}
          </Text>
        ) : (
          <View
            style={[
              styles.exchangeArea,
              isWideViewport ? styles.exchangeAreaWide : styles.exchangeAreaStack,
            ]}
          >
            {exchangeableItems.map((item) => {
              const price = Math.max(0, Number(item.coin_price || 0));
              const qty = Math.max(0, Number(item.quantity || 0));
              const maxHold = Math.max(0, Number(item.max_hold || 0));
              const isAtLimit = maxHold > 0 && qty >= maxHold;
              const isAffordable = data.coinBalance >= price;
              const btnDisabled = isBusy || !isAffordable || isAtLimit;
              const isThisExchanging = exchangeMutation.isPending && exchangingCode === item.code;

              const disabledReason = isAtLimit
                ? t('items.atLimitHint')
                : !isAffordable
                  ? t('items.insufficientCoinsHint')
                  : undefined;

              const shortageNote = isAtLimit
                ? t('items.atLimitHint')
                : !isAffordable
                  ? t('items.shortageNote', {
                      remaining: formatCoinAmount(price - data.coinBalance),
                    })
                  : null;

              return (
                <View
                  key={item.code}
                  style={[
                    styles.exchangeCard,
                    isWideViewport && styles.exchangeCardWide,
                    {
                      backgroundColor: palette.exchangeCardBg,
                      borderColor: palette.borderLight,
                    },
                  ]}
                >
                  <View style={styles.exchangeInfo}>
                    <Text style={[styles.itemName, { color: palette.textMain }]}>
                      {item.name || item.code}
                    </Text>
                    <View style={styles.exchangeMeta}>
                      <Text style={[styles.exchangePrice, { color: palette.priceText }]}>
                        {t('items.priceCoins', { coins: formatCoinAmount(price) })}
                      </Text>
                      <Text style={[styles.exchangeHolding, { color: palette.textSub }]}>
                        {maxHold > 0
                          ? t('items.holdingCountWithMax', { qty, max: maxHold })
                          : t('items.holdingCount', { qty })}
                      </Text>
                    </View>
                    {shortageNote ? (
                      <Text style={[styles.exchangeHolding, { color: palette.textSub }]}>
                        {shortageNote}
                      </Text>
                    ) : null}
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('items.exchangeA11y', {
                      name: item.name || item.code,
                    })}
                    accessibilityHint={disabledReason}
                    accessibilityState={{
                      disabled: btnDisabled,
                      busy: isThisExchanging,
                    }}
                    disabled={btnDisabled}
                    onPress={() => void handleExchangeItem(item)}
                    style={({ pressed }) => [
                      styles.actionButton,
                      styles.exchangeButton,
                      {
                        backgroundColor: btnDisabled ? palette.disabledBg : palette.primaryBlue,
                      },
                      btnDisabled && styles.actionButtonDisabled,
                      pressed && !btnDisabled && styles.buttonPressed,
                    ]}
                  >
                    {isThisExchanging ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.actionButtonText}>{t('items.exchangeBtn')}</Text>
                    )}
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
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
  sectionCompact: {
    padding: 16,
    gap: 16,
  },
  sectionWide: {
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
  feedbackBanner: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  feedbackText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  subsection: {
    gap: 10,
  },
  subsectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  subsectionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  summaryLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  coinPill: {
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  coinPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  itemList: {
    gap: 10,
  },
  itemRow: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  itemRowWide: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  itemRowCompact: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  itemRowInfo: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  itemRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
  },
  activeBadge: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  activeBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  itemDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  itemRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 0,
  },
  itemRowRightCompact: {
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
  },
  itemQty: {
    fontSize: 14,
    fontWeight: '700',
    minWidth: 36,
    textAlign: 'right',
  },
  itemQtyCompact: {
    textAlign: 'left',
  },
  actionButton: {
    minHeight: 34,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 64,
  },
  actionButtonDisabled: {
    opacity: 0.7,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  exchangeArea: {
    gap: 10,
  },
  exchangeAreaStack: {
    flexDirection: 'column',
  },
  exchangeAreaWide: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  exchangeCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'space-between',
    gap: 10,
  },
  exchangeCardWide: {
    flex: 1,
    minWidth: 200,
  },
  exchangeInfo: {
    gap: 4,
  },
  exchangeMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    flexWrap: 'wrap',
  },
  exchangePrice: {
    fontSize: 12,
    fontWeight: '700',
  },
  exchangeHolding: {
    fontSize: 12,
    fontWeight: '600',
  },
  exchangeButton: {
    width: '100%',
  },
  emptyListText: {
    fontSize: 13,
    paddingVertical: 8,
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
  errorCardText: {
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
  buttonPressed: {
    opacity: 0.82,
  },
});
