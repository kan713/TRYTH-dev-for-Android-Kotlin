import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { BadgeAcquireAnimation } from '@/components/quiz/BadgeAcquireAnimation';
import { Colors, Spacing } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { classifyQuizSaveFailure } from '@/lib/quiz-api';
import type {
  QuizAnswerRecord,
  QuizBadgeInfo,
  QuizMode,
  QuizQuestion,
  SaveQuizResultResponse,
} from '@/types/quiz';

export interface QuizResultViewProps {
  mode: QuizMode;
  spotTitle: string;
  quizzes: QuizQuestion[];
  answerRecords: QuizAnswerRecord[];
  submitOk: boolean;
  submitStatus: number;
  submitData: SaveQuizResultResponse | null;
  isRetryingSubmit?: boolean;
  badgeInfo: QuizBadgeInfo | null;
  onRetrySubmit?: () => void;
  onReturnToMap: () => void;
}

/**
 * Post-submission quiz result & per-question review view matching Web quiz.js
 * (`renderServerQuizResults`, lines 607-722) plus server-returned XP/coin/level rewards.
 */
export function QuizResultView({
  mode,
  spotTitle,
  quizzes,
  answerRecords,
  submitOk,
  submitStatus,
  submitData,
  isRetryingSubmit = false,
  badgeInfo,
  onRetrySubmit,
  onReturnToMap,
}: QuizResultViewProps) {
  const isDark = useColorScheme() === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { t } = useI18n();

  // Peek mode completion (matches quiz.js:679-686 — never calls save_quiz_result.php)
  if (mode === 'peek') {
    return (
      <View style={styles.container}>
        <Text style={[styles.heading, { color: colors.text }]}>
          {t('quiz.finishedHeading')}
        </Text>
        <Text style={[styles.scoreText, { color: isDark ? '#FDBA74' : '#E65100' }]}>
          {t('quiz.peekFinishedScore')}
        </Text>
        <View
          style={[
            styles.infoBox,
            {
              backgroundColor: isDark ? '#451A03' : '#FFFBEB',
              borderColor: isDark ? '#B45309' : '#FCD34D',
            },
          ]}
        >
          <Text style={[styles.infoBoxText, { color: isDark ? '#FDE68A' : '#92400E' }]}>
            {t('quiz.peekFinishedNote')}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={onReturnToMap}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>{t('quiz.backToMap')}</Text>
        </Pressable>
      </View>
    );
  }

  // Challenge submit error (matches quiz.js `describeSaveFailure` / `showSaveFailure`, PR #333)
  if (!submitOk) {
    const failure = classifyQuizSaveFailure(submitStatus, submitData);
    let errorMessage: string;
    switch (failure.category) {
      case 'network':
        errorMessage = t('quiz.saveFailedNetwork');
        break;
      case 'forbidden':
        errorMessage = t('quiz.submitOutOfRange');
        break;
      case 'bad_request':
        errorMessage = t('quiz.saveFailedBadRequest');
        break;
      case 'server':
        errorMessage = failure.serverMessage
          ? t('quiz.saveFailedServerWithDetail', { message: failure.serverMessage })
          : t('quiz.saveFailedServer');
        break;
      case 'other':
        errorMessage = failure.serverMessage
          ? t('quiz.submitErrorWithDetail', { message: failure.serverMessage })
          : t('quiz.submitError');
        break;
    }

    return (
      <View style={styles.container}>
        <Text style={[styles.heading, { color: colors.text }]}>
          {t('quiz.finishedHeading')}
        </Text>
        <Text style={[styles.failureTitle, { color: isDark ? '#FDBA74' : '#E65100' }]}>
          {isRetryingSubmit ? t('quiz.retryingSubmit') : t('quiz.saveFailedTitle')}
        </Text>
        <View
          accessibilityRole="alert"
          style={[
            styles.infoBox,
            {
              backgroundColor: colors.errorBackground,
              borderColor: colors.errorBorder,
            },
          ]}
        >
          <Text style={[styles.infoBoxText, { color: colors.error }]}>{errorMessage}</Text>
        </View>
        {onRetrySubmit ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{
              disabled: isRetryingSubmit,
              busy: isRetryingSubmit,
            }}
            disabled={isRetryingSubmit}
            onPress={onRetrySubmit}
            style={({ pressed }) => [
              styles.primaryButton,
              isRetryingSubmit && styles.disabledButton,
              pressed && !isRetryingSubmit && styles.pressed,
            ]}
          >
            {isRetryingSubmit ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>{t('quiz.retrySubmit')}</Text>
            )}
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={onReturnToMap}
          style={({ pressed }) => [
            styles.secondaryButton,
            {
              borderColor: colors.border,
              backgroundColor: colors.backgroundElement,
            },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.secondaryButtonText, { color: colors.text }]}>
            {t('quiz.backToMap')}
          </Text>
        </Pressable>
      </View>
    );
  }

  const serverResults = Array.isArray(submitData?.results) ? submitData.results : [];
  const correctCount = serverResults.filter((r) => r.is_correct === true).length;
  const serverCleared = Boolean(submitData?.is_cleared === true);

  const xpGained =
    typeof submitData?.xp_gained === 'number' && Number.isFinite(submitData.xp_gained)
      ? submitData.xp_gained
      : null;
  const firstClearBonus = submitData?.rewards?.first_clear_bonus_coins ?? 0;
  const rewardCoins =
    typeof submitData?.rewards?.coins === 'number' && Number.isFinite(submitData.rewards.coins)
      ? submitData.rewards.coins
      : 0;
  const rewardItems = Array.isArray(submitData?.rewards?.items) ? submitData.rewards.items : [];
  const newlyUnlocked = Array.isArray(submitData?.newly_unlocked)
    ? submitData.newly_unlocked
    : [];
  const levelUp = Boolean(submitData?.level_up);
  const finalLevel =
    typeof submitData?.level === 'number' && Number.isFinite(submitData.level)
      ? submitData.level
      : null;

  const showRewardCard =
    submitData?.status === 'success' &&
    (xpGained !== null || rewardCoins > 0 || levelUp || rewardItems.length > 0 || newlyUnlocked.length > 0);

  return (
    <View style={styles.container}>
      <Text style={[styles.heading, { color: colors.text }]}>
        {t('quiz.finishedHeading')}
      </Text>
      <Text style={[styles.scoreText, { color: isDark ? '#FDBA74' : '#E65100' }]}>
        {t('quiz.scoreSummary', { total: quizzes.length, correct: correctCount })}
      </Text>

      {/* XP, coins, and level-up rewards returned by save_quiz_result.php */}
      {showRewardCard ? (
        <View
          style={[
            styles.rewardCard,
            {
              backgroundColor: isDark ? '#0F291E' : '#F0FDF4',
              borderColor: isDark ? '#166534' : '#BBF7D0',
            },
          ]}
        >
          <View style={styles.rewardRow}>
            {xpGained !== null ? (
              <View
                style={[
                  styles.rewardPill,
                  { backgroundColor: isDark ? '#14532D' : '#DCFCE7' },
                ]}
              >
                <Text style={[styles.rewardPillText, { color: isDark ? '#86EFAC' : '#15803D' }]}>
                  +{xpGained} XP
                </Text>
              </View>
            ) : null}
            {rewardCoins > 0 ? (
              <View
                style={[
                  styles.rewardPill,
                  { backgroundColor: isDark ? '#422006' : '#FEF9C3' },
                ]}
              >
                <Text style={[styles.rewardPillText, { color: isDark ? '#FDE047' : '#A16207' }]}>
                  {t('quiz.rewardCoins', { coins: rewardCoins })}
                </Text>
              </View>
            ) : null}
            {levelUp && finalLevel !== null ? (
              <View
                style={[
                  styles.rewardPill,
                  { backgroundColor: isDark ? '#1E3A8A' : '#DBEAFE' },
                ]}
              >
                <Text style={[styles.rewardPillText, { color: isDark ? '#93C5FD' : '#1D4ED8' }]}>
                  LEVEL UP! Lv.{finalLevel}
                </Text>
              </View>
            ) : null}
          </View>

          {firstClearBonus > 0 ? (
            <Text style={[styles.rewardNote, { color: colors.textSecondary }]}>
              {t('quiz.firstClearBonus', { coins: firstClearBonus })}
            </Text>
          ) : null}

          {xpGained === 0 && correctCount > 0 ? (
            <Text style={[styles.rewardNote, { color: colors.textSecondary }]}>
              {t('quiz.rewardFirstTimeNote')}
            </Text>
          ) : null}

          {rewardItems.length > 0 ? (
            <Text style={[styles.rewardDetail, { color: colors.text }]}>
              {t('quiz.rewardItemsPrefix', {
                items: rewardItems.map((item) => `${item.name} ×${item.quantity}`).join('、'),
              })}
            </Text>
          ) : null}

          {newlyUnlocked.length > 0 ? (
            <Text style={[styles.rewardDetail, { color: colors.text }]}>
              {t('quiz.rewardAvatarUnlocked')}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Per-question post-submit review (matches quiz.js:607-662) */}
      <View style={styles.reviewList}>
        {quizzes.map((q, idx) => {
          const qOrder = q.questionOrder || idx + 1;
          const ans = answerRecords[idx];
          const matched = serverResults.find(
            (r) =>
              (q.id && Number(r.quiz_id) === Number(q.id)) ||
              Number(r.question_order) === Number(qOrder)
          );

          const isCorrect = matched ? matched.is_correct === true : false;
          const selectedNum = ans ? Number(ans.selected_choice) : 0;
          const selectedText =
            selectedNum >= 1 && selectedNum <= 4 ? q.choices[selectedNum - 1] || '' : '';
          const correctNum = matched ? Number(matched.correct_choice) : 0;
          const correctText =
            correctNum >= 1 && correctNum <= 4 ? q.choices[correctNum - 1] || '' : '';

          const itemBg = matched
            ? isCorrect
              ? isDark
                ? '#052E16'
                : '#F4FBF7'
              : isDark
                ? '#450A0A'
                : '#FEF2F2'
            : colors.backgroundElement;
          const itemBorder = matched
            ? isCorrect
              ? isDark
                ? '#16A34A'
                : '#86EFAC'
              : isDark
                ? '#DC2626'
                : '#FCA5A5'
            : colors.border;
          const statusColor = matched
            ? isCorrect
              ? isDark
                ? '#4ADE80'
                : '#16A34A'
              : isDark
                ? '#F87171'
                : '#DC2626'
            : colors.textSecondary;

          return (
            <View
              key={`${q.id}-${idx}`}
              style={[
                styles.reviewItem,
                { backgroundColor: itemBg, borderColor: itemBorder },
              ]}
            >
              <View style={styles.reviewHeader}>
                <Text style={[styles.reviewNumber, { color: colors.text }]}>
                  {t('quiz.questionNumber', { num: idx + 1 })}
                </Text>
                <Text style={[styles.reviewStatus, { color: statusColor }]}>
                  {matched
                    ? isCorrect
                      ? t('quiz.correctMark')
                      : t('quiz.wrongMark')
                    : t('quiz.ungradedMark')}
                </Text>
              </View>

              <Text style={[styles.reviewQuestion, { color: colors.text }]}>
                {q.questionText}
              </Text>

              <Text style={[styles.reviewAnswer, { color: isDark ? '#CBD5E1' : '#334155' }]}>
                {matched
                  ? t('quiz.answerReviewFull', {
                      selectedNum,
                      selectedText,
                      correctNum,
                      correctText,
                    })
                  : t('quiz.answerReviewOnly', { selectedNum, selectedText })}
              </Text>

              {matched?.explanation ? (
                <Text
                  style={[
                    styles.reviewExplanation,
                    { color: isDark ? '#94A3B8' : '#475569' },
                  ]}
                >
                  {matched.explanation}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>

      {/* Clear / fail badge section (matches quiz.js:709-721) */}
      {serverCleared ? (
        <BadgeAcquireAnimation badgeInfo={badgeInfo} spotTitle={spotTitle} />
      ) : (
        <View
          style={[
            styles.failBox,
            {
              backgroundColor: colors.backgroundElement,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.failText, { color: colors.text }]}>
            {t('quiz.badgeNotEarned')}
          </Text>
        </View>
      )}

      <Pressable
        accessibilityRole="button"
        onPress={onReturnToMap}
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
      >
        <Text style={styles.primaryButtonText}>{t('quiz.backToMap')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
    paddingVertical: 8,
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  scoreText: {
    fontSize: 24,
    fontWeight: '800',
    textAlign: 'center',
  },
  failureTitle: {
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  rewardCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  rewardRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  rewardPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 9999,
  },
  rewardPillText: {
    fontSize: 13,
    fontWeight: '800',
  },
  rewardNote: {
    fontSize: 12,
    textAlign: 'center',
  },
  rewardDetail: {
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 19,
  },
  infoBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
  },
  infoBoxText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  reviewList: {
    gap: 12,
    marginTop: 4,
  },
  reviewItem: {
    borderWidth: 1.5,
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 6,
  },
  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  reviewNumber: {
    fontSize: 14,
    fontWeight: '700',
  },
  reviewStatus: {
    fontSize: 14,
    fontWeight: '700',
  },
  reviewQuestion: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 22,
  },
  reviewAnswer: {
    fontSize: 13,
    lineHeight: 19,
  },
  reviewExplanation: {
    fontSize: 13,
    lineHeight: 20,
    marginTop: 2,
  },
  failBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    marginTop: 4,
  },
  failText: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 20,
  },
  primaryButton: {
    minHeight: 48,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#0B6647',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    paddingHorizontal: Spacing.four,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryButton: {
    minHeight: 44,
    paddingVertical: 6,
    borderRadius: 10,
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
});
