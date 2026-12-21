import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { useI18n } from '@/i18n';
import {
  RANKING_NICKNAME_MAX_LENGTH,
  trimRankingNickname,
  validateRankingNickname,
} from '@/lib/ranking-api';
import type { SaveRankingNicknameOutcome } from '@/types/ranking';

export interface NicknameModalProps {
  visible: boolean;
  isSubmitting: boolean;
  onSubmit: (rawNickname: string) => Promise<SaveRankingNicknameOutcome>;
  onDismiss: () => void;
}

/**
 * First-time ranking nickname registration modal reproducing Web PR #346
 * (`html/script/ranking/ranking.js` `#nickname-modal` / `submitNickname` and
 * `html/api/ranking_nickname.php`).
 *
 * Shown automatically when `GET /api/ranking.php` returns `my_nickname: null`.
 * Mirrors server-side validation client-side (trim incl. U+3000, non-empty,
 * <= 20 Unicode code points, no ASCII control characters) and surfaces server
 * errors inline with the localized Web error message.
 */
export function NicknameModal({
  visible,
  isSubmitting,
  onSubmit,
  onDismiss,
}: NicknameModalProps) {
  const isDark = useColorScheme() === 'dark';
  const { t } = useI18n();

  const [nicknameInput, setNicknameInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setNicknameInput('');
      setErrorMessage(null);
    }
  }

  const palette = useMemo(
    () => ({
      dialogBg: isDark ? '#1E293B' : '#FFFFFF',
      border: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#475569',
      inputBg: isDark ? '#0F172A' : '#F8FAFC',
      inputBorder: isDark ? '#475569' : '#CBD5E1',
      inputErrorBorder: isDark ? '#F87171' : '#DC2626',
      inputText: isDark ? '#F1F5F9' : '#0F172A',
      placeholderText: isDark ? '#64748B' : '#94A3B8',
      errorText: isDark ? '#FCA5A5' : '#DC2626',
      submitBg: '#13805B',
      cancelBg: isDark ? '#0F172A' : '#FFFFFF',
      cancelBorder: isDark ? '#475569' : '#CBD5E1',
      cancelText: isDark ? '#CBD5E1' : '#475569',
    }),
    [isDark]
  );

  const trimmedLength = useMemo(
    () => Array.from(trimRankingNickname(nicknameInput)).length,
    [nicknameInput]
  );
  const isOverLimit = trimmedLength > RANKING_NICKNAME_MAX_LENGTH;
  const canPressSubmit = !isSubmitting;

  const handleChangeText = useCallback((nextValue: string) => {
    setNicknameInput(nextValue);
    setErrorMessage(null);
  }, []);

  const handleRequestClose = useCallback(() => {
    if (isSubmitting) return;
    onDismiss();
  }, [isSubmitting, onDismiss]);

  const handleSubmit = useCallback(async () => {
    if (isSubmitting) return;

    const validation = validateRankingNickname(nicknameInput);
    if (!validation.valid) {
      if (validation.reason === 'empty') {
        setErrorMessage(t('ranking.nicknameEmptyError'));
        return;
      }
      setErrorMessage(validation.errorMessage ?? t('ranking.nicknameSaveError'));
      return;
    }

    setErrorMessage(null);
    const outcome = await onSubmit(nicknameInput);
    if (!outcome.ok) {
      setErrorMessage(outcome.errorMessage ?? t('ranking.nicknameSaveError'));
    }
  }, [isSubmitting, nicknameInput, onSubmit, t]);

  if (!visible) {
    return null;
  }

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleRequestClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.root}
      >
        <Animated.View
          entering={FadeIn.duration(160)}
          style={[StyleSheet.absoluteFill, styles.backdrop]}
        >
          <Pressable
            accessible={false}
            disabled={isSubmitting}
            onPress={handleRequestClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <Animated.View
          entering={ZoomIn.duration(180)}
          accessibilityViewIsModal
          style={[
            styles.dialog,
            {
              backgroundColor: palette.dialogBg,
              borderColor: palette.border,
            },
          ]}
        >
          <Text style={[styles.title, { color: palette.textMain }]}>
            {t('ranking.nicknameModalTitle')}
          </Text>

          <Text style={[styles.description, { color: palette.textSub }]}>
            {t('ranking.nicknameModalDescription')}
          </Text>

          <View style={styles.inputGroup}>
            <TextInput
              value={nicknameInput}
              onChangeText={handleChangeText}
              placeholder={t('ranking.nicknameInputPlaceholder')}
              placeholderTextColor={palette.placeholderText}
              editable={!isSubmitting}
              autoFocus
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => void handleSubmit()}
              accessibilityLabel={t('ranking.nicknameInputA11y')}
              style={[
                styles.input,
                {
                  backgroundColor: palette.inputBg,
                  borderColor:
                    errorMessage || isOverLimit
                      ? palette.inputErrorBorder
                      : palette.inputBorder,
                  color: palette.inputText,
                },
              ]}
            />

            <Text
              style={[
                styles.charCount,
                { color: isOverLimit ? palette.errorText : palette.textSub },
              ]}
            >
              {t('ranking.nicknameCharCount', {
                count: trimmedLength,
                max: RANKING_NICKNAME_MAX_LENGTH,
              })}
            </Text>
          </View>

          {errorMessage ? (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={[styles.errorText, { color: palette.errorText }]}
            >
              {errorMessage}
            </Text>
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('ranking.nicknameLaterBtn')}
              disabled={isSubmitting}
              onPress={handleRequestClose}
              style={({ pressed }) => [
                styles.cancelButton,
                {
                  backgroundColor: palette.cancelBg,
                  borderColor: palette.cancelBorder,
                },
                isSubmitting && styles.disabled,
                pressed && !isSubmitting && styles.pressed,
              ]}
            >
              <Text style={[styles.cancelButtonText, { color: palette.cancelText }]}>
                {t('ranking.nicknameLaterBtn')}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                isSubmitting
                  ? t('ranking.nicknameSubmittingA11y')
                  : t('ranking.nicknameSubmitBtn')
              }
              accessibilityState={{ disabled: !canPressSubmit, busy: isSubmitting }}
              disabled={!canPressSubmit}
              onPress={() => void handleSubmit()}
              style={({ pressed }) => [
                styles.submitButton,
                { backgroundColor: palette.submitBg },
                !canPressSubmit && styles.disabled,
                pressed && canPressSubmit && styles.pressed,
              ]}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.submitButtonText}>
                  {t('ranking.nicknameSubmitBtn')}
                </Text>
              )}
            </Pressable>
          </View>

          <Text style={[styles.optionalNote, { color: palette.textSub }]}>
            {t('ranking.nicknameOptionalNote')}
          </Text>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  backdrop: {
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  dialog: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '92%',
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 20,
    paddingVertical: 22,
    gap: 14,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  description: {
    fontSize: 13,
    lineHeight: 20,
  },
  inputGroup: {
    gap: 6,
  },
  input: {
    width: '100%',
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1.5,
    fontSize: 15,
  },
  charCount: {
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'right',
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  optionalNote: {
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 2,
  },
  cancelButton: {
    minHeight: 42,
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  submitButton: {
    flex: 1,
    minHeight: 42,
    paddingVertical: 6,
    paddingHorizontal: 18,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.5,
  },
});
