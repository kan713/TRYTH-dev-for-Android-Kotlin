import { useRouter } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useI18n } from '@/i18n';
import { saveRankingNickname, validateRankingNickname } from '@/lib/ranking-api';
import { useAuthStore } from '@/stores/auth-store';
import { useNicknameGateStore } from '@/stores/nickname-gate-store';

export default function NicknameScreen() {
  const router = useRouter();
  const { t } = useI18n();
  const dark = useColorScheme() === 'dark';
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const palette = {
    background: dark ? '#1E293B' : '#FFFFFF',
    text: dark ? '#F1F5F9' : '#0B1C30',
    secondary: dark ? '#94A3B8' : '#475569',
    input: dark ? '#0F172A' : '#F8FAFC',
    border: dark ? '#475569' : '#CBD5E1',
    error: dark ? '#FCA5A5' : '#DC2626',
  };

  async function submit() {
    if (submitting) return;
    const validation = validateRankingNickname(nickname);
    if (!validation.valid) {
      setError(
        validation.reason === 'empty'
          ? t('ranking.nicknameEmptyError')
          : validation.errorMessage ?? t('ranking.nicknameSaveError')
      );
      return;
    }

    setError(null);
    setSubmitting(true);
    const { token } = useAuthStore.getState();
    const outcome = await saveRankingNickname(nickname);
    setSubmitting(false);
    if (useAuthStore.getState().token !== token) return;
    if (!outcome.ok) {
      setError(t('ranking.nicknameSaveError'));
      return;
    }
    useNicknameGateStore.getState().markRegistered();
    router.replace('/(tabs)');
  }

  return (
    <SafeAreaView style={[styles.root, { backgroundColor: palette.background }]}>
      <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
            {t('ranking.nicknameGateTitle')}
          </Text>
          <Text style={[styles.description, { color: palette.secondary }]}>
            {t('ranking.nicknameGateDescription')}
          </Text>
          <TextInput
            value={nickname}
            onChangeText={(value) => {
              setNickname(value);
              setError(null);
            }}
            placeholder={t('ranking.nicknameGateInputPlaceholder')}
            placeholderTextColor={palette.secondary}
            accessibilityLabel={t('ranking.nicknameInputA11y')}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            editable={!submitting}
            returnKeyType="done"
            onSubmitEditing={submit}
            style={[
              styles.input,
              {
                backgroundColor: palette.input,
                color: palette.text,
                borderColor: error ? palette.error : palette.border,
              },
            ]}
          />
          {error ? (
            <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={{ color: palette.error }}>
              {error}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(submitting ? 'ranking.nicknameSubmittingA11y' : 'ranking.nicknameGateSubmitBtn')}
            accessibilityState={{ disabled: submitting, busy: submitting }}
            disabled={submitting}
            onPress={submit}
            style={({ pressed }) => [styles.button, { opacity: submitting ? 0.5 : pressed ? 0.8 : 1 }]}
          >
            {submitting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.buttonText}>{t('ranking.nicknameGateSubmitBtn')}</Text>
            )}
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  form: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 16,
  },
  title: { fontSize: 24, fontWeight: '800' },
  description: { fontSize: 15, lineHeight: 23 },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    fontSize: 16,
  },
  button: {
    backgroundColor: '#13805B',
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
