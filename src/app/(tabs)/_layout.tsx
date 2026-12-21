import { Tabs } from 'expo-router/js-tabs';
import { SymbolView } from 'expo-symbols';
import { useColorScheme } from 'react-native';

import { SettingsButton } from '@/components/settings/SettingsButton';
import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';

export default function TabsLayout() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme === 'dark' ? 'dark' : 'light'];
  const { t } = useI18n();

  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        headerStyle: {
          backgroundColor: colors.background,
        },
        headerTitleStyle: {
          color: colors.text,
          fontWeight: '700',
        },
        headerShadowVisible: false,
        headerRight: () => <SettingsButton />,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          backgroundColor: colors.background,
          borderTopColor: colors.border,
        },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: t('nav.map'),
          tabBarLabel: t('nav.map'),
          tabBarIcon: ({ color, size }) => (
            <SymbolView
              name={{ ios: 'map.fill', android: 'map', web: 'map' }}
              tintColor={color}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="stamps"
        options={{
          title: t('nav.stamps'),
          tabBarLabel: t('nav.stamps'),
          tabBarIcon: ({ color, size }) => (
            <SymbolView
              name={{ ios: 'book.closed.fill', android: 'auto_stories', web: 'auto_stories' }}
              tintColor={color}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="avatar"
        options={{
          title: t('nav.avatar'),
          tabBarLabel: t('nav.avatar'),
          tabBarIcon: ({ color, size }) => (
            <SymbolView
              name={{ ios: 'tshirt.fill', android: 'checkroom', web: 'checkroom' }}
              tintColor={color}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="mypage"
        options={{
          title: t('nav.mypage'),
          tabBarLabel: t('nav.mypage'),
          tabBarIcon: ({ color, size }) => (
            <SymbolView
              name={{ ios: 'person.fill', android: 'person', web: 'person' }}
              tintColor={color}
              size={size}
            />
          ),
        }}
      />
    </Tabs>
  );
}
