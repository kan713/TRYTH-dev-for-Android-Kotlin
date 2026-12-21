import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';

import { Colors } from '@/constants/theme';
import {
  getLocationPermissionInstructions,
  type LocateErrorBanner as LocateErrorBannerState,
} from '@/hooks/use-user-location';
import { useI18n } from '@/i18n';

export interface LocateErrorBannerProps {
  banner: LocateErrorBannerState;
  canAskAgain: boolean;
  onDismiss: () => void;
  onRetry: () => Promise<unknown>;
  onOpenSettings: () => Promise<void>;
}

/**
 * Floating location error banner matching Web map.html `#locate-error` & map.js `showLocateError`
 * (lines 2494-2533). Stays visible until dismissed or a GPS fix succeeds.
 */
export function LocateErrorBanner({
  banner,
  canAskAgain,
  onDismiss,
  onRetry,
  onOpenSettings,
}: LocateErrorBannerProps) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme === 'dark' ? 'dark' : 'light'];
  const { lang, t } = useI18n();

  return (
    <Animated.View
      entering={FadeInUp.duration(200)}
      exiting={FadeOutUp.duration(160)}
      accessibilityRole="alert"
      accessibilityLiveRegion="assertive"
      style={[
        styles.banner,
        {
          backgroundColor: colors.background,
          borderColor: colors.errorBorder,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.error }]}>{banner.message}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('location.dismissBannerA11y')}
          onPress={onDismiss}
          hitSlop={8}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
        >
          <SymbolView
            name={{ ios: 'xmark', android: 'close', web: 'close' }}
            tintColor={colors.textSecondary}
            size={14}
          />
        </Pressable>
      </View>

      {banner.isPermissionDenied ? (
        <>
          <Text style={[styles.detail, { color: colors.textSecondary }]}>
            {t('location.instructionsPrefix', {
              steps: getLocationPermissionInstructions(lang),
            })}
          </Text>
          <Text style={[styles.detail, { color: colors.textSecondary }]}>
            {t('location.retryAfterPermission')}
          </Text>
          <View style={styles.actions}>
            {!canAskAgain ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void onOpenSettings()}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  { borderColor: colors.border },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.secondaryBtnText, { color: colors.text }]}>
                  {t('common.openSettings')}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => void onRetry()}
              style={({ pressed }) => [styles.retryBtn, pressed && styles.pressed]}
            >
              <Text style={styles.retryBtnText}>{t('location.retryLocationBtn')}</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <Text style={[styles.detail, { color: colors.textSecondary }]}>
          {t('location.retrySignalHint')}
        </Text>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    bottom: 196,
    left: 12,
    right: 12,
    maxWidth: 560,
    marginHorizontal: 'auto',
    maxHeight: '60%',
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 6,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 6,
    zIndex: 22,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  closeBtn: {
    padding: 2,
  },
  detail: {
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 34,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  retryBtn: {
    flex: 1,
    minHeight: 34,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2563EB',
  },
  pressed: {
    opacity: 0.8,
  },
});
