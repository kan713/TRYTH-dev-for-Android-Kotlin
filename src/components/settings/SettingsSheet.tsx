import Constants from 'expo-constants';
import { memo, useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';
import { SUPPORTED_LANGUAGES, useI18n, type TranslationKey } from '@/i18n';
import { isValidTime, useThemeStore, type ThemeMode } from '@/stores/theme-store';

/**
 * General-user settings sheet (v2.7.0): theme (system / light / dark /
 * schedule), language, and app version. Developer-only items (API endpoint,
 * keys) intentionally stay out of here; the endpoint is chosen at build time
 * via EXPO_PUBLIC_API_BASE_URL / app.json extra.apiBaseUrl.
 */

const THEME_MODES: readonly { mode: ThemeMode; labelKey: TranslationKey }[] = [
  { mode: 'system', labelKey: 'settings.themeSystem' },
  { mode: 'light', labelKey: 'settings.themeLight' },
  { mode: 'dark', labelKey: 'settings.themeDark' },
  { mode: 'schedule', labelKey: 'settings.themeSchedule' },
];

export interface SettingsSheetProps {
  visible: boolean;
  onClose: () => void;
}

export const SettingsSheet = memo(function SettingsSheet({ visible, onClose }: SettingsSheetProps) {
  const isDark = useColorScheme() === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { t, lang, setLanguage } = useI18n();
  const insets = useSafeAreaInsets();

  const mode = useThemeStore((state) => state.mode);
  const darkStart = useThemeStore((state) => state.darkStart);
  const darkEnd = useThemeStore((state) => state.darkEnd);
  const setMode = useThemeStore((state) => state.setMode);
  const setSchedule = useThemeStore((state) => state.setSchedule);

  const [startText, setStartText] = useState(darkStart);
  const [endText, setEndText] = useState(darkEnd);

  useEffect(() => {
    if (visible) {
      setStartText(darkStart);
      setEndText(darkEnd);
    }
  }, [visible, darkStart, darkEnd]);

  const commitSchedule = (nextStart: string, nextEnd: string) => {
    if (isValidTime(nextStart) && isValidTime(nextEnd)) {
      setSchedule(nextStart, nextEnd);
    }
  };

  const version = Constants.expoConfig?.version ?? '';

  const chip = (selected: boolean) => [
    styles.chip,
    {
      backgroundColor: selected ? colors.primaryContainer : colors.backgroundElement,
      borderColor: selected ? colors.primary : colors.border,
    },
  ];
  const chipText = (selected: boolean) => [
    styles.chipText,
    { color: selected ? colors.primary : colors.text },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')}>
        <Pressable
          style={[
            styles.sheet,
            {
              backgroundColor: colors.background,
              paddingBottom: Math.max(28, insets.bottom + 16),
              paddingLeft: 20 + insets.left,
              paddingRight: 20 + insets.right,
            },
          ]}
          onPress={() => undefined}>
          <View style={[styles.handle, { backgroundColor: colors.border }]} />
          <ScrollView
            style={styles.sheetScroll}
            contentContainerStyle={styles.sheetScrollContent}
            showsVerticalScrollIndicator={false}>
          <Text style={[styles.title, { color: colors.text }]}>{t('settings.title')}</Text>

          <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
            {t('settings.theme')}
          </Text>
          <View style={styles.chipRow}>
            {THEME_MODES.map(({ mode: m, labelKey }) => (
              <Pressable
                key={m}
                accessibilityRole="button"
                accessibilityState={{ selected: mode === m }}
                onPress={() => setMode(m)}
                style={chip(mode === m)}>
                <Text style={chipText(mode === m)}>{t(labelKey)}</Text>
              </Pressable>
            ))}
          </View>

          {mode === 'schedule' ? (
            <View style={styles.timeRow}>
              <View style={styles.timeField}>
                <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>
                  {t('settings.darkStart')}
                </Text>
                <TextInput
                  value={startText}
                  onChangeText={(value) => {
                    setStartText(value);
                    commitSchedule(value, endText);
                  }}
                  placeholder="19:00"
                  placeholderTextColor={colors.textSecondary}
                  keyboardType="numbers-and-punctuation"
                  maxLength={5}
                  style={[
                    styles.timeInput,
                    {
                      color: colors.text,
                      borderColor: isValidTime(startText) ? colors.border : colors.error,
                      backgroundColor: colors.backgroundElement,
                    },
                  ]}
                />
              </View>
              <View style={styles.timeField}>
                <Text style={[styles.timeLabel, { color: colors.textSecondary }]}>
                  {t('settings.darkEnd')}
                </Text>
                <TextInput
                  value={endText}
                  onChangeText={(value) => {
                    setEndText(value);
                    commitSchedule(startText, value);
                  }}
                  placeholder="07:00"
                  placeholderTextColor={colors.textSecondary}
                  keyboardType="numbers-and-punctuation"
                  maxLength={5}
                  style={[
                    styles.timeInput,
                    {
                      color: colors.text,
                      borderColor: isValidTime(endText) ? colors.border : colors.error,
                      backgroundColor: colors.backgroundElement,
                    },
                  ]}
                />
              </View>
            </View>
          ) : null}

          <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
            {t('settings.language')}
          </Text>
          <View style={styles.chipRow}>
            {SUPPORTED_LANGUAGES.map((option) => (
              <Pressable
                key={option.code}
                accessibilityRole="button"
                accessibilityState={{ selected: lang === option.code }}
                onPress={() => void setLanguage(option.code)}
                style={chip(lang === option.code)}>
                <Text style={chipText(lang === option.code)}>{option.nativeLabel}</Text>
              </Pressable>
            ))}
          </View>

          <View style={[styles.versionRow, { borderTopColor: colors.border }]}>
            <Text style={[styles.versionLabel, { color: colors.textSecondary }]}>
              {t('settings.version')}
            </Text>
            <Text style={[styles.versionValue, { color: colors.text }]}>{version}</Text>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={[styles.closeButton, { backgroundColor: colors.primary }]}>
            <Text style={[styles.closeButtonText, { color: colors.onPrimary }]}>
              {t('common.close')}
            </Text>
          </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
});

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    maxHeight: '92%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 28,
  },
  sheetScroll: {
    flexGrow: 0,
  },
  sheetScrollContent: {
    paddingBottom: 2,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 16,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 14,
    marginBottom: 8,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    maxWidth: '100%',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipText: {
    fontSize: 14,
    fontWeight: '600',
  },
  timeRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 12,
  },
  timeField: {
    flex: 1,
  },
  timeLabel: {
    fontSize: 12,
    marginBottom: 6,
  },
  timeInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
  },
  versionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 20,
    paddingTop: 16,
  },
  versionLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
  },
  versionValue: {
    fontSize: 14,
    fontWeight: '600',
  },
  closeButton: {
    borderRadius: 12,
    alignItems: 'center',
    paddingVertical: 13,
    marginTop: 20,
  },
  closeButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
