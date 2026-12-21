import { memo, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { useI18n } from '@/i18n';
import { DELETE_ACCOUNT_CONFIRM_TEXT } from '@/lib/mypage-api';

export interface AccountDeletionSectionProps {
  visible: boolean;
  isDeleting: boolean;
  onConfirmDelete: (confirmText: string) => Promise<{ ok: boolean; errorMessage?: string }>;
}

/**
 * Reproduces Web `html/mypage.html` `#deleteAccountBtn` + `#deleteAccountConfirmBox` and
 * `html/script/mypage/script.js` (`initDeleteAccountUI`, lines 913-984):
 * - Destructive account deletion requires typing the exact string `削除` before enabling submit.
 * - Submits `{ confirm: true, confirm_text: "削除" }` to `POST /api/delete_account.php`.
 * - No shortcuts or bypasses.
 */
export const AccountDeletionSection = memo(function AccountDeletionSection({
  visible,
  isDeleting,
  onConfirmDelete,
}: AccountDeletionSectionProps) {
  const isDark = useColorScheme() === 'dark';
  const { t } = useI18n();

  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const palette = useMemo(
    () => ({
      triggerBg: isDark ? '#1E293B' : '#FFFFFF',
      triggerBorder: isDark ? '#991B1B' : '#FECACA',
      triggerText: isDark ? '#FCA5A5' : '#991B1B',
      boxBg: isDark ? '#450A0A' : '#FEF2F2',
      boxBorder: isDark ? '#B91C1C' : '#FCA5A5',
      warningText: isDark ? '#FECACA' : '#991B1B',
      instructionText: isDark ? '#F1F5F9' : '#0B1C30',
      inputBg: isDark ? '#1E293B' : '#FFFFFF',
      inputBorder: isDark ? '#DC2626' : '#FCA5A5',
      inputText: isDark ? '#F1F5F9' : '#0B1C30',
      placeholderText: isDark ? '#94A3B8' : '#64748B',
      errorText: isDark ? '#FCA5A5' : '#DC2626',
      cancelBg: isDark ? '#1E293B' : '#FFFFFF',
      cancelBorder: isDark ? '#475569' : '#CBD5E1',
      cancelText: isDark ? '#F1F5F9' : '#0B1C30',
    }),
    [isDark]
  );

  if (!visible) {
    return null;
  }

  const isExactMatch = confirmInput === DELETE_ACCOUNT_CONFIRM_TEXT;
  const canSubmit = isExactMatch && !isDeleting;

  const handleOpenConfirm = () => {
    setErrorMessage(null);
    setConfirmInput('');
    setIsConfirmOpen(true);
  };

  const handleCancel = () => {
    if (isDeleting) return;
    setErrorMessage(null);
    setConfirmInput('');
    setIsConfirmOpen(false);
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    setErrorMessage(null);
    const outcome = await onConfirmDelete(confirmInput);
    if (!outcome.ok) {
      setErrorMessage(outcome.errorMessage ?? t('mypage.deleteFailErr'));
    }
  };

  return (
    <View style={styles.wrapper}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('mypage.deleteBtn')}
        onPress={handleOpenConfirm}
        style={({ pressed }) => [
          styles.triggerButton,
          {
            backgroundColor: palette.triggerBg,
            borderColor: palette.triggerBorder,
          },
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.triggerButtonText, { color: palette.triggerText }]}>
          {t('mypage.deleteBtn')}
        </Text>
      </Pressable>

      {isConfirmOpen ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.confirmCard,
            {
              backgroundColor: palette.boxBg,
              borderColor: palette.boxBorder,
            },
          ]}
        >
          <Text style={[styles.warningText, { color: palette.warningText }]}>
            {t('mypage.deleteWarning')}
          </Text>

          <Text style={[styles.instructionText, { color: palette.instructionText }]}>
            {t('mypage.deleteInstruction', { keyword: DELETE_ACCOUNT_CONFIRM_TEXT })}
          </Text>

          <TextInput
            value={confirmInput}
            onChangeText={setConfirmInput}
            placeholder={DELETE_ACCOUNT_CONFIRM_TEXT}
            placeholderTextColor={palette.placeholderText}
            editable={!isDeleting}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={t('mypage.deleteInputA11y', {
              keyword: DELETE_ACCOUNT_CONFIRM_TEXT,
            })}
            style={[
              styles.confirmInput,
              {
                backgroundColor: palette.inputBg,
                borderColor: palette.inputBorder,
                color: palette.inputText,
              },
            ]}
          />

          {errorMessage ? (
            <Text
              accessibilityRole="alert"
              style={[styles.errorText, { color: palette.errorText }]}
            >
              {errorMessage}
            </Text>
          ) : null}

          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                isDeleting ? t('mypage.deleteDeletingA11y') : t('mypage.deleteConfirmBtn')
              }
              accessibilityState={{ disabled: !canSubmit, busy: isDeleting }}
              disabled={!canSubmit}
              onPress={() => void handleSubmit()}
              style={({ pressed }) => [
                styles.confirmDeleteBtn,
                !canSubmit && styles.disabled,
                pressed && canSubmit && styles.pressed,
              ]}
            >
              {isDeleting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.confirmDeleteBtnText}>{t('mypage.deleteConfirmBtn')}</Text>
              )}
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.cancel')}
              disabled={isDeleting}
              onPress={handleCancel}
              style={({ pressed }) => [
                styles.cancelBtn,
                {
                  backgroundColor: palette.cancelBg,
                  borderColor: palette.cancelBorder,
                },
                isDeleting && styles.disabled,
                pressed && !isDeleting && styles.pressed,
              ]}
            >
              <Text style={[styles.cancelBtnText, { color: palette.cancelText }]}>
                {t('common.cancel')}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: {
    width: '100%',
    alignItems: 'center',
    gap: 12,
    marginTop: 8,
  },
  triggerButton: {
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  triggerButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  confirmCard: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 16,
    paddingHorizontal: 18,
    gap: 10,
  },
  warningText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 20,
  },
  instructionText: {
    fontSize: 12,
    lineHeight: 18,
  },
  confirmInput: {
    width: '100%',
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  confirmDeleteBtn: {
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 112,
  },
  confirmDeleteBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  cancelBtn: {
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.55,
  },
});
