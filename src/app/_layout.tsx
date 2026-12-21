import { QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, useColorScheme, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { queryClient } from '@/lib/query-client';
import { useAuthStore } from '@/stores/auth-store';
import { useLanguageStore } from '@/stores/language-store';
import { useThemeStore } from '@/stores/theme-store';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme === 'dark' ? 'dark' : 'light'];

  const { t } = useI18n();
  const status = useAuthStore((state) => state.status);
  const hydrate = useAuthStore((state) => state.hydrate);
  const hydrateLanguage = useLanguageStore((state) => state.hydrate);
  const hydrateTheme = useThemeStore((state) => state.hydrate);
  const refreshSchedule = useThemeStore((state) => state.refreshSchedule);

  useEffect(() => {
    void (async () => {
      await hydrateTheme();
      await hydrateLanguage();
      await hydrate();
    })();
  }, [hydrate, hydrateLanguage, hydrateTheme]);

  // Schedule theme: re-resolve once a minute so the switch happens on time.
  useEffect(() => {
    const timer = setInterval(refreshSchedule, 60_000);
    return () => clearInterval(timer);
  }, [refreshSchedule]);

  useEffect(() => {
    if (status !== 'unknown') {
      void SplashScreen.hideAsync();
    }
  }, [status]);

  const isSignedIn = status === 'signedIn';

  return (
    <SafeAreaProvider>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
        {status === 'unknown' ? (
          <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Protected guard={isSignedIn} redirectTo={{ name: 'login' }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen
                name="quiz"
                options={{
                  headerShown: true,
                  title: t('nav.quiz'),
                  headerBackTitle: t('nav.map'),
                }}
              />
            </Stack.Protected>
            <Stack.Protected guard={!isSignedIn} redirectTo={{ name: '(tabs)' }}>
              <Stack.Screen name="login" />
              <Stack.Screen name="auth" />
            </Stack.Protected>
          </Stack>
        )}
      </ThemeProvider>
    </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
