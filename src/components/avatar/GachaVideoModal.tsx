import {
  useVideoPlayer,
  VideoView,
  type PlayerBuilderOptions,
  type VideoPlayer,
  type VideoViewProps,
} from 'expo-video';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { FadeIn, useReducedMotion, ZoomIn } from 'react-native-reanimated';

import { useI18n } from '@/i18n';
import {
  GACHA_VIDEO_TIMEOUT_MS,
  resolveGachaVideoUrl,
  type GachaPreResultPresenter,
  type GachaVideoOutcome,
  type GachaVideoOutcomeStatus,
} from '@/lib/items-gacha-api';
import { restoreEffectAudioMode } from '@/lib/sound';
import type { GachaDrawResult } from '@/types/items-gacha';

const FULLSCREEN_DISABLED_OPTIONS: NonNullable<VideoViewProps['fullscreenOptions']> = {
  enable: false,
};
const GACHA_VIDEO_PLAYER_BUILDER_OPTIONS: PlayerBuilderOptions = {
  videoChangeFrameRateStrategy: 'off',
};

function setupGachaVideoPlayer(player: VideoPlayer): void {
  player.loop = false;
  // Owner decision 2026-12-18: expo-video cannot honor the iOS silent switch
  // (it forces the audio session to `.playback`), so the video is always muted
  // and the #344 effect sounds carry the audio.
  player.muted = true;
  player.audioMixingMode = 'auto';
  player.allowsExternalPlayback = false;
  player.staysActiveInBackground = false;
  player.showNowPlayingNotification = false;
}

export interface GachaVideoPresentation {
  result: GachaDrawResult;
  videoUrl: string;
  playId: number;
}

export interface GachaVideoModalProps {
  presentation: GachaVideoPresentation | null;
  onFinish: (outcome: GachaVideoOutcome) => void;
}

export interface GachaVideoPresenterController {
  presenter: GachaPreResultPresenter;
  modalProps: GachaVideoModalProps;
}

/**
 * Provides the Slice 3c `GachaPreResultPresenter` backed by `<GachaVideoModal>` (`expo-video`).
 *
 * Mirrors Web `playGachaVideo(result)` (`html/script/avatar/script.js` lines 992-1092):
 * - Maps `result.code` via `resolveGachaVideoUrl` to `${getApiBaseUrl()}/assets/gacha/gacha_<code>.mp4`.
 * - Resolves immediately when a prize code has no mapped video.
 * - Resolves when the video finishes (`playToEnd`), is skipped (button, backdrop tap, or back press),
 *   fails to load/play (`status === 'error'` or `play()` throws), or hits the 9,000 ms Web timeout.
 * - Never rejects, ensuring video playback failure cannot block `GachaResultModal` (spec §5.6).
 */
export function useGachaVideoPresenter(): GachaVideoPresenterController {
  const [presentation, setPresentation] = useState<GachaVideoPresentation | null>(null);
  const resolverRef = useRef<((outcome: GachaVideoOutcome) => void) | null>(null);
  const playIdRef = useRef(0);

  const handleFinish = useCallback((outcome: GachaVideoOutcome) => {
    restoreEffectAudioMode();
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setPresentation(null);
    if (resolve) {
      resolve(outcome);
    }
  }, []);

  const presenter = useCallback<GachaPreResultPresenter>((result) => {
    const videoUrl = resolveGachaVideoUrl(result.code);
    if (!videoUrl) {
      return Promise.resolve({ status: 'none', muted: false });
    }

    if (resolverRef.current) {
      const previousResolve = resolverRef.current;
      resolverRef.current = null;
      previousResolve({ status: 'skipped', muted: true });
    }

    playIdRef.current += 1;
    const playId = playIdRef.current;

    return new Promise<GachaVideoOutcome>((resolve) => {
      resolverRef.current = resolve;
      setPresentation({ result, videoUrl, playId });
    });
  }, []);

  useEffect(() => {
    return () => {
      const resolve = resolverRef.current;
      resolverRef.current = null;
      if (resolve) {
        resolve({ status: 'skipped', muted: true });
      }
    };
  }, []);

  return {
    presenter,
    modalProps: {
      presentation,
      onFinish: handleFinish,
    },
  };
}

interface GachaVideoPlayerContentProps {
  presentation: GachaVideoPresentation;
  onFinish: (outcome: GachaVideoOutcome) => void;
}

function GachaVideoPlayerContent({ presentation, onFinish }: GachaVideoPlayerContentProps) {
  const isDark = useColorScheme() === 'dark';
  const reducedMotion = useReducedMotion();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { t } = useI18n();

  const [isBuffering, setIsBuffering] = useState(true);

  const finishedRef = useRef(false);
  const onFinishRef = useRef(onFinish);
  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  const videoSource = useMemo(
    () => ({
      uri: presentation.videoUrl,
      contentType: 'progressive' as const,
      useCaching: true,
    }),
    [presentation.videoUrl]
  );

  const player = useVideoPlayer(
    videoSource,
    setupGachaVideoPlayer,
    GACHA_VIDEO_PLAYER_BUILDER_OPTIONS
  );

  const finishOnce = useCallback(
    (status: GachaVideoOutcomeStatus) => {
      if (finishedRef.current) {
        return;
      }
      finishedRef.current = true;
      let wasMuted = false;
      try {
        wasMuted = Boolean(player.muted);
      } catch {
        // Ignore if native player is already released.
      }
      onFinishRef.current({ status, muted: wasMuted });
    },
    [player]
  );

  const handleSkip = useCallback(() => {
    finishOnce('skipped');
  }, [finishOnce]);

  useEffect(() => {
    if (finishedRef.current) {
      return;
    }

    if (player.status === 'error') {
      console.warn(
        '[gacha video] initial player status is error, falling back to result:',
        presentation.result.code,
        presentation.videoUrl
      );
      finishOnce('error');
      return;
    }

    const timeoutId = setTimeout(() => {
      console.warn(
        '[gacha video] playback timed out, falling back to result:',
        presentation.result.code,
        presentation.videoUrl
      );
      finishOnce('timeout');
    }, GACHA_VIDEO_TIMEOUT_MS);

    const playToEndSub = player.addListener('playToEnd', () => {
      finishOnce('ended');
    });

    const statusSub = player.addListener('statusChange', ({ status, error }) => {
      if (status === 'error') {
        console.warn(
          '[gacha video] playback error, falling back to result:',
          presentation.result.code,
          presentation.videoUrl,
          error?.message ?? 'unknown error'
        );
        finishOnce('error');
        return;
      }

      if (status === 'readyToPlay' && !finishedRef.current && !player.playing) {
        try {
          player.play();
        } catch (err) {
          console.warn(
            '[gacha video] play() on readyToPlay failed, falling back to result:',
            presentation.result.code,
            presentation.videoUrl,
            err
          );
          finishOnce('error');
        }
      }
    });

    const playingSub = player.addListener('playingChange', ({ isPlaying }) => {
      if (isPlaying) {
        setIsBuffering(false);
      }
    });

    try {
      player.play();
    } catch (err) {
      console.warn(
        '[gacha video] play() failed, falling back to result:',
        presentation.result.code,
        presentation.videoUrl,
        err
      );
      finishOnce('error');
    }

    return () => {
      clearTimeout(timeoutId);
      playToEndSub.remove();
      statusSub.remove();
      playingSub.remove();
      try {
        player.pause();
      } catch {
        // Ignore pause errors during unmount/release.
      }
    };
  }, [finishOnce, player, presentation.result.code, presentation.videoUrl]);

  const handleFirstFrameRender = useCallback(() => {
    setIsBuffering(false);
  }, []);

  const palette = useMemo(
    () => ({
      dialogBg: isDark ? '#1E293B' : '#FFFFFF',
      border: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      videoBg: isDark ? '#0F172A' : '#E0F2FE',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      spinnerColor: isDark ? '#60A5FA' : '#0051D5',
      skipBg: isDark ? '#0F172A' : '#FFFFFF',
      skipBorder: isDark ? '#475569' : '#CBD5E1',
    }),
    [isDark]
  );

  // Match Web `.gacha-video-dialog { width: min(92vw, 400px); }` and
  // `.gacha-video { width: 100%; aspect-ratio: 9 / 16; max-height: 72vh; }`
  const dialogWidth = Math.min(Math.floor(windowWidth * 0.92), 400);
  const innerWidth = Math.max(160, dialogWidth - 40);
  const maxVideoHeight = Math.max(200, Math.floor(windowHeight * 0.72));
  const videoHeight = Math.min(Math.round((innerWidth * 16) / 9), maxVideoHeight);

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleSkip}
    >
      <View style={styles.root}>
        <Animated.View
          entering={reducedMotion ? undefined : FadeIn.duration(160)}
          style={[StyleSheet.absoluteFill, styles.backdrop]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('gacha.videoSkipBackdropA11y')}
            onPress={handleSkip}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <Animated.View
          entering={reducedMotion ? undefined : ZoomIn.duration(180)}
          accessibilityViewIsModal
          accessibilityLabel={t('gacha.videoModalA11y')}
          style={[
            styles.dialog,
            {
              width: dialogWidth,
              backgroundColor: palette.dialogBg,
              borderColor: palette.border,
            },
          ]}
        >
          <View
            style={[
              styles.videoFrame,
              {
                height: videoHeight,
                backgroundColor: palette.videoBg,
              },
            ]}
          >
            <VideoView
              player={player}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              nativeControls={false}
              allowsPictureInPicture={false}
              fullscreenOptions={FULLSCREEN_DISABLED_OPTIONS}
              playsInline
              surfaceType="textureView"
              useExoShutter={false}
              onFirstFrameRender={handleFirstFrameRender}
            />

            {isBuffering ? (
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.loadingOverlay]}>
                <ActivityIndicator size="large" color={palette.spinnerColor} />
              </View>
            ) : null}
          </View>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('gacha.videoSkipBtn')}
              onPress={handleSkip}
              style={({ pressed }) => [
                styles.skipButton,
                {
                  backgroundColor: palette.skipBg,
                  borderColor: palette.skipBorder,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.skipButtonText, { color: palette.textMain }]}>
                {t('gacha.videoSkipBtn')}
              </Text>
            </Pressable>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * Gacha presentation video modal reproducing Web `html/avatar.html` (`#gachaVideoModal`,
 * lines 148-157), `html/script/avatar/script.js` (`playGachaVideo`, lines 992-1092), and
 * `html/css/mypage/style.css` (lines 2208-2232, 2350-2374, 2481-2493).
 *
 * Mounts its `expo-video` player only while `presentation !== null` so no native video
 * resources or audio session are held when idle.
 */
export function GachaVideoModal({ presentation, onFinish }: GachaVideoModalProps) {
  if (!presentation) {
    return null;
  }

  return (
    <GachaVideoPlayerContent
      key={`${presentation.playId}-${presentation.videoUrl}`}
      presentation={presentation}
      onFinish={onFinish}
    />
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  backdrop: {
    backgroundColor: 'rgba(8, 21, 52, 0.55)',
  },
  dialog: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    gap: 14,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.28,
    shadowRadius: 40,
    elevation: 10,
  },
  videoFrame: {
    width: '100%',
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingOverlay: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  actions: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipButton: {
    minHeight: 38,
    paddingVertical: 6,
    paddingHorizontal: 24,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
