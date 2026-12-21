import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';

import { GachaRatesModal } from '@/components/avatar/GachaRatesModal';
import { GachaResultModal } from '@/components/avatar/GachaResultModal';
import {
  GachaVideoModal,
  useGachaVideoPresenter,
} from '@/components/avatar/GachaVideoModal';
import { useDrawGacha } from '@/hooks/use-items-gacha';
import { useI18n } from '@/i18n';
import {
  formatCoinAmount,
  GACHA_COST_COIN,
  isGachaAvatarResult,
  type GachaPreResultPresenter,
  type GachaVideoOutcome,
} from '@/lib/items-gacha-api';
import { playSound } from '@/lib/sound';
import type { GachaDrawResult, ItemsListData } from '@/types/items-gacha';

interface GachaFeedbackState {
  message: string;
  isError: boolean;
}

/**
 * Presentation state machine for gacha draws:
 * - `'idle'`: ready to draw
 * - `'drawing'`: `POST /api/gacha/draw.php` & shared query refreshes in flight
 * - `'presenting_video'`: Slice 3 video-playback slot (`server-delivered mp4` via `expo-video`)
 * - `'showing_result'`: `GachaResultModal` visible
 */
type GachaDrawPhase = 'idle' | 'drawing' | 'presenting_video' | 'showing_result';

export interface GachaSectionProps {
  data: ItemsListData | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => Promise<unknown>;
  /**
   * Optional pre-result presentation hook run between draw completion and opening
   * `GachaResultModal`. Defaults to the Slice 3c `expo-video` presenter (`useGachaVideoPresenter`)
   * streaming server-delivered mp4s from `${getApiBaseUrl()}/assets/gacha/`.
   */
  preResultPresenter?: GachaPreResultPresenter;
}

/**
 * Gacha subtab reproducing Web `html/avatar.html` (`#gachaSection`, lines 106-120),
 * `html/script/avatar/script.js` (lines 918-1270), and `html/css/mypage/style.css`
 * (lines 2091-2390):
 * - Coin balance summary pill (`所持コイン` / `N コイン`)
 * - Draw CTA (`ガチャを引く（100コイン）` / `抽選中…`) disabled when drawing or coins < 100
 * - Prize probability catalog CTA (`提供割合`) opening `GachaRatesModal` (`GET /api/gacha/rates.php`)
 * - Server-authoritative draw (`POST /api/gacha/draw.php`) followed by shared cache refresh
 *   (`['items']`, `['map', 'itemEffects']`, `['avatar']`, `['profile']`), Slice 3 video
 *   insertion hook (`presenting_video`), and `GachaResultModal`.
 */
export function GachaSection({
  data,
  isLoading,
  isError,
  error,
  onRetry,
  preResultPresenter,
}: GachaSectionProps) {
  const isDark = useColorScheme() === 'dark';
  const { width: windowWidth } = useWindowDimensions();
  const isCompactViewport = windowWidth <= 640;
  const { t } = useI18n();

  const drawMutation = useDrawGacha();
  const {
    presenter: defaultVideoPresenter,
    modalProps: videoModalProps,
  } = useGachaVideoPresenter();
  const effectivePresenter = preResultPresenter ?? defaultVideoPresenter;

  const [drawPhase, setDrawPhase] = useState<GachaDrawPhase>('idle');
  const [drawnResult, setDrawnResult] = useState<GachaDrawResult | null>(null);
  const [ratesModalVisible, setRatesModalVisible] = useState(false);
  const [feedback, setFeedback] = useState<GachaFeedbackState | null>(null);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const palette = useMemo(
    () => ({
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      surfaceBg: isDark ? '#0F172A' : '#F8F9FF',
      borderLight: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      primaryBlue: isDark ? '#3B82F6' : '#0051D5',
      disabledBg: isDark ? '#475569' : '#94A3B8',
      ratesBg: isDark ? '#0F172A' : '#FFFFFF',
      ratesBorder: isDark ? '#475569' : '#CBD5E1',
      coinPillBg: isDark ? '#451A03' : '#FEF3C7',
      coinPillBorder: isDark ? '#B45309' : '#FDE68A',
      coinPillText: isDark ? '#FDE68A' : '#92400E',
      spinnerColor: isDark ? '#22C55E' : '#15803D',
      successBg: isDark ? '#064E3B' : '#ECFDF5',
      successBorder: isDark ? '#10B981' : '#6EE7B7',
      successText: isDark ? '#6EE7B7' : '#065F46',
      errorBg: isDark ? '#450A0A' : '#FEF2F2',
      errorBorder: isDark ? '#7F1D1D' : '#FCA5A5',
      errorText: isDark ? '#FCA5A5' : '#991B1B',
    }),
    [isDark]
  );

  const coinBalance = Math.max(0, Number(data?.coinBalance || 0));
  const isDrawingOrPresenting = drawPhase === 'drawing' || drawPhase === 'presenting_video';
  const hasInsufficientCoins = coinBalance < GACHA_COST_COIN;

  const showGachaFeedback = useCallback((message: string, isError: boolean) => {
    playSound(isError ? 'error' : 'success');
    setFeedback({ message, isError });
  }, []);

  const handleDraw = useCallback(async () => {
    if (drawPhase !== 'idle' || coinBalance < GACHA_COST_COIN) {
      return;
    }

    setFeedback(null);
    setDrawPhase('drawing');

    try {
      const outcome = await drawMutation.mutateAsync();
      if (!isMountedRef.current) {
        return;
      }

      if (!outcome.ok || !outcome.result) {
        showGachaFeedback(outcome.message || t('gacha.drawFailed'), true);
        setDrawPhase('idle');
        return;
      }

      const result = outcome.result;
      setDrawnResult(result);

      // Server-delivered gacha video presentation (spec §5.6 & §11 decision 3):
      // Runs between server draw + cache refresh and opening `GachaResultModal`.
      let videoOutcome: GachaVideoOutcome = { status: 'none', muted: false };
      setDrawPhase('presenting_video');
      try {
        const presented = await effectivePresenter(result);
        if (presented) {
          videoOutcome = presented;
        }
      } catch {
        // Video playback failure must never block showing the result modal (spec §5.6).
        videoOutcome = { status: 'error', muted: false };
      }

      if (!isMountedRef.current) {
        return;
      }
      setDrawPhase('showing_result');

      const isAvatarResult = isGachaAvatarResult(result);
      const isNewAvatarResult = isAvatarResult && result.duplicate !== true;
      const convertedCoin = Math.max(0, Number(result.converted_coin || 0));
      if (convertedCoin > 0 || result.duplicate === true) {
        playSound('coin');
      } else if (
        isNewAvatarResult ||
        videoOutcome.status !== 'ended' ||
        videoOutcome.muted
      ) {
        playSound('gacha');
      }
    } catch {
      if (!isMountedRef.current) {
        return;
      }
      showGachaFeedback(t('gacha.drawNetworkError'), true);
      setDrawPhase('idle');
    }
  }, [coinBalance, drawMutation, drawPhase, effectivePresenter, showGachaFeedback, t]);

  const handleCloseResultModal = useCallback(() => {
    setDrawnResult(null);
    setDrawPhase('idle');
  }, []);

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
            : t('gacha.fetchError')}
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
          {t('gacha.loginSubtitle')}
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

  const drawDisabled = isDrawingOrPresenting || hasInsufficientCoins;
  const drawButtonLabel = isDrawingOrPresenting
    ? t('gacha.drawingBtn')
    : hasInsufficientCoins
      ? t('gacha.drawBtnShortage', {
          cost: GACHA_COST_COIN,
          remaining: formatCoinAmount(GACHA_COST_COIN - coinBalance),
        })
      : t('gacha.drawBtn', { cost: GACHA_COST_COIN });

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
          {t('gacha.sectionTitle')}
        </Text>
      </View>

      {/* Coin balance summary row (matching .gacha-summary-row) */}
      <View
        style={[
          styles.summaryRow,
          {
            backgroundColor: palette.surfaceBg,
            borderColor: palette.borderLight,
          },
        ]}
      >
        <Text style={[styles.coinLabel, { color: palette.textSub }]}>
          {t('gacha.heldCoinsLabel')}
        </Text>
        <View
          style={[
            styles.coinBalancePill,
            {
              backgroundColor: palette.coinPillBg,
              borderColor: palette.coinPillBorder,
            },
          ]}
        >
          <Text style={[styles.coinBalanceText, { color: palette.coinPillText }]}>
            {t('items.priceCoins', { coins: formatCoinAmount(coinBalance) })}
          </Text>
        </View>
      </View>

      {/* Actions row (matching .gacha-actions) */}
      <View
        style={[
          styles.actionsRow,
          isCompactViewport ? styles.actionsRowCompact : styles.actionsRowWide,
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={drawButtonLabel}
          accessibilityHint={
            hasInsufficientCoins
              ? t('gacha.insufficientA11y', { cost: GACHA_COST_COIN })
              : undefined
          }
          accessibilityState={{
            disabled: drawDisabled,
            busy: isDrawingOrPresenting,
          }}
          disabled={drawDisabled}
          onPress={() => void handleDraw()}
          style={({ pressed }) => [
            styles.drawButton,
            isCompactViewport && styles.fullWidthButton,
            {
              backgroundColor: drawDisabled ? palette.disabledBg : palette.primaryBlue,
            },
            drawDisabled && styles.drawButtonDisabled,
            pressed && !drawDisabled && styles.buttonPressed,
          ]}
        >
          {isDrawingOrPresenting ? (
            <View style={styles.drawButtonContent}>
              <ActivityIndicator size="small" color="#FFFFFF" />
              <Text style={styles.drawButtonText}>{drawButtonLabel}</Text>
            </View>
          ) : (
            <Text style={styles.drawButtonText}>{drawButtonLabel}</Text>
          )}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('gacha.ratesBtn')}
          onPress={() => setRatesModalVisible(true)}
          style={({ pressed }) => [
            styles.ratesButton,
            isCompactViewport && styles.fullWidthButton,
            {
              backgroundColor: palette.ratesBg,
              borderColor: palette.ratesBorder,
            },
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={[styles.ratesButtonText, { color: palette.textMain }]}>
            {t('gacha.ratesBtn')}
          </Text>
        </Pressable>
      </View>

      {hasInsufficientCoins && !isDrawingOrPresenting ? (
        <Text style={[styles.insufficientHint, { color: palette.textSub }]}>
          {t('gacha.insufficientHint', {
            remaining: formatCoinAmount(GACHA_COST_COIN - coinBalance),
          })}
        </Text>
      ) : null}

      {/* Feedback banner (matching .gacha-feedback) */}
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

      {/* Modals: server-delivered gacha video, result modal, and probability rates modal */}
      <GachaVideoModal {...videoModalProps} />

      <GachaResultModal
        result={drawPhase === 'showing_result' ? drawnResult : null}
        onClose={handleCloseResultModal}
      />

      <GachaRatesModal
        visible={ratesModalVisible}
        onClose={() => setRatesModalVisible(false)}
      />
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
    gap: 14,
  },
  sectionWide: {
    padding: 20,
    gap: 14,
  },
  sectionHeader: {
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  sectionTitle: {
    fontSize: 16,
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
  coinLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  coinBalancePill: {
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
  },
  coinBalanceText: {
    fontSize: 13,
    fontWeight: '700',
  },
  actionsRow: {
    gap: 10,
  },
  actionsRowWide: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  actionsRowCompact: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  drawButton: {
    minHeight: 42,
    paddingVertical: 6,
    paddingHorizontal: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawButtonDisabled: {
    opacity: 0.7,
  },
  drawButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  drawButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  ratesButton: {
    minHeight: 42,
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratesButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  fullWidthButton: {
    width: '100%',
  },
  insufficientHint: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 17,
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
