import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { useI18n } from '@/i18n';
import type { QuizBadgeInfo } from '@/types/quiz';

const BADGE_FALLBACK_ASSET = require('@/assets/images/badge-fallback.png');

// Exact Web CSS cubic-bezier(0.22, 1.25, 0.36, 1) from html/css/quiz/quiz.css:139
const STAMP_POP_EASING = Easing.bezier(0.22, 1.25, 0.36, 1);
const GLOW_EASING = Easing.inOut(Easing.ease);
const TEXT_FADE_EASING = Easing.out(Easing.ease);

// Exact Web CSS timing: stampPopIn 850ms (0%->60% = 510ms, 60%->80% = 170ms, 80%->100% = 170ms)
const STAMP_SEG_1_MS = 510;
const STAMP_SEG_2_MS = 170;
const STAMP_SEG_3_MS = 170;
// Exact Web CSS timing: badgeGlow 2000ms infinite alternate; textFadeUp 500ms after 450ms delay
const GLOW_CYCLE_MS = 2000;
const TEXT_FADE_DELAY_MS = 450;
const TEXT_FADE_DURATION_MS = 500;

export interface BadgeAcquireAnimationProps {
  badgeInfo: QuizBadgeInfo | null;
  spotTitle: string;
}

/**
 * Reanimated (UI-thread) badge acquisition animation reproducing Web `html/css/quiz/quiz.css`
 * (`@keyframes stampPopIn`, `@keyframes badgeGlow`, `@keyframes textFadeUp`, lines 101-192)
 * and `html/script/quiz/quiz.js` (`renderBadgeAnimation`, lines 536-573):
 * - Inline celebration card rendered after a quiz clear (`is_cleared === true`), matching Web's
 *   non-modal placement above the "マップに戻る" CTA.
 * - Badge pops in over 850ms with `cubic-bezier(0.22, 1.25, 0.36, 1)`:
 *   opacity 0→1, scale 0.2→1.12→0.95→1.0, rotate -25deg→6deg→-3deg→0deg.
 * - Layered 176×176 radial glow behind the 156×156 badge wrapper (`inset: -10px`) pulses
 *   infinitely (2000ms ease-in-out alternate, scale 0.9↔1.15, opacity 0.65↔1.0).
 * - Acquisition message fades upward after 450ms delay over 500ms (`translateY: 8→0`, `opacity: 0→1`).
 * - Cleans up all Reanimated worklet animations on unmount and respects OS reduced-motion settings.
 */
export function BadgeAcquireAnimation({
  badgeInfo,
  spotTitle,
}: BadgeAcquireAnimationProps) {
  const isDark = useColorScheme() === 'dark';
  const reducedMotion = useReducedMotion();
  const { t, formatBadgeName } = useI18n();
  const imageUrl = badgeInfo?.imageUrl || '';
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const imageFailed = failedImageUrl === imageUrl && imageUrl !== '';
  const replayKey = `${badgeInfo?.spotId ?? 'none'}:${spotTitle}`;

  const popOpacity = useSharedValue(0);
  const popScale = useSharedValue(0.2);
  const popRotate = useSharedValue(-25);

  const glowScale = useSharedValue(0.9);
  const glowOpacity = useSharedValue(0.65);

  const textOpacity = useSharedValue(0);
  const textTranslateY = useSharedValue(8);

  useEffect(() => {
    if (reducedMotion) {
      popOpacity.value = 1;
      popScale.value = 1;
      popRotate.value = 0;
      glowScale.value = 1;
      glowOpacity.value = 0.85;
      textOpacity.value = 1;
      textTranslateY.value = 0;
      return;
    }

    // Reset before playing so switching spots or re-triggering replays cleanly.
    popOpacity.value = 0;
    popScale.value = 0.2;
    popRotate.value = -25;
    glowScale.value = 0.9;
    glowOpacity.value = 0.65;
    textOpacity.value = 0;
    textTranslateY.value = 8;

    // stampPopIn: 0% -> 60% (510ms) -> 80% (170ms) -> 100% (170ms) = 850ms
    popOpacity.value = withTiming(1, {
      duration: STAMP_SEG_1_MS,
      easing: STAMP_POP_EASING,
    });
    popScale.value = withSequence(
      withTiming(1.12, {
        duration: STAMP_SEG_1_MS,
        easing: STAMP_POP_EASING,
      }),
      withTiming(0.95, {
        duration: STAMP_SEG_2_MS,
        easing: STAMP_POP_EASING,
      }),
      withTiming(1, {
        duration: STAMP_SEG_3_MS,
        easing: STAMP_POP_EASING,
      })
    );
    popRotate.value = withSequence(
      withTiming(6, {
        duration: STAMP_SEG_1_MS,
        easing: STAMP_POP_EASING,
      }),
      withTiming(-3, {
        duration: STAMP_SEG_2_MS,
        easing: STAMP_POP_EASING,
      }),
      withTiming(0, {
        duration: STAMP_SEG_3_MS,
        easing: STAMP_POP_EASING,
      })
    );

    // badgeGlow: 2000ms ease-in-out infinite alternate (0.9->1.15, 0.65->1.0)
    glowScale.value = withRepeat(
      withTiming(1.15, {
        duration: GLOW_CYCLE_MS,
        easing: GLOW_EASING,
      }),
      -1,
      true
    );
    glowOpacity.value = withRepeat(
      withTiming(1, {
        duration: GLOW_CYCLE_MS,
        easing: GLOW_EASING,
      }),
      -1,
      true
    );

    // textFadeUp: 450ms delay, 500ms ease-out
    textOpacity.value = withDelay(
      TEXT_FADE_DELAY_MS,
      withTiming(1, { duration: TEXT_FADE_DURATION_MS, easing: TEXT_FADE_EASING })
    );
    textTranslateY.value = withDelay(
      TEXT_FADE_DELAY_MS,
      withTiming(0, { duration: TEXT_FADE_DURATION_MS, easing: TEXT_FADE_EASING })
    );

    return () => {
      cancelAnimation(popOpacity);
      cancelAnimation(popScale);
      cancelAnimation(popRotate);
      cancelAnimation(glowScale);
      cancelAnimation(glowOpacity);
      cancelAnimation(textOpacity);
      cancelAnimation(textTranslateY);
    };
  }, [
    glowOpacity,
    glowScale,
    popOpacity,
    popRotate,
    popScale,
    reducedMotion,
    replayKey,
    textOpacity,
    textTranslateY,
  ]);

  const badgeAnimatedStyle = useAnimatedStyle(() => ({
    opacity: popOpacity.value,
    transform: [
      { scale: popScale.value },
      { rotate: `${popRotate.value}deg` },
    ],
  }));

  const glowAnimatedStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
    transform: [{ scale: glowScale.value }],
  }));

  const textAnimatedStyle = useAnimatedStyle(() => ({
    opacity: textOpacity.value,
    transform: [{ translateY: textTranslateY.value }],
  }));

  const displayName = badgeInfo?.name || formatBadgeName(spotTitle);

  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.container,
        {
          backgroundColor: isDark ? '#052E16' : '#F4FBF7',
          borderColor: isDark ? '#166534' : '#CCE8D4',
        },
      ]}
    >
      <View style={styles.imageWrapper}>
        {/* Concentric radial glow approximating Web `.badge-img-wrapper::before`
            (`inset: -10px` = 176×176 radial-gradient gold -> emerald -> transparent) */}
        <Animated.View
          pointerEvents="none"
          style={[styles.glowLayer, glowAnimatedStyle]}
        >
          <View
            style={[
              styles.glowOuter,
              {
                backgroundColor: isDark
                  ? 'rgba(16, 185, 129, 0.10)'
                  : 'rgba(11, 102, 71, 0.08)',
              },
            ]}
          />
          <View
            style={[
              styles.glowMid,
              {
                backgroundColor: isDark
                  ? 'rgba(250, 204, 21, 0.16)'
                  : 'rgba(250, 204, 21, 0.24)',
              },
            ]}
          />
          <View
            style={[
              styles.glowCore,
              {
                backgroundColor: isDark
                  ? 'rgba(250, 204, 21, 0.26)'
                  : 'rgba(250, 204, 21, 0.40)',
              },
            ]}
          />
        </Animated.View>

        <Animated.View style={[styles.badgePopHolder, badgeAnimatedStyle]}>
          <Image
            source={!imageFailed && imageUrl ? { uri: imageUrl } : BADGE_FALLBACK_ASSET}
            placeholder={BADGE_FALLBACK_ASSET}
            placeholderContentFit="contain"
            contentFit="contain"
            cachePolicy="memory-disk"
            onError={() => setFailedImageUrl(imageUrl)}
            style={styles.badgeImage}
            accessibilityLabel={displayName}
          />
        </Animated.View>
      </View>

      <Animated.Text
        style={[
          styles.badgeText,
          { color: isDark ? '#86EFAC' : '#0B6647' },
          textAnimatedStyle,
        ]}
      >
        {t('quiz.badgeEarnedText', { name: displayName })}
      </Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    marginTop: 16,
    paddingVertical: 20,
    paddingHorizontal: 16,
    borderWidth: 2,
    borderRadius: 12,
  },
  imageWrapper: {
    width: 156,
    height: 156,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  glowLayer: {
    position: 'absolute',
    width: 176,
    height: 176,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glowOuter: {
    position: 'absolute',
    width: 176,
    height: 176,
    borderRadius: 88,
  },
  glowMid: {
    position: 'absolute',
    width: 136,
    height: 136,
    borderRadius: 68,
  },
  glowCore: {
    position: 'absolute',
    width: 96,
    height: 96,
    borderRadius: 48,
  },
  badgePopHolder: {
    width: 144,
    height: 144,
    borderRadius: 72,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 6,
  },
  badgeImage: {
    width: 144,
    height: 144,
  },
  badgeText: {
    fontWeight: '700',
    fontSize: 16,
    lineHeight: 23,
    textAlign: 'center',
  },
});
