import { memo, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { DebugPanelSection } from '@/components/mypage/DebugPanelSection';
import { useDebugAuth, useDebugState, useDebugToggle } from '@/hooks/use-debug';
import { useI18n } from '@/i18n';
import { ApiError } from '@/lib/api';
import { isStoreBuild } from '@/lib/build-channel';

/** Formats the server ISO time in JST (e.g. `2026/12/19 07:36:40`); falls back to the raw string. */
function formatServerTimeJst(raw: string, localeTag: string): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    return raw;
  }
  try {
    return new Intl.DateTimeFormat(localeTag, {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).format(date);
  } catch {
    return raw;
  }
}

export interface DebugModeSectionProps {
  isLinked: boolean;
}

/**
 * Staging-only My Page debug mode section (Slice 1):
 * - Hidden completely in store builds (`Updates.channel === 'production'`), when logged out,
 *   while loading, or when the state query fails (e.g. 404 on non-staging hosts).
 * - Unregistered accounts see the 「デバッグモードに入る」 link which expands an inline password form.
 * - Registered accounts see the ON/OFF Switch and read-only session/state summary lines.
 */
export const DebugModeSection = memo(function DebugModeSection({
  isLinked,
}: DebugModeSectionProps) {
  const isDark = useColorScheme() === 'dark';
  const { t, localeTag } = useI18n();
  const storeBuild = isStoreBuild();

  const debugStateQuery = useDebugState(isLinked && !storeBuild);
  const authMutation = useDebugAuth();
  const toggleMutation = useDebugToggle();

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);

  const palette = useMemo(
    () => ({
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      borderLight: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      linkText: isDark ? '#94A3B8' : '#64748B',
      secondary: isDark ? '#3B82F6' : '#0051D5',
      inputBg: isDark ? '#0F172A' : '#F8FAFC',
      inputBorder: isDark ? '#475569' : '#CBD5E1',
      placeholderText: isDark ? '#94A3B8' : '#64748B',
      errorText: isDark ? '#FCA5A5' : '#DC2626',
      switchTrackFalse: isDark ? '#475569' : '#CBD5E1',
      switchTrackTrue: isDark ? '#2563EB' : '#0051D5',
    }),
    [isDark]
  );

  if (
    !isLinked ||
    storeBuild ||
    debugStateQuery.isLoading ||
    debugStateQuery.isError ||
    !debugStateQuery.data
  ) {
    return null;
  }

  const state = debugStateQuery.data;

  const handleToggleForm = () => {
    if (authMutation.isPending) return;
    setPassword('');
    setAuthError(null);
    setIsFormOpen((prev) => !prev);
  };

  const handleSubmitPassword = async () => {
    if (authMutation.isPending || password.length === 0) return;
    const submittedPassword = password;
    setPassword('');
    setAuthError(null);

    try {
      const outcome = await authMutation.mutateAsync(submittedPassword);
      if (outcome.ok) {
        setIsFormOpen(false);
      } else {
        setAuthError(outcome.message);
      }
    } catch {
      setAuthError(t('mypage.debugAuthFailed'));
    }
  };

  const handleToggleMode = async (nextOn: boolean) => {
    if (toggleMutation.isPending) return;
    setToggleError(null);
    try {
      await toggleMutation.mutateAsync(nextOn);
    } catch (error) {
      const message =
        error instanceof ApiError && error.serverMessage
          ? error.serverMessage
          : t('mypage.debugToggleFailed');
      setToggleError(message);
    }
  };

  if (!state.registered) {
    const canSubmit = password.length > 0 && !authMutation.isPending;

    return (
      <View style={styles.unregisteredWrapper}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('mypage.debugEnterLink')}
          onPress={handleToggleForm}
          hitSlop={8}
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <Text style={[styles.enterLinkText, { color: palette.linkText }]}>
            {t('mypage.debugEnterLink')}
          </Text>
        </Pressable>

        {isFormOpen ? (
          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.cardBg,
                borderColor: palette.cardBorder,
              },
            ]}
          >
            <View style={styles.authRow}>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder={t('mypage.debugPasswordPlaceholder')}
                placeholderTextColor={palette.placeholderText}
                accessibilityLabel={t('mypage.debugPasswordA11y')}
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                textContentType="none"
                importantForAutofill="no"
                editable={!authMutation.isPending}
                returnKeyType="done"
                onSubmitEditing={() => void handleSubmitPassword()}
                style={[
                  styles.passwordInput,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.inputBorder,
                    color: palette.textMain,
                  },
                ]}
              />

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('mypage.debugEnterSubmit')}
                accessibilityState={{ disabled: !canSubmit, busy: authMutation.isPending }}
                disabled={!canSubmit}
                onPress={() => void handleSubmitPassword()}
                style={({ pressed }) => [
                  styles.submitBtn,
                  { backgroundColor: palette.secondary },
                  !canSubmit && styles.disabled,
                  pressed && canSubmit && styles.pressed,
                ]}
              >
                {authMutation.isPending ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.submitBtnText}>{t('mypage.debugEnterSubmit')}</Text>
                )}
              </Pressable>
            </View>

            {authError ? (
              <Text
                accessibilityRole="alert"
                style={[styles.errorText, { color: palette.errorText }]}
              >
                {authError}
              </Text>
            ) : null}
          </View>
        ) : null}
      </View>
    );
  }

  const trimmedNickname =
    typeof state.user.nickname === 'string' ? state.user.nickname.trim() : '';
  const trimmedName = typeof state.user.name === 'string' ? state.user.name.trim() : '';
  const displayNickname =
    trimmedNickname.length > 0
      ? trimmedNickname
      : trimmedName.length > 0
        ? trimmedName
        : t('mypage.nameUnset');
  const serverTimeText = formatServerTimeJst(state.server_time, localeTag);
  const mockLocationText = state.mock_location
    ? `${state.mock_location.lat.toFixed(6)}, ${state.mock_location.lng.toFixed(6)}`
    : t('mypage.debugMockLocationUnset');

  const summaryRows: readonly { label: string; value: string }[] = [
    {
      label: t('mypage.debugLabelUser'),
      value: `${displayNickname} (ID: ${state.user.id})`,
    },
    {
      label: t('mypage.debugLabelLevelXp'),
      value: `Lv.${state.progress.level} / ${state.progress.xp_total.toLocaleString(localeTag)} XP`,
    },
    {
      label: t('mypage.debugLabelCoins'),
      value: state.progress.coin_balance.toLocaleString(localeTag),
    },
    {
      label: t('mypage.debugLabelBadges'),
      value: state.badges.count.toLocaleString(localeTag),
    },
    {
      label: t('mypage.debugLabelParts'),
      value: `${state.parts.owned.toLocaleString(localeTag)} / ${state.parts.total.toLocaleString(localeTag)}`,
    },
    {
      label: t('mypage.debugLabelMockLocation'),
      value: mockLocationText,
    },
    {
      label: t('mypage.debugLabelServerTime'),
      value: serverTimeText,
    },
    {
      label: t('mypage.debugLabelEnvironment'),
      value: state.environment,
    },
  ];

  return (
    <>
      <View
        style={[
          styles.card,
          {
            backgroundColor: palette.cardBg,
            borderColor: palette.cardBorder,
          },
        ]}
      >
        <View style={[styles.headerRow, { borderBottomColor: palette.borderLight }]}>
          <Text style={[styles.headerTitle, { color: palette.textMain }]}>
            {t('mypage.debugModeLabel')}
          </Text>
          <Switch
            accessibilityLabel={t('mypage.debugModeLabel')}
            value={state.on}
            disabled={toggleMutation.isPending}
            onValueChange={(nextOn) => void handleToggleMode(nextOn)}
            trackColor={{
              false: palette.switchTrackFalse,
              true: palette.switchTrackTrue,
            }}
            thumbColor="#FFFFFF"
          />
        </View>

        {toggleError ? (
          <Text
            accessibilityRole="alert"
            style={[styles.errorText, { color: palette.errorText }]}
          >
            {toggleError}
          </Text>
        ) : null}

        <View style={styles.summaryList}>
          {summaryRows.map((row) => (
            <View key={row.label} style={styles.summaryRow}>
              <Text style={[styles.summaryLabel, { color: palette.textSub }]}>{row.label}</Text>
              <Text selectable style={[styles.summaryValue, { color: palette.textMain }]}>
                {row.value}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {state.on && !storeBuild ? <DebugPanelSection state={state} /> : null}
    </>
  );
});

const styles = StyleSheet.create({
  unregisteredWrapper: {
    width: '100%',
    alignItems: 'center',
    gap: 12,
    paddingTop: 4,
  },
  enterLinkText: {
    fontSize: 12,
    fontWeight: '500',
    textDecorationLine: 'underline',
  },
  card: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 12,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  authRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  passwordInput: {
    flex: 1,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
  },
  submitBtn: {
    minHeight: 40,
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 72,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  summaryList: {
    gap: 8,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 0,
  },
  summaryValue: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'right',
    flexShrink: 1,
  },
  pressed: {
    opacity: 0.75,
  },
  disabled: {
    opacity: 0.55,
  },
});
