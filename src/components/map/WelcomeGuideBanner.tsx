import { memo } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { useI18n } from '@/i18n';

export interface WelcomeGuideBannerProps {
  onDismiss: () => void;
}

/**
 * First-login map welcome guidance banner reproducing Web `html/map.html`
 * `#welcome-guide-banner` (lines 92-119).
 */
export const WelcomeGuideBanner = memo(function WelcomeGuideBanner({
  onDismiss,
}: WelcomeGuideBannerProps) {
  const isDark = useColorScheme() === 'dark';
  const { t } = useI18n();

  const cardBg = isDark ? 'rgba(30, 41, 59, 0.96)' : 'rgba(255, 255, 255, 0.96)';
  const cardBorder = isDark ? '#1D4ED8' : '#BFDBFE';
  const eyebrowColor = isDark ? '#60A5FA' : '#2563EB';
  const titleColor = isDark ? '#F8FAFC' : '#0F172A';
  const stepColor = isDark ? '#CBD5E1' : '#475569';
  const closeBg = isDark ? '#334155' : '#F1F5F9';
  const closeText = isDark ? '#E2E8F0' : '#334155';

  const steps = [t('welcome.step1'), t('welcome.step2'), t('welcome.step3')];

  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      exiting={FadeOutDown.duration(180)}
      accessible
      accessibilityRole="summary"
      accessibilityLabel={t('welcome.regionA11y')}
      style={[
        styles.banner,
        {
          backgroundColor: cardBg,
          borderColor: cardBorder,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <Text style={[styles.eyebrow, { color: eyebrowColor }]}>
            {t('welcome.eyebrow')}
          </Text>
          <Text style={[styles.title, { color: titleColor }]}>
            {t('welcome.title')}
          </Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          onPress={onDismiss}
          hitSlop={8}
          style={({ pressed }) => [
            styles.closeButton,
            { backgroundColor: closeBg },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.closeButtonText, { color: closeText }]}>
            {t('common.close')}
          </Text>
        </Pressable>
      </View>

      <View style={styles.stepsList}>
        {steps.map((step, index) => (
          <View key={`welcome-step-${index}`} style={styles.stepRow}>
            <Text style={[styles.stepNumber, { color: stepColor }]}>
              {index + 1}.
            </Text>
            <Text style={[styles.stepText, { color: stepColor }]}>{step}</Text>
          </View>
        ))}
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 16,
    maxWidth: 420,
    maxHeight: '70%',
    alignSelf: 'center',
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  title: {
    fontSize: 14.5,
    fontWeight: '700',
  },
  closeButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    flexShrink: 0,
  },
  closeButtonText: {
    fontSize: 12,
    fontWeight: '600',
  },
  stepsList: {
    gap: 4,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  stepNumber: {
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 19,
  },
  stepText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 19,
  },
  pressed: {
    opacity: 0.78,
  },
});
