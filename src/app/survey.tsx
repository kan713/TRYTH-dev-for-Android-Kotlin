import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View,
} from 'react-native';

import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { fetchSurvey, submitSurvey, type SurveyQuestion } from '@/lib/notifications-api';

type Answer = string | string[] | number;

export default function SurveyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SurveyForm key={id} id={Number(id)} />;
}

function SurveyForm({ id }: { id: number }) {
  const { t } = useI18n();
  const colors = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const [answers, setAnswers] = useState<Record<number, Answer>>({});
  const [sending, setSending] = useState(false);
  const valid = Number.isSafeInteger(id) && id > 0;
  const { data, isError, refetch } = useQuery({
    queryKey: ['survey', id],
    queryFn: () => fetchSurvey(id),
    enabled: valid,
    gcTime: 0,
  });

  if (!valid || isError) {
    return (
      <View style={styles.center}>
        <Text style={{ color: colors.error }}>{t('notifications.surveyLoadFailed')}</Text>
        {valid && (
          <Pressable accessibilityRole="button" onPress={() => void refetch()}>
            <Text style={{ color: colors.primary, padding: 14 }}>{t('common.retry')}</Text>
          </Pressable>
        )}
      </View>
    );
  }
  if (!data) return <ActivityIndicator style={styles.center} size="large" color={colors.primary} />;
  if (data.alreadyResponded) {
    return (
      <View style={styles.center}>
        <Text style={{ color: colors.text }}>{t('notifications.surveyAlreadyResponded')}</Text>
      </View>
    );
  }

  const { survey, questions } = data;
  function answer(questionId: number, value: Answer) {
    setAnswers((prev) => ({ ...prev, [questionId]: value }));
  }

  function renderInput(question: SurveyQuestion) {
    const value = answers[question.id];
    if (question.type === 'text') {
      return (
        <TextInput
          multiline
          accessibilityLabel={question.title}
          value={typeof value === 'string' ? value : ''}
          onChangeText={(text) => answer(question.id, text)}
          style={[styles.input, { color: colors.text, borderColor: colors.border }]}
        />
      );
    }
    const rating = question.type === 'rating';
    const multi = question.type === 'multi';
    const choices: (string | number)[] = rating ? [1, 2, 3, 4, 5] : question.options ?? [];
    const checked = Array.isArray(value) ? value : [];
    return (
      <View style={rating ? styles.rating : styles.options}>
        {choices.map((choice) => {
          const selected = multi ? checked.includes(String(choice)) : value === choice;
          return (
            <Pressable
              key={choice}
              accessibilityRole={multi ? 'checkbox' : 'radio'}
              accessibilityState={{ checked: selected }}
              onPress={() => {
                if (multi) {
                  answer(question.id, selected
                    ? checked.filter((entry) => entry !== choice)
                    : [...checked, String(choice)]);
                } else {
                  answer(question.id, choice);
                }
              }}
              style={[
                styles.choice,
                rating && { flex: 1 },
                {
                  borderColor: selected ? colors.primary : colors.border,
                  backgroundColor: selected ? colors.primaryContainer : colors.background,
                },
              ]}
            >
              <Text style={{ color: colors.text, textAlign: rating ? 'center' : 'left' }}>
                {multi && (selected ? '☑  ' : '☐  ')}{choice}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }

  async function submit() {
    if (sending) return;
    const missing = questions.some((question) => {
      const value = answers[question.id];
      return question.is_required && (value == null ||
        (typeof value === 'string' && !value.trim()) ||
        (Array.isArray(value) && !value.length));
    });
    if (missing) {
      Alert.alert(t('notifications.surveyRequired'));
      return;
    }
    setSending(true);
    try {
      const { rewardCoins } = await submitSurvey(id, answers);
      Alert.alert(
        t('notifications.surveyThanks'),
        rewardCoins > 0 ? t('notifications.surveyReward', { count: rewardCoins }) : undefined,
        [{ text: t('common.ok'), onPress: () => router.back() }],
        { cancelable: false }
      );
    } catch {
      setSending(false);
      Alert.alert(t('common.error'));
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Text style={[styles.title, { color: colors.text }]}>{survey.title || t('notifications.surveyTitle')}</Text>
      {survey.description ? <Text style={{ color: colors.textSecondary }}>{survey.description}</Text> : null}
      {questions.map((question) => (
        <View key={question.id} style={[styles.card, { backgroundColor: colors.background }]}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600' }}>
            {question.title}{question.is_required ? ' *' : ''}
          </Text>
          {renderInput(question)}
        </View>
      ))}
      <Pressable
        accessibilityRole="button"
        disabled={sending}
        onPress={() => void submit()}
        style={[styles.submit, { backgroundColor: colors.primary }]}
      >
        {sending ? <ActivityIndicator color={colors.onPrimary} /> : (
          <Text style={{ color: colors.onPrimary, fontWeight: '700' }}>{t('notifications.surveySubmit')}</Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  form: { padding: 16, paddingBottom: 48, gap: 16 },
  title: { fontSize: 22, fontWeight: '700' },
  card: { borderRadius: 14, padding: 16, gap: 12 },
  options: { gap: 8 },
  rating: { flexDirection: 'row', gap: 6 },
  choice: { borderWidth: 1, borderRadius: 10, paddingVertical: 13, paddingHorizontal: 8 },
  input: { borderWidth: 1, borderRadius: 10, padding: 12, minHeight: 100, textAlignVertical: 'top' },
  submit: { padding: 16, borderRadius: 12, alignItems: 'center' },
});
