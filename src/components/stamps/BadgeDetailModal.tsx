import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { useQuizHistory } from '@/hooks/use-stamps';
import { useI18n } from '@/i18n';
import type { QuizHistoryApiItem, StampItem } from '@/types/stamps';

export interface BadgeDetailModalProps {
  stamp: StampItem | null;
  onClose: () => void;
}

/**
 * Badge detail modal reproducing Web `html/badge.html` (`#badge-detail-modal`, lines 144-161),
 * `html/script/badge/script.js` (`openBadgeModal` / `loadModalQuizHistory` /
 * `renderModalQuizHistoryItems`, lines 865-1057), and `html/css/badge/style.css` (lines 181-352):
 * - Area badge, 96x96 badge visual (acquired image with fallback or lock icon when unacquired),
 *   spot name, acquired/date pill, optional spot description
 * - Quiz history section (`GET /api/quiz_history.php?spot_id=<id>`):
 *   - Loading state: `読み込み中...`
 *   - Empty state: `まだクイズに挑戦していません`
 *   - Populated state: Q1..Qn, `正解`/`不正解` badge, 4 choices with `正解`/`自分の回答` tags,
 *     and optional explanation
 *   - Guest or fetch error: section hidden completely (matching Web `hideModalQuizHistory()`)
 */
export function BadgeDetailModal({ stamp, onClose }: BadgeDetailModalProps) {
  const isDark = useColorScheme() === 'dark';
  const { t, formatBadgeName } = useI18n();
  const imageKey = `${stamp?.id ?? ''}|${stamp?.badgeImageUrl ?? ''}`;
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const imageFailed = failedImageKey === imageKey;

  const { data: historyOutcome, isLoading: isHistoryLoading } = useQuizHistory(
    stamp ? stamp.id : null
  );

  if (!stamp) {
    return null;
  }

  const acquireStatusText = stamp.isCollected
    ? stamp.date && stamp.date !== '獲得済み'
      ? t('stamps.modalCollectedWithDate', { date: stamp.date })
      : t('common.collected')
    : t('common.uncollected');

  const showQuizHistorySection =
    isHistoryLoading || (historyOutcome !== undefined && historyOutcome.kind === 'success');

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        {/* Backdrop */}
        <Animated.View
          entering={FadeIn.duration(160)}
          style={[StyleSheet.absoluteFill, styles.backdrop]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.closeModal')}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        {/* Dialog panel */}
        <Animated.View
          entering={ZoomIn.duration(180)}
          accessibilityViewIsModal
          style={[
            styles.panel,
            {
              backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
              borderColor: isDark ? '#334155' : '#E2E8F0',
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.close')}
            onPress={onClose}
            hitSlop={8}
            style={({ pressed }) => [
              styles.closeButton,
              {
                backgroundColor: isDark ? '#334155' : '#F1F5F9',
              },
              pressed && styles.pressed,
            ]}
          >
            <SymbolView
              name={{ ios: 'xmark', android: 'close', web: 'close' }}
              tintColor={isDark ? '#CBD5E1' : '#475569'}
              size={14}
            />
          </Pressable>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator
            bounces={false}
          >
            {/* Area badge */}
            {stamp.shortArea.length > 0 ? (
              <View
                style={[
                  styles.areaPill,
                  {
                    backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                    borderColor: isDark ? '#059669' : '#A7F3D0',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.areaPillText,
                    { color: isDark ? '#6EE7B7' : '#047857' },
                  ]}
                >
                  {stamp.shortArea}
                </Text>
              </View>
            ) : null}

            {/* 96x96 badge visual */}
            {stamp.isCollected && stamp.badgeImageUrl ? (
              <View
                style={[
                  styles.badgeVisualAcquired,
                  {
                    backgroundColor: isDark ? '#052E16' : 'rgba(236, 253, 245, 0.75)',
                    borderColor: isDark ? '#22C55E' : 'rgba(16, 185, 129, 0.85)',
                  },
                ]}
              >
                {!imageFailed ? (
                  <Image
                    source={{ uri: stamp.badgeImageUrl }}
                    contentFit="contain"
                    cachePolicy="memory-disk"
                    transition={200}
                    onError={() => setFailedImageKey(imageKey)}
                    style={styles.badgeImage}
                    accessibilityLabel={formatBadgeName(stamp.name)}
                  />
                ) : (
                  <Text style={styles.fallbackEmoji}>{stamp.icon || '🏅'}</Text>
                )}
              </View>
            ) : (
              <View
                style={[
                  styles.badgeVisualLocked,
                  {
                    backgroundColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.85)',
                  },
                ]}
              >
                <SymbolView
                  name={{ ios: 'lock', android: 'lock', web: 'lock' }}
                  tintColor={isDark ? '#94A3B8' : '#94A3B8'}
                  size={38}
                />
              </View>
            )}

            {/* Spot name */}
            <Text
              style={[
                styles.spotName,
                { color: isDark ? '#F8FAFC' : '#0F172A' },
              ]}
            >
              {stamp.name}
            </Text>

            {/* Acquired status + earned date */}
            <View
              style={[
                styles.statusPill,
                stamp.isCollected
                  ? {
                      backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                      borderColor: isDark ? '#059669' : '#A7F3D0',
                    }
                  : {
                      backgroundColor: isDark ? '#334155' : '#F1F5F9',
                      borderColor: isDark ? '#475569' : '#E2E8F0',
                    },
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  {
                    color: stamp.isCollected
                      ? isDark
                        ? '#6EE7B7'
                        : '#047857'
                      : isDark
                        ? '#CBD5E1'
                        : '#64748B',
                  },
                ]}
              >
                {acquireStatusText}
              </Text>
            </View>

            {/* Optional spot description */}
            {stamp.description.trim().length > 0 ? (
              <Text
                style={[
                  styles.description,
                  { color: isDark ? '#CBD5E1' : '#475569' },
                ]}
              >
                {stamp.description}
              </Text>
            ) : null}

            {/* Quiz history section (hidden for guest or API failure, matching Web) */}
            {showQuizHistorySection ? (
              <View
                style={[
                  styles.quizHistorySection,
                  { borderTopColor: isDark ? '#334155' : '#E2E8F0' },
                ]}
              >
                <Text
                  style={[
                    styles.quizHistoryTitle,
                    { color: isDark ? '#F8FAFC' : '#0F172A' },
                  ]}
                >
                  {t('stamps.modalQuizHistoryTitle')}
                </Text>

                {isHistoryLoading ? (
                  <View style={styles.quizHistoryLoadingRow}>
                    <ActivityIndicator
                      size="small"
                      color={isDark ? '#34D399' : '#059669'}
                    />
                    <Text
                      style={[
                        styles.quizHistoryMutedText,
                        { color: isDark ? '#94A3B8' : '#64748B' },
                      ]}
                    >
                      {t('common.loading')}
                    </Text>
                  </View>
                ) : historyOutcome?.kind === 'success' && historyOutcome.items.length === 0 ? (
                  <Text
                    style={[
                      styles.quizHistoryMutedText,
                      { color: isDark ? '#94A3B8' : '#64748B' },
                    ]}
                  >
                    {t('stamps.modalQuizHistoryEmpty')}
                  </Text>
                ) : historyOutcome?.kind === 'success' ? (
                  <View>
                    {historyOutcome.items.map((item, idx) => (
                      <QuizHistoryRow
                        key={`${item.quiz_id}-${idx}`}
                        item={item}
                        index={idx}
                        isDark={isDark}
                      />
                    ))}
                  </View>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

interface QuizHistoryRowProps {
  item: QuizHistoryApiItem;
  index: number;
  isDark: boolean;
}

function QuizHistoryRow({ item, index, isDark }: QuizHistoryRowProps) {
  const { t } = useI18n();
  const isCorrect = Boolean(item.is_correct);
  const explanation = item.explanation.trim();

  return (
    <View
      style={[
        styles.historyItem,
        index > 0 && [
          styles.historyItemDivider,
          { borderTopColor: isDark ? '#334155' : '#E2E8F0' },
        ],
      ]}
    >
      <View style={styles.historyHead}>
        <Text
          style={[
            styles.historyNum,
            { color: isDark ? '#94A3B8' : '#475569' },
          ]}
        >
          Q{index + 1}
        </Text>
        <View
          style={[
            styles.resultBadge,
            isCorrect
              ? {
                  backgroundColor: isDark ? '#14532D' : '#DCFCE7',
                  borderColor: isDark ? '#22C55E' : '#86EFAC',
                }
              : {
                  backgroundColor: isDark ? '#450A0A' : '#FEE2E2',
                  borderColor: isDark ? '#EF4444' : '#FCA5A5',
                },
          ]}
        >
          <Text
            style={[
              styles.resultBadgeText,
              {
                color: isCorrect
                  ? isDark
                    ? '#86EFAC'
                    : '#15803D'
                  : isDark
                    ? '#FCA5A5'
                    : '#B91C1C',
              },
            ]}
          >
            {isCorrect ? t('stamps.modalQuizCorrect') : t('stamps.modalQuizWrong')}
          </Text>
        </View>
      </View>

      <Text
        style={[
          styles.questionText,
          { color: isDark ? '#F1F5F9' : '#1E293B' },
        ]}
      >
        {item.question_text}
      </Text>

      <View style={styles.choicesList}>
        {item.choices.map((choiceText, choiceIdx) => {
          const choiceNum = choiceIdx + 1;
          const isCorrectChoice = choiceNum === item.correct_choice;
          const isSelectedChoice = choiceNum === item.selected_choice;

          const rowBg = isCorrectChoice
            ? isDark
              ? '#064E3B'
              : '#ECFDF5'
            : isSelectedChoice
              ? isDark
                ? '#450A0A'
                : '#FEF2F2'
              : isDark
                ? '#0F172A'
                : '#F8FAFC';

          const rowBorder = isCorrectChoice
            ? isDark
              ? '#10B981'
              : '#6EE7B7'
            : isSelectedChoice
              ? isDark
                ? '#EF4444'
                : '#FCA5A5'
              : isDark
                ? '#334155'
                : '#E2E8F0';

          const rowTextColor = isCorrectChoice
            ? isDark
              ? '#A7F3D0'
              : '#065F46'
            : isSelectedChoice
              ? isDark
                ? '#FECACA'
                : '#991B1B'
              : isDark
                ? '#CBD5E1'
                : '#334155';

          const isHighlighted = isCorrectChoice || isSelectedChoice;

          return (
            <View
              key={choiceNum}
              style={[
                styles.choiceRow,
                { backgroundColor: rowBg, borderColor: rowBorder },
              ]}
            >
              <Text
                style={[
                  styles.choiceText,
                  {
                    color: rowTextColor,
                    fontWeight: isHighlighted ? '600' : '400',
                  },
                ]}
              >
                {choiceNum}. {choiceText}
              </Text>

              {isCorrectChoice || isSelectedChoice ? (
                <View style={styles.choiceTags}>
                  {isCorrectChoice ? (
                    <View style={styles.tagCorrect}>
                      <Text style={styles.tagCorrectText}>{t('stamps.modalQuizCorrect')}</Text>
                    </View>
                  ) : null}
                  {isSelectedChoice ? (
                    <View
                      style={
                        isCorrectChoice
                          ? [
                              styles.tagSelectedCorrect,
                              {
                                backgroundColor: isDark ? '#065F46' : '#D1FAE5',
                                borderColor: isDark ? '#34D399' : '#6EE7B7',
                              },
                            ]
                          : styles.tagSelectedWrong
                      }
                    >
                      <Text
                        style={
                          isCorrectChoice
                            ? [
                                styles.tagSelectedCorrectText,
                                { color: isDark ? '#A7F3D0' : '#047857' },
                              ]
                            : styles.tagSelectedWrongText
                        }
                      >
                        {t('stamps.modalQuizYourAnswer')}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>

      {explanation.length > 0 ? (
        <View
          style={[
            styles.explanationBox,
            {
              backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
              borderColor: isDark ? '#334155' : '#E2E8F0',
            },
          ]}
        >
          <Text
            style={[
              styles.explanationText,
              { color: isDark ? '#CBD5E1' : '#475569' },
            ]}
          >
            {explanation}
          </Text>
        </View>
      ) : null}
    </View>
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
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  panel: {
    width: '100%',
    maxWidth: 384,
    maxHeight: '85%',
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 12,
  },
  closeButton: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  pressed: {
    opacity: 0.78,
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 22,
    alignItems: 'center',
  },
  areaPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 9999,
    borderWidth: 1,
    marginBottom: 12,
  },
  areaPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  badgeVisualAcquired: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
    marginBottom: 12,
    overflow: 'hidden',
  },
  badgeVisualLocked: {
    width: 96,
    height: 96,
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  badgeImage: {
    width: '100%',
    height: '100%',
  },
  fallbackEmoji: {
    fontSize: 40,
  },
  spotName: {
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
    lineHeight: 22,
  },
  statusPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 9999,
    borderWidth: 1,
    marginBottom: 8,
  },
  statusPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  description: {
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 2,
  },
  quizHistorySection: {
    width: '100%',
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  quizHistoryTitle: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 10,
  },
  quizHistoryLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 8,
  },
  quizHistoryMutedText: {
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 4,
  },
  historyItem: {
    paddingVertical: 10,
  },
  historyItemDivider: {
    borderTopWidth: 1,
  },
  historyHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  historyNum: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  resultBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
    borderWidth: 1,
  },
  resultBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  questionText: {
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 18.5,
    marginBottom: 8,
  },
  choicesList: {
    gap: 5,
  },
  choiceRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  choiceText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16.5,
  },
  choiceTags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 4,
    flexShrink: 0,
  },
  tagCorrect: {
    backgroundColor: '#10B981',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 9999,
  },
  tagCorrectText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  tagSelectedCorrect: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 9999,
    borderWidth: 1,
  },
  tagSelectedCorrectText: {
    fontSize: 10,
    fontWeight: '700',
  },
  tagSelectedWrong: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 9999,
  },
  tagSelectedWrongText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  explanationBox: {
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  explanationText: {
    fontSize: 11.5,
    lineHeight: 17,
  },
});
