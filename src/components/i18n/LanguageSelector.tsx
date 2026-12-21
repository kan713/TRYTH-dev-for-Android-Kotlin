import { SymbolView } from 'expo-symbols';
import { memo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import {
  getLanguageOption,
  SUPPORTED_LANGUAGES,
  useI18n,
  type LanguageCode,
} from '@/i18n';

export interface LanguageSelectorProps {
  /** Compact variant for navigation headers (e.g. My Page headerRight). */
  compact?: boolean;
}

/**
 * Language selector matching Web `<select data-language>` across the 4 supported
 * languages (`ja` / `zh-CN` / `ko` / `en`). Persists under `kobe_language`.
 */
export const LanguageSelector = memo(function LanguageSelector({
  compact = false,
}: LanguageSelectorProps) {
  const isDark = useColorScheme() === 'dark';
  const { lang, setLanguage, t } = useI18n();
  const [modalVisible, setModalVisible] = useState(false);

  const currentOption = getLanguageOption(lang);

  const handleSelect = (code: LanguageCode) => {
    setModalVisible(false);
    void setLanguage(code);
  };

  const pillBg = isDark ? '#1E293B' : '#F2F2F7';
  const pillBorder = isDark ? '#334155' : '#E5E5EA';
  const textColor = isDark ? '#F1F5F9' : '#181D17';
  const primaryColor = isDark ? '#22C55E' : '#15803D';
  const subTextColor = isDark ? '#94A3B8' : '#636366';

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('lang.switchLabel')}: ${currentOption.nativeLabel}`}
        onPress={() => setModalVisible(true)}
        hitSlop={6}
        style={({ pressed }) => [
          styles.trigger,
          compact && styles.triggerCompact,
          {
            backgroundColor: pillBg,
            borderColor: pillBorder,
          },
          pressed && styles.pressed,
        ]}
      >
        <SymbolView
          name={{ ios: 'globe', android: 'language', web: 'language' }}
          tintColor={primaryColor}
          size={compact ? 14 : 15}
        />
        <Text
          style={[
            styles.triggerText,
            compact && styles.triggerTextCompact,
            { color: textColor },
          ]}
          numberOfLines={1}
        >
          {currentOption.nativeLabel}
        </Text>
        <SymbolView
          name={{ ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }}
          tintColor={subTextColor}
          size={11}
        />
      </Pressable>

      {modalVisible ? (
        <Modal
          visible
          transparent
          animationType="none"
          statusBarTranslucent
          onRequestClose={() => setModalVisible(false)}
        >
          <View style={styles.modalRoot}>
            <Animated.View
              entering={FadeIn.duration(140)}
              style={[StyleSheet.absoluteFill, styles.backdrop]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.closeModal')}
                onPress={() => setModalVisible(false)}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>

            <Animated.View
              entering={ZoomIn.duration(160)}
              accessibilityViewIsModal
              style={[
                styles.dialog,
                {
                  backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                  borderColor: isDark ? '#334155' : '#E5E5EA',
                },
              ]}
            >
              <View
                style={[
                  styles.dialogHeader,
                  { borderBottomColor: isDark ? '#334155' : '#E5E5EA' },
                ]}
              >
                <Text style={[styles.dialogTitle, { color: textColor }]}>
                  {t('lang.selectLabel')}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common.close')}
                  onPress={() => setModalVisible(false)}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.closeBtn,
                    { backgroundColor: pillBg },
                    pressed && styles.pressed,
                  ]}
                >
                  <SymbolView
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    tintColor={subTextColor}
                    size={13}
                  />
                </Pressable>
              </View>

              <ScrollView style={styles.optionScroll} showsVerticalScrollIndicator={false}>
              <View style={styles.optionList}>
                {SUPPORTED_LANGUAGES.map((option) => {
                  const selected = option.code === lang;
                  return (
                    <Pressable
                      key={option.code}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      accessibilityLabel={option.nativeLabel}
                      onPress={() => handleSelect(option.code)}
                      style={({ pressed }) => [
                        styles.optionRow,
                        selected && {
                          backgroundColor: isDark ? '#064E3B' : '#DCFCE7',
                          borderColor: primaryColor,
                        },
                        !selected && {
                          backgroundColor: isDark ? '#0F172A' : '#F9F9FB',
                          borderColor: isDark ? '#334155' : '#E5E5EA',
                        },
                        pressed && styles.pressed,
                      ]}
                    >
                      <View style={styles.optionLabelGroup}>
                        <Text
                          style={[
                            styles.optionNative,
                            {
                              color: selected
                                ? isDark
                                  ? '#86EFAC'
                                  : '#003916'
                                : textColor,
                            },
                          ]}
                        >
                          {option.nativeLabel}
                        </Text>
                        <Text
                          style={[
                            styles.optionCode,
                            {
                              color: selected
                                ? isDark
                                  ? '#6EE7B7'
                                  : '#15803D'
                                : subTextColor,
                            },
                          ]}
                        >
                          {option.code}
                        </Text>
                      </View>
                      {selected ? (
                        <SymbolView
                          name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                          tintColor={primaryColor}
                          size={16}
                        />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
              </ScrollView>
            </Animated.View>
          </View>
        </Modal>
      ) : null}
    </>
  );
});

const styles = StyleSheet.create({
  trigger: {
    maxWidth: '100%',
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9999,
    borderWidth: 1,
  },
  triggerCompact: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    marginRight: 4,
  },
  triggerText: {
    fontSize: 12,
    fontWeight: '600',
  },
  triggerTextCompact: {
    fontSize: 11.5,
  },
  pressed: {
    opacity: 0.78,
  },
  modalRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  backdrop: {
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  dialog: {
    width: '100%',
    maxWidth: 340,
    maxHeight: '90%',
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 20,
    elevation: 10,
  },
  dialogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
  },
  dialogTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '700',
  },
  closeBtn: {
    flexShrink: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionScroll: {
    flexGrow: 0,
  },
  optionList: {
    padding: 14,
    gap: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  optionLabelGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  optionNative: {
    fontSize: 15,
    fontWeight: '700',
  },
  optionCode: {
    fontSize: 11.5,
    fontWeight: '600',
  },
});
