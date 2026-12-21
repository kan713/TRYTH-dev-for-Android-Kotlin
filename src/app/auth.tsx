import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Deep-link landing route for `mapriddle://auth?code=...`.
 * On Android, `Linking` delivers the callback URL to both `openAuthSessionAsync`
 * and Expo Router simultaneously; having a dedicated route prevents an unmatched-route flash
 * while `exchange_token.php` finishes.
 */
export default function AuthCallbackScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme === 'dark' ? 'dark' : 'light'];
  const { t } = useI18n();
  const status = useAuthStore((state) => state.status);

  useEffect(() => {
    if (status === 'signedOut') {
      const timer = setTimeout(() => {
        router.replace('/login');
      }, 4000);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [router, status]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ActivityIndicator size="large" color={colors.primary} />
      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {t('auth.phaseExchanging')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
  },
});
