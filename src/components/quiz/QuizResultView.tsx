import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import { BadgeAcquireAnimation } from '@/components/quiz/BadgeAcquireAnimation';
import { Colors, Spacing } from '@/constants/theme';
import { fetchProfileSummary, xpForLevel } from '@/lib/mypage-api';
import { useI18n, type TranslationKey } from '@/i18n';
import { classifyQuizSaveFailure } from '@/lib/quiz-api';
import type {
  QuizAnswerRecord,
  QuizBadgeInfo,
  QuizMode,
  QuizQuestion,
  SaveQuizResultResponse,
} from '@/types/quiz';

const outfitKeys = new Map<string, TranslationKey>([
  ['lv3_explorer', 'quiz.rewards.lv3_explorer'],
  ['lv5_sailor', 'quiz.rewards.lv5_sailor'],
  ['lv8_shrine', 'quiz.rewards.lv8_shrine'],
  ['lv12_castle', 'quiz.rewards.lv12_castle'],
  ['lv16_master', 'quiz.rewards.lv16_master'],
  ['badge10', 'quiz.rewards.badge10'],
  ['badge30', 'quiz.rewards.badge30'],
  ['badge80', 'quiz.rewards.badge80'],
]);
const itemKeys = new Map<string, TranslationKey>([
  ['range_ticket', 'quiz.rewards.range_ticket'],
  ['hint_ticket', 'quiz.rewards.hint_ticket'],
  ['xp_boost', 'quiz.rewards.xp_boost'],
  ['peek_ticket', 'quiz.rewards.peek_ticket'],
]);

function RewardProgress({ level, total }: { level: number; total: number }) {
  const { t } = useI18n();
  const dark = useColorScheme() === 'dark';
  const [maxLevel, setMaxLevel] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchProfileSummary(controller.signal)
      .then((profile) => {
        if (!controller.signal.aborted && profile.loggedIn && profile.level === level) {
          setMaxLevel(profile.nextLevelXp === null ? level : null);
        }
      })
      .catch(() => {}); // Keep the curve estimate if the profile is unavailable.
    return () => controller.abort();
  }, [level]);

  const base = xpForLevel(level);
  const next = base + 100 * level;
  const maxed = total >= next || maxLevel === level;
  const percent = maxed ? 100 : Math.max(0, (total - base) / level);
  return (
    <View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${percent}%` }]} />
      </View>
      <Text style={[styles.caption, { color: dark ? '#ffc47a' : '#b44900' }]}>
        Lv{level}／{maxed ? t('quiz.rewards.max') : t('quiz.rewards.next', { xp: next - total })}
      </Text>
    </View>
  );
}

function LevelUpModal({ level, outfits, coins, items }: {
  level: number;
  outfits: string[];
  coins: number;
  items: string[];
}) {
  const { t } = useI18n();
  const [visible, setVisible] = useState(true);
  const close = () => setVisible(false);
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={close}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessible={false} />
        <View style={styles.dialog}>
          <ScrollView>
            <Text accessibilityRole="header" style={styles.title}>
              {t('quiz.rewards.levelUp', { level })}
            </Text>
            {outfits.length > 0 && (
              <Text style={styles.outfitHeading}>{t('quiz.rewards.outfits')}</Text>
            )}
            {outfits.map((code) => {
              const key = outfitKeys.get(code);
              return <Text key={code} style={styles.loot}>{key ? t(key) : code}</Text>;
            })}
            {coins > 0 && <Text style={styles.loot}>{t('quiz.rewardCoins', { coins })}</Text>}
            {items.map((item, index) => <Text key={index} style={styles.loot}>{item}</Text>)}
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={close} style={styles.closeButton}>
            <Text style={styles.closeLabel}>{t('common.close')}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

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
      ? submitData.rewards.coins - firstClearBonus
      : 0;
  const rewardItems = Array.isArray(submitData?.rewards?.items) ? submitData.rewards.items : [];
  const newlyUnlocked = Array.isArray(submitData?.newly_unlocked)
    ? submitData.newly_unlocked
    : [];
  const outfits = [...new Set([...newlyUnlocked, ...(submitData?.rewards?.avatars ?? [])])];
  const formatItem = (item: (typeof rewardItems)[number]) => {
    const key = itemKeys.get(item.code);
    return `${key ? t(key) : item.name} ×${item.quantity}`;
  };
  const itemLabels = rewardItems.map(formatItem);
  const bonuses = Array.isArray(submitData?.rewards?.bonuses) ? submitData.rewards.bonuses : [];
  const bonusLines: string[] = [];
  for (const bonus of bonuses) {
    if (!bonus) continue;
    const { code, ref, coins, xp, items } = bonus;
    let label: string;
    switch (code) {
      case 'daily_spots':
      case 'streak':
        if (!Number.isFinite(ref)) continue;
        label = code === 'daily_spots'
          ? t('quiz.bonusDaily', { count: ref })
          : t('quiz.bonusStreak', { days: ref });
        break;
      case 'pref_conquest':
      case 'category_conquest':
        if (typeof ref !== 'string' || !ref.trim()) continue;
        label = t('quiz.bonusConquest', { name: ref });
        break;
      case 'no_hint_clear':
        label = t('quiz.bonusNoHint');
        break;
      case 'first_try_clear':
        label = t('quiz.bonusFirstTry');
        break;
      default:
        continue;
    }

    const parts: string[] = [];
    if (Number.isFinite(coins) && coins > 0) parts.push(t('quiz.rewardCoins', { coins }));
    if (Number.isFinite(xp) && xp > 0) parts.push(`+${xp} XP`);
    if (Array.isArray(items)) {
      for (const item of items) {
        if (typeof item?.name !== 'string' || !item.name.trim()) continue;
        if (Number.isFinite(item.quantity) && item.quantity > 0) parts.push(formatItem(item));
      }
    }
    if (parts.length) bonusLines.push(`${label} ${parts.join('／')}`);
  }

  const clearXp = submitData?.is_cleared ? 50 : 0;
  const breakdown = xpGained !== null && xpGained > 0 && xpGained === clearXp + correctCount * 30
    ? [
        clearXp && `${t('quiz.rewards.clear')} +50`,
        correctCount && `${t('quiz.rewards.correct')} +30×${correctCount}`,
      ].filter(Boolean).join('／')
    : null;
  const levelUp = submitData?.level_up === true;
  const finalLevel =
    typeof submitData?.level === 'number' && Number.isFinite(submitData.level)
      ? submitData.level
      : null;

  const showRewardCard =
    submitData?.status === 'success' &&
    (xpGained !== null || firstClearBonus > 0 || rewardCoins > 0 || levelUp || rewardItems.length > 0 || newlyUnlocked.length > 0 || bonusLines.length > 0);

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
              backgroundColor: isDark ? '#332315' : '#fff6e5',
              borderColor: isDark ? '#ad6024' : '#ffc47a',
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

          {breakdown && <Text style={[styles.rewardDetail, { color: colors.text }]}>{breakdown}</Text>}
          {finalLevel !== null && finalLevel >= 1 && typeof submitData?.xp_total === 'number' && (
            <RewardProgress level={finalLevel} total={submitData.xp_total} />
          )}
          {levelUp && finalLevel !== null && (
            <LevelUpModal level={finalLevel} outfits={outfits} coins={rewardCoins} items={itemLabels} />
          )}

          {firstClearBonus > 0 ? (
            <Text style={[styles.rewardNote, { color: colors.textSecondary }]}>
              {t('quiz.firstClearBonus', { coins: firstClearBonus })}
            </Text>
          ) : null}

          {bonusLines.map((line, index) => (
            <Text key={index} style={[styles.rewardNote, { color: colors.textSecondary }]}>
              {line}
            </Text>
          ))}

          {xpGained === 0 && correctCount > 0 ? (
            <Text style={[styles.rewardNote, { color: colors.textSecondary }]}>
              {t('quiz.rewardFirstTimeNote')}
            </Text>
          ) : null}

          {rewardItems.length > 0 ? (
            <Text style={[styles.rewardDetail, { color: colors.text }]}>
              {t('quiz.rewardItemsPrefix', {
                items: itemLabels.join('、'),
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
  track: { height: 9, borderRadius: 5, overflow: 'hidden', backgroundColor: '#ffe0b8' },
  fill: { height: '100%', backgroundColor: '#db6100' },
  caption: { marginTop: 6, fontWeight: '600' },
  overlay: {
    flex: 1, justifyContent: 'center', alignItems: 'center',
    backgroundColor: 'rgba(20,12,4,0.55)', padding: 20,
  },
  dialog: {
    width: '100%', maxWidth: 420, maxHeight: '80%', padding: 24,
    backgroundColor: '#fff6e5', borderRadius: 20,
  },
  title: { color: '#b44900', fontSize: 22, fontWeight: '800', marginBottom: 12 },
  outfitHeading: { color: '#713408', fontWeight: '700', marginBottom: 6 },
  loot: { color: '#492808', fontSize: 16, marginBottom: 4 },
  closeButton: { marginTop: 16, backgroundColor: '#b44900', borderRadius: 12, padding: 14 },
  closeLabel: { textAlign: 'center', color: '#fff', fontWeight: '700' },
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
