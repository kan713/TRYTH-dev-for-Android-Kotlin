import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { QuizResultView } from '@/components/quiz/QuizResultView';
import { Colors, Spacing } from '@/constants/theme';
import { useDebugState } from '@/hooks/use-debug';
import { MAP_QUERY_KEYS } from '@/hooks/use-map-spots';
import { getLocationPermissionInstructions } from '@/hooks/use-user-location';
import { useI18n } from '@/i18n';
import { isFootprintEnabled, recordVisitedCell } from '@/lib/footprints';
import { formatDistanceM } from '@/lib/geo';
import { queryClient } from '@/lib/query-client';
import {
  fetchSpotQuizzes,
  invalidateAfterItemUse,
  invalidateAfterQuizSubmit,
  resolveQuizBadgeInfo,
  submitQuizResult,
  consumeHintTicket,
  consumePeekTicket,
} from '@/lib/quiz-api';
import {
  acquireQuizStartCoords,
  parseFallbackCoords,
} from '@/lib/quiz-location';
import { playSound } from '@/lib/sound';
import { formatLocalDateKey } from '@/lib/steps';
import type { Coordinates, SpotApiItem } from '@/types/map';
import type {
  QuizAnswerRecord,
  QuizBadgeInfo,
  QuizMode,
  QuizQuestion,
  SaveQuizResultResponse,
} from '@/types/quiz';

type QuizPhase =
  | 'locating'
  | 'gate_blocked'
  | 'empty'
  | 'error'
  | 'playing'
  | 'submitting'
  | 'result';

interface GateBlockedState {
  message: string;
  detail: string | null;
  loggedIn: boolean;
  peekTicketCount: number;
  isLocationError: boolean;
  permissionDenied: boolean;
  canAskAgain: boolean;
}

interface SubmitResultState {
  ok: boolean;
  status: number;
  data: SaveQuizResultResponse | null;
}

/**
 * Check-in gate & quiz gameplay screen reproducing Web `html/quiz.html` and
 * `html/script/quiz/quiz.js` (lines 1-732):
 * - Fresh GPS check at quiz start (`expo-location`) -> `GET /api/get_quizzes.php`
 * - Server-authoritative `mode` (`challenge` | `peek` | 403 gate with `peek_ticket` option)
 * - 60-minute snapshot window preserved by calling `get_quizzes.php` once at start
 * - One-by-one 4-choice questions with NO correctness revealed during answering
 * - Server-decided & persisted hint elimination (`POST /api/items/use.php` `hint_ticket`)
 * - Batch submit (`POST /api/save_quiz_result.php`) -> per-question review, XP/rewards,
 *   and Reanimated badge acquisition animation when cleared
 * - Cache invalidation so returning to the map reflects acquired badges & progress
 */
export default function QuizScreen() {
  const isDark = useColorScheme() === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { lang, t } = useI18n();

  // Staging debug mock location (query disabled in store builds => always null there).
  const { data: debugState } = useDebugState();
  const mockLat =
    debugState && debugState.registered && debugState.on && debugState.mock_location
      ? debugState.mock_location.lat
      : null;
  const mockLng =
    debugState && debugState.registered && debugState.on && debugState.mock_location
      ? debugState.mock_location.lng
      : null;
  const mockCoordsRef = useRef<Coordinates | null>(null);
  useEffect(() => {
    mockCoordsRef.current =
      mockLat !== null && mockLng !== null && Number.isFinite(mockLat) && Number.isFinite(mockLng)
        ? { lat: mockLat, lng: mockLng }
        : null;
  }, [mockLat, mockLng]);

  const params = useLocalSearchParams<{
    spot_id?: string;
    name?: string;
    lat?: string;
    lng?: string;
  }>();

  const spotId = Number(params.spot_id);
  const paramSpotName = typeof params.name === 'string' ? params.name : '';
  const fallbackLat = typeof params.lat === 'string' ? params.lat : undefined;
  const fallbackLng = typeof params.lng === 'string' ? params.lng : undefined;

  const [phase, setPhase] = useState<QuizPhase>('locating');
  const [spotTitle, setSpotTitle] = useState<string>(paramSpotName || t('common.loading'));
  const [quizMode, setQuizMode] = useState<QuizMode>('challenge');
  const [quizzes, setQuizzes] = useState<QuizQuestion[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [answerRecords, setAnswerRecords] = useState<QuizAnswerRecord[]>([]);
  const [hintTicketCount, setHintTicketCount] = useState<number | null>(null);
  const [isUsingHint, setIsUsingHint] = useState<boolean>(false);
  const [isUsingPeek, setIsUsingPeek] = useState<boolean>(false);
  const [gateBlocked, setGateBlocked] = useState<GateBlockedState | null>(null);
  const [badgeInfo, setBadgeInfo] = useState<QuizBadgeInfo | null>(null);
  const [submitResult, setSubmitResult] = useState<SubmitResultState>({
    ok: false,
    status: 0,
    data: null,
  });
  const [isRetryingSubmit, setIsRetryingSubmit] = useState<boolean>(false);

  const verifiedCoordsRef = useRef<Coordinates | null>(null);
  const isSubmittingRef = useRef<boolean>(false);
  const hasSubmittedSuccessRef = useRef<boolean>(false);
  const isMountedRef = useRef<boolean>(true);
  const abortControllerRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const navigateBackToMap = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  }, []);

  const [leaveConfirmed, setLeaveConfirmed] = useState(false);
  const allowLeaveRef = useRef<boolean>(false);
  const interruptAlertOpenRef = useRef(false);

  const confirmInterrupt = useCallback(
    (proceed: () => void) => {
      if (interruptAlertOpenRef.current || allowLeaveRef.current) return;
      interruptAlertOpenRef.current = true;
      Alert.alert(t('quiz.interruptConfirmTitle'), t('quiz.interruptConfirmMessage'), [
        {
          text: t('common.cancel'),
          style: 'cancel',
          onPress: () => {
            interruptAlertOpenRef.current = false;
          },
        },
        {
          text: t('quiz.interruptConfirmAction'),
          onPress: () => {
            interruptAlertOpenRef.current = false;
            allowLeaveRef.current = true;
            setLeaveConfirmed(true);
            proceed();
          },
        },
      ]);
    },
    [t]
  );

  const disablePrevention = usePreventRemove(
    phase === 'playing' && !leaveConfirmed,
    ({ repeat }) => confirmInterrupt(repeat)
  );

  const interruptQuiz = () => {
    confirmInterrupt(() => {
      disablePrevention();
      navigateBackToMap();
    });
  };

  const loadQuizzesAndStart = useCallback(
    async (
      coords: Coordinates | null,
      badgePromise: Promise<QuizBadgeInfo | null>,
      signal?: AbortSignal
    ) => {
      const apiResult = await fetchSpotQuizzes(spotId, coords, signal);
      if (signal?.aborted) return;

      if (apiResult.kind === 'forbidden') {
        const errData = apiResult.data;
        const msg =
          typeof errData?.message === 'string' && errData.message.trim().length > 0
            ? errData.message.trim()
            : t('quiz.outOfRangeDefault');

        let detail: string | null = null;
        if (
          typeof errData?.distance_m === 'number' &&
          Number.isFinite(errData.distance_m) &&
          typeof errData?.effective_radius_m === 'number' &&
          Number.isFinite(errData.effective_radius_m)
        ) {
          detail = t('quiz.gateDistanceDetail', {
            distance: formatDistanceM(errData.distance_m),
            radius: errData.effective_radius_m,
          });
        }

        setSpotTitle((prev) =>
          prev === t('common.loading')
            ? paramSpotName || t('quiz.spotIdFallback', { id: spotId })
            : prev
        );
        setGateBlocked({
          message: msg,
          detail,
          loggedIn: Boolean(errData?.logged_in),
          peekTicketCount: Math.max(0, Number(errData?.peek_ticket_count || 0)),
          isLocationError: errData?.error === 'location_required',
          permissionDenied: false,
          canAskAgain: true,
        });
        setPhase('gate_blocked');
        return;
      }

      const resolvedBadge = await badgePromise;
      if (signal?.aborted) return;
      setBadgeInfo(resolvedBadge);

      if (apiResult.kind === 'ok' && apiResult.mode === 'challenge') {
        void (async () => {
          try {
            const cachedSpots = queryClient.getQueryData<SpotApiItem[]>(MAP_QUERY_KEYS.spots);
            const spot = cachedSpots?.find((item) => Number(item.spot_id) === Number(spotId));
            if (
              spot &&
              spot.latitude !== null &&
              spot.latitude !== undefined &&
              spot.longitude !== null &&
              spot.longitude !== undefined
            ) {
              const spotLat = Number(spot.latitude);
              const spotLng = Number(spot.longitude);
              if (Number.isFinite(spotLat) && Number.isFinite(spotLng)) {
                if (await isFootprintEnabled()) {
                  await recordVisitedCell(spotLat, spotLng, formatLocalDateKey(new Date()));
                }
              }
            }
          } catch {
            // Never block, delay, or alter the quiz flow on footprint errors.
          }
        })();
      }

      if (apiResult.kind === 'ok' && apiResult.quizzes.length > 0) {
        const canonicalName =
          apiResult.quizzes[0].spotName ||
          paramSpotName ||
          resolvedBadge?.name ||
          t('quiz.spotIdFallback', { id: spotId });

        setSpotTitle(canonicalName);
        setQuizMode(apiResult.mode);
        setQuizzes(apiResult.quizzes);
        setHintTicketCount(apiResult.hintTicketCount);
        setCurrentIndex(0);
        setSelectedChoice(null);
        setAnswerRecords([]);
        setGateBlocked(null);
        hasSubmittedSuccessRef.current = false;
        setIsRetryingSubmit(false);
        setPhase('playing');
        return;
      }

      if (apiResult.kind === 'ok') {
        setSpotTitle(paramSpotName || resolvedBadge?.name || t('quiz.spotIdFallback', { id: spotId }));
        setPhase('empty');
        return;
      }

      setSpotTitle(t('quiz.loadErrorTitle'));
      setPhase('error');
    },
    [paramSpotName, spotId, t]
  );

  const initQuizSession = useCallback(async () => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setPhase('locating');
    setGateBlocked(null);
    setSpotTitle(paramSpotName || t('common.loading'));
    setSelectedChoice(null);
    setAnswerRecords([]);
    hasSubmittedSuccessRef.current = false;
    setIsRetryingSubmit(false);

    const badgePromise = resolveQuizBadgeInfo(spotId, controller.signal);

    // Match Web quiz.js `initQuizPage` (lines 296-317):
    // Acquire fresh GPS via expo-location (fallback to route lat/lng only if fresh fails).
    const fallbackCoords = parseFallbackCoords(fallbackLat, fallbackLng);
    const locResult = await acquireQuizStartCoords(fallbackCoords, mockCoordsRef.current);
    if (controller.signal.aborted) return;

    if (!locResult.coords) {
      setSpotTitle(paramSpotName || t('quiz.spotIdFallback', { id: spotId }));
      setGateBlocked({
        message: t('quiz.locationRequired'),
        detail: null,
        loggedIn: false,
        peekTicketCount: 0,
        isLocationError: true,
        permissionDenied: locResult.permissionDenied,
        canAskAgain: locResult.canAskAgain,
      });
      setPhase('gate_blocked');
      return;
    }

    verifiedCoordsRef.current = locResult.coords;

    try {
      await loadQuizzesAndStart(locResult.coords, badgePromise, controller.signal);
    } catch {
      if (controller.signal.aborted) return;
      setSpotTitle(t('quiz.loadErrorTitle'));
      setPhase('error');
    }
  }, [fallbackLat, fallbackLng, loadQuizzesAndStart, paramSpotName, spotId, t]);

  useEffect(() => {
    if (!Number.isFinite(spotId) || spotId <= 0) {
      Alert.alert(t('common.error'), t('quiz.missingSpotError'), [
        { text: t('common.ok'), onPress: navigateBackToMap },
      ]);
      return;
    }

    // Quiz session init fetches from the server and stores the result in state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void initQuizSession();

    return () => {
      abortControllerRef.current?.abort();
    };
  }, [initQuizSession, navigateBackToMap, spotId, t]);

  const handleUsePeekOnGate = async () => {
    if (isUsingPeek) return;
    setIsUsingPeek(true);
    try {
      const outcome = await consumePeekTicket(spotId);
      if (!outcome.ok || !outcome.data || outcome.data.status !== 'success') {
        playSound('error');
        Alert.alert(
          t('common.error'),
          outcome.data?.message || t('quiz.peekTicketFailed')
        );
        return;
      }

      playSound('success');
      void invalidateAfterItemUse();

      const controller = new AbortController();
      abortControllerRef.current = controller;
      setPhase('locating');
      const badgePromise = resolveQuizBadgeInfo(spotId, controller.signal);
      await loadQuizzesAndStart(
        verifiedCoordsRef.current,
        badgePromise,
        controller.signal
      );
    } catch {
      playSound('error');
      Alert.alert(t('common.error'), t('quiz.peekTicketFailed'));
    } finally {
      setIsUsingPeek(false);
    }
  };

  const handleUseHint = async () => {
    const q = quizzes[currentIndex];
    if (!q || selectedChoice !== null || isUsingHint || q.hintUsed) {
      return;
    }

    setIsUsingHint(true);
    try {
      const outcome = await consumeHintTicket(q.id, verifiedCoordsRef.current);
      const data = outcome.data;

      if (!outcome.ok || !data || data.status !== 'success') {
        // If server returned 409 because a hint was already persisted for this quiz,
        // still apply the server's eliminated_choice so UI stays authoritative.
        if (
          outcome.status === 409 &&
          typeof data?.eliminated_choice === 'number' &&
          data.eliminated_choice >= 1 &&
          data.eliminated_choice <= 4
        ) {
          const alreadyEliminated = data.eliminated_choice;
          setQuizzes((prev) =>
            prev.map((item, index) =>
              index === currentIndex
                ? {
                    ...item,
                    hintUsed: true,
                    hintEliminatedChoice: alreadyEliminated,
                  }
                : item
            )
          );
        }
        playSound('error');
        Alert.alert(
          t('quiz.hintTitle'),
          data?.message || t('quiz.hintFailed')
        );
        return;
      }

      const eliminatedChoice = Number(data.eliminated_choice);
      if (
        !Number.isFinite(eliminatedChoice) ||
        eliminatedChoice < 1 ||
        eliminatedChoice > 4
      ) {
        playSound('error');
        Alert.alert(t('quiz.hintTitle'), t('quiz.hintFailed'));
        return;
      }

      setQuizzes((prev) =>
        prev.map((item, index) =>
          index === currentIndex
            ? {
                ...item,
                hintUsed: true,
                hintEliminatedChoice: eliminatedChoice,
              }
            : item
        )
      );

      if (typeof data.remaining === 'number' && Number.isFinite(data.remaining)) {
        setHintTicketCount(Math.max(0, data.remaining));
      } else {
        setHintTicketCount((prev) => (prev !== null ? Math.max(0, prev - 1) : prev));
      }

      playSound('success');
      void invalidateAfterItemUse();
    } catch {
      playSound('error');
      Alert.alert(t('quiz.hintTitle'), t('quiz.hintFailed'));
    } finally {
      setIsUsingHint(false);
    }
  };

  const handleSelectChoice = (choiceNum: number) => {
    if (selectedChoice !== null) return;
    const q = quizzes[currentIndex];
    if (!q) return;

    // Prevent tapping a server-eliminated choice.
    if (
      quizMode === 'challenge' &&
      hintTicketCount !== null &&
      q.hintUsed &&
      q.hintEliminatedChoice === choiceNum
    ) {
      return;
    }

    playSound('select');
    setSelectedChoice(choiceNum);

    // Record selection only; NO correctness feedback during answering (matches quiz.js:483-501).
    const nextRecord: QuizAnswerRecord = {
      quiz_id: q.id,
      question_order: q.questionOrder || currentIndex + 1,
      selected_choice: choiceNum,
    };
    setAnswerRecords((prev) => [...prev, nextRecord]);
  };

  const executeQuizSubmit = useCallback(
    async (
      recordsToSubmit: QuizAnswerRecord[],
      totalCount: number,
      options?: { isRetry?: boolean }
    ) => {
      if (isSubmittingRef.current || hasSubmittedSuccessRef.current) return;
      isSubmittingRef.current = true;

      const isRetry = options?.isRetry === true;
      if (isRetry) {
        setIsRetryingSubmit(true);
      } else {
        setPhase('submitting');
      }

      try {
        const coords = verifiedCoordsRef.current;
        const outcome = await submitQuizResult({
          spot_id: spotId,
          total_questions: totalCount,
          answers: recordsToSubmit,
          ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        });

        if (outcome.ok) {
          hasSubmittedSuccessRef.current = true;
        }

        if (isMountedRef.current) {
          setSubmitResult(outcome);
          setIsRetryingSubmit(false);
          setPhase('result');
          scrollRef.current?.scrollTo({ y: 0, animated: true });

          if (!outcome.ok) {
            playSound('error');
          } else {
            const serverCleared = outcome.data?.is_cleared === true;
            if (serverCleared) {
              playSound('badge');
            } else {
              playSound('fail');
            }
            if (outcome.data?.level_up === true) {
              playSound('levelUp', { delayMs: serverCleared ? 1950 : 600 });
            }
          }
        }

        if (outcome.ok && outcome.data?.status === 'success') {
          await invalidateAfterQuizSubmit(spotId, {
            isCleared: outcome.data.is_cleared === true,
          });
        }
      } finally {
        isSubmittingRef.current = false;
        if (isMountedRef.current) {
          setIsRetryingSubmit(false);
        }
      }
    },
    [spotId]
  );

  const handleNextPress = () => {
    if (selectedChoice === null) return;

    const nextIdx = currentIndex + 1;
    if (nextIdx < quizzes.length) {
      setCurrentIndex(nextIdx);
      setSelectedChoice(null);
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

    // Finished all questions
    if (quizMode === 'peek') {
      // Peek mode never submits to save_quiz_result.php (matches quiz.js:679-686).
      setPhase('result');
      scrollRef.current?.scrollTo({ y: 0, animated: true });
      playSound('success');
      return;
    }

    void executeQuizSubmit(answerRecords, quizzes.length);
  };

  const handleOpenSettings = async () => {
    try {
      await Linking.openSettings();
    } catch {
      // Ignore if platform cannot open settings.
    }
  };

  const progressText =
    phase === 'playing' && quizzes.length > 0
      ? t('quiz.progress', { current: currentIndex + 1, total: quizzes.length })
      : phase === 'submitting' || phase === 'result'
        ? t('quiz.progressComplete')
        : '';

  const currentQuestion = phase === 'playing' ? quizzes[currentIndex] : null;
  const showPeekBanner = phase === 'playing' && quizMode === 'peek';

  const pageBackground = isDark ? colors.background : '#E8F8ED';
  const cardBackground = isDark ? colors.backgroundElement : '#FFFFFF';
  const accentGreen = isDark ? '#4ADE80' : '#0B6647';

  return (
    <ScrollView
      ref={scrollRef}
      style={[styles.screen, { backgroundColor: pageBackground }]}
      contentContainerStyle={styles.scrollContent}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
    >
      <View
        style={[
          styles.card,
          {
            backgroundColor: cardBackground,
            borderColor: isDark ? colors.border : '#CCE8D4',
          },
        ]}
      >
        {/* Spot header & progress (matches quiz.html:23-26) */}
        <View style={[styles.spotHeader, { borderBottomColor: accentGreen }]}>
          <Text style={[styles.spotTitle, { color: accentGreen }]} numberOfLines={2}>
            {spotTitle}
          </Text>
          {progressText ? (
            <Text style={[styles.progressText, { color: colors.textSecondary }]}>
              {progressText}
            </Text>
          ) : null}
          {phase === 'playing' ? (
            <Pressable
              accessibilityRole="button"
              onPress={interruptQuiz}
              style={({ pressed }) => [
                styles.interruptButton,
                {
                  borderColor: accentGreen,
                  backgroundColor: isDark ? 'transparent' : pressed ? '#E6F4EE' : '#FFFFFF',
                  opacity: isDark && pressed ? 0.7 : 1,
                },
              ]}
            >
              <Text style={[styles.interruptLabel, { color: accentGreen }]} numberOfLines={1}>
                {t('quiz.interruptButton')}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {/* Peek mode warning banner (matches quiz.html:28) */}
        {showPeekBanner ? (
          <View
            style={[
              styles.peekBanner,
              {
                backgroundColor: isDark ? '#451A03' : '#FFFBEB',
                borderColor: isDark ? '#B45309' : '#FCD34D',
              },
            ]}
          >
            <Text style={[styles.peekBannerText, { color: isDark ? '#FDE68A' : '#92400E' }]}>
              {t('quiz.peekBanner')}
            </Text>
          </View>
        ) : null}

        {/* Locating / loading */}
        {phase === 'locating' ? (
          <View style={styles.centerBlock}>
            <ActivityIndicator size="large" color={accentGreen} />
            <Text style={[styles.statusMessage, { color: colors.text }]}>
              {t('quiz.checkingLocation')}
            </Text>
          </View>
        ) : null}

        {/* Gate blocked (location unavailable or server 403 out_of_range / location_required) */}
        {phase === 'gate_blocked' && gateBlocked ? (
          <View style={styles.stateBlock}>
            <Text style={[styles.questionText, { color: colors.text }]}>
              {gateBlocked.message}
            </Text>
            {gateBlocked.detail ? (
              <Text style={[styles.detailText, { color: colors.textSecondary }]}>
                {gateBlocked.detail}
              </Text>
            ) : null}

            {gateBlocked.permissionDenied ? (
              <View
                style={[
                  styles.guideBox,
                  {
                    backgroundColor: isDark ? colors.background : '#F8FAFC',
                    borderColor: colors.border,
                  },
                ]}
              >
                <Text style={[styles.guideText, { color: colors.text }]}>
                  {t('location.instructionsPrefix', {
                    steps: getLocationPermissionInstructions(lang),
                  })}
                </Text>
              </View>
            ) : null}

            <View style={styles.actionStack}>
              {gateBlocked.loggedIn && gateBlocked.peekTicketCount >= 1 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: isUsingPeek, busy: isUsingPeek }}
                  disabled={isUsingPeek}
                  onPress={() => void handleUsePeekOnGate()}
                  style={({ pressed }) => [
                    styles.peekUseButton,
                    isUsingPeek && styles.disabledButton,
                    pressed && !isUsingPeek && styles.pressed,
                  ]}
                >
                  {isUsingPeek ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.actionButtonText}>
                      {t('quiz.peekTicketUseBtn', { count: gateBlocked.peekTicketCount })}
                    </Text>
                  )}
                </Pressable>
              ) : null}

              {gateBlocked.isLocationError && gateBlocked.permissionDenied && !gateBlocked.canAskAgain ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handleOpenSettings()}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    { borderColor: colors.border, backgroundColor: colors.background },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.secondaryButtonText, { color: colors.text }]}>
                    {t('common.openSettings')}
                  </Text>
                </Pressable>
              ) : null}

              {gateBlocked.isLocationError ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void initQuizSession()}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    { borderColor: colors.border, backgroundColor: colors.background },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.secondaryButtonText, { color: colors.text }]}>
                    {t('common.reload')}
                  </Text>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                onPress={navigateBackToMap}
                style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
              >
                <Text style={styles.actionButtonText}>{t('quiz.backToMap')}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Empty quiz set */}
        {phase === 'empty' ? (
          <View style={styles.stateBlock}>
            <Text style={[styles.questionText, { color: colors.text }]}>
              {t('quiz.emptyMessage')}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={navigateBackToMap}
              style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
            >
              <Text style={styles.actionButtonText}>{t('quiz.backToMap')}</Text>
            </Pressable>
          </View>
        ) : null}

        {/* Load error */}
        {phase === 'error' ? (
          <View style={styles.stateBlock}>
            <Text style={[styles.questionText, { color: colors.text }]}>
              {t('quiz.loadErrorBody')}
            </Text>
            <View style={styles.actionStack}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void initQuizSession()}
                style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
              >
                <Text style={styles.actionButtonText}>{t('common.reload')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={navigateBackToMap}
                style={({ pressed }) => [
                  styles.secondaryButton,
                  { borderColor: colors.border, backgroundColor: colors.background },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.secondaryButtonText, { color: colors.text }]}>
                  {t('quiz.backToMap')}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* Active question view (matches quiz.html:30-40 & quiz.js:429-502) */}
        {phase === 'playing' && currentQuestion ? (
          <Animated.View
            key={`question-${currentQuestion.id}-${currentIndex}`}
            entering={FadeIn.duration(180)}
            style={styles.questionSection}
          >
            <Text style={[styles.questionText, { color: colors.text }]}>
              {currentQuestion.questionText}
            </Text>

            <View style={styles.choicesBox}>
              {currentQuestion.choices.map((choiceText, idx) => {
                const choiceNum = idx + 1;
                const isEliminated =
                  quizMode === 'challenge' &&
                  hintTicketCount !== null &&
                  currentQuestion.hintUsed &&
                  currentQuestion.hintEliminatedChoice === choiceNum;
                const isSelected = selectedChoice === choiceNum;
                const isDisabled = selectedChoice !== null || isEliminated;

                const choiceBg = isSelected
                  ? isDark
                    ? '#0C4A6E'
                    : '#E0F2FE'
                  : isEliminated
                    ? isDark
                      ? '#1E293B'
                      : '#F1F5F9'
                    : isDark
                      ? '#0F172A'
                      : '#F9FBF9';
                const choiceBorder = isSelected
                  ? '#0284C7'
                  : isDark
                    ? '#475569'
                    : '#CBD5E1';
                const choiceTextColor = isEliminated
                  ? isDark
                    ? '#64748B'
                    : '#64748B'
                  : colors.text;

                return (
                  <Pressable
                    key={choiceNum}
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: isDisabled,
                      selected: isSelected,
                    }}
                    disabled={isDisabled}
                    onPress={() => handleSelectChoice(choiceNum)}
                    style={({ pressed }) => [
                      styles.choiceButton,
                      {
                        backgroundColor: choiceBg,
                        borderColor: choiceBorder,
                      },
                      isEliminated && styles.choiceEliminated,
                      pressed && !isDisabled && styles.choicePressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.choiceButtonText,
                        { color: choiceTextColor },
                        isEliminated && styles.choiceEliminatedText,
                      ]}
                    >
                      {choiceNum}. {choiceText}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Hint ticket area: challenge mode only (matches quiz.js:345-427) */}
            {quizMode === 'challenge' && hintTicketCount !== null ? (
              <View style={styles.hintArea}>
                {currentQuestion.hintUsed ? (
                  <Text style={[styles.hintStatus, { color: colors.textSecondary }]}>
                    {t('quiz.hintUsed')}
                  </Text>
                ) : hintTicketCount > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: selectedChoice !== null || isUsingHint,
                      busy: isUsingHint,
                    }}
                    disabled={selectedChoice !== null || isUsingHint}
                    onPress={() => void handleUseHint()}
                    style={({ pressed }) => [
                      styles.hintButton,
                      {
                        backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
                        borderColor: isDark ? '#64748B' : '#94A3B8',
                      },
                      (selectedChoice !== null || isUsingHint) && styles.disabledButton,
                      pressed && selectedChoice === null && !isUsingHint && styles.pressed,
                    ]}
                  >
                    {isUsingHint ? (
                      <ActivityIndicator size="small" color={colors.text} />
                    ) : (
                      <Text
                        style={[
                          styles.hintButtonText,
                          { color: isDark ? '#E2E8F0' : '#334155' },
                        ]}
                      >
                        {t('quiz.hintUseBtn', { count: hintTicketCount })}
                      </Text>
                    )}
                  </Pressable>
                ) : (
                  <Text style={[styles.hintStatus, { color: colors.textSecondary }]}>
                    {t('quiz.hintNone')}
                  </Text>
                )}
              </View>
            ) : null}

            {/* Next-question box (matches #feedback-box in quiz.html:35-39 & quiz.js:490-502) */}
            {selectedChoice !== null ? (
              <Animated.View
                entering={FadeIn.duration(160)}
                style={[
                  styles.nextBox,
                  { backgroundColor: isDark ? '#0F172A' : '#F1F5F9' },
                ]}
              >
                <Pressable
                  accessibilityRole="button"
                  onPress={handleNextPress}
                  style={({ pressed }) => [styles.actionButton, pressed && styles.pressed]}
                >
                  <Text style={styles.actionButtonText}>
                    {currentIndex + 1 < quizzes.length
                      ? t('quiz.nextQuestion')
                      : t('quiz.viewResults')}
                  </Text>
                </Pressable>
              </Animated.View>
            ) : null}
          </Animated.View>
        ) : null}

        {/* Submitting answers */}
        {phase === 'submitting' ? (
          <View style={styles.centerBlock}>
            <Text style={[styles.submittingHeading, { color: colors.text }]}>
              {t('quiz.finishedHeading')}
            </Text>
            <ActivityIndicator size="large" color={accentGreen} />
            <Text style={[styles.submittingText, { color: isDark ? '#FDBA74' : '#E65100' }]}>
              {t('quiz.grading')}
            </Text>
          </View>
        ) : null}

        {/* Final result screen */}
        {phase === 'result' ? (
          <QuizResultView
            mode={quizMode}
            spotTitle={spotTitle}
            quizzes={quizzes}
            answerRecords={answerRecords}
            submitOk={submitResult.ok}
            submitStatus={submitResult.status}
            submitData={submitResult.data}
            isRetryingSubmit={isRetryingSubmit}
            badgeInfo={badgeInfo}
            onRetrySubmit={
              quizMode === 'challenge'
                ? () =>
                    void executeQuizSubmit(answerRecords, quizzes.length, {
                      isRetry: true,
                    })
                : undefined
            }
            onReturnToMap={navigateBackToMap}
          />
        ) : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 14,
    paddingVertical: 18,
    paddingBottom: 40,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 600,
    borderRadius: 14,
    borderWidth: 1,
    paddingVertical: 20,
    paddingHorizontal: 18,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
  spotHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: 2,
    paddingBottom: 10,
    marginBottom: 16,
  },
  spotTitle: {
    flex: 1,
    fontSize: 19,
    fontWeight: '700',
    lineHeight: 25,
  },
  progressText: {
    fontSize: 14,
    fontWeight: '700',
  },
  peekBanner: {
    marginBottom: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
  },
  peekBannerText: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 20,
  },
  centerBlock: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    gap: 14,
  },
  statusMessage: {
    fontSize: 16,
    fontWeight: '600',
  },
  submittingHeading: {
    fontSize: 20,
    fontWeight: '700',
  },
  submittingText: {
    fontSize: 20,
    fontWeight: '700',
  },
  stateBlock: {
    gap: 14,
  },
  detailText: {
    fontSize: 13,
    fontWeight: '600',
  },
  guideBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  guideText: {
    fontSize: 13,
    lineHeight: 19,
  },
  actionStack: {
    gap: 10,
    marginTop: 4,
  },
  questionSection: {
    gap: 0,
  },
  questionText: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 26,
    marginBottom: 16,
  },
  choicesBox: {
    gap: 10,
  },
  choiceButton: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderWidth: 2,
    borderRadius: 10,
  },
  choiceButtonText: {
    fontSize: 15,
    fontWeight: '500',
    lineHeight: 22,
  },
  choicePressed: {
    opacity: 0.85,
  },
  choiceEliminated: {
    opacity: 0.45,
  },
  choiceEliminatedText: {
    textDecorationLine: 'line-through',
  },
  hintArea: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  hintButton: {
    minHeight: 38,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  hintStatus: {
    fontSize: 13,
    fontWeight: '600',
  },
  nextBox: {
    marginTop: 20,
    padding: 14,
    borderRadius: 10,
  },
  actionButton: {
    minHeight: 46,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#0B6647',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  peekUseButton: {
    minHeight: 46,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#0284C7',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    minHeight: 44,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  secondaryButtonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.85,
  },
  interruptButton: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderWidth: 2,
    borderRadius: 6,
  },
  interruptLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
});
