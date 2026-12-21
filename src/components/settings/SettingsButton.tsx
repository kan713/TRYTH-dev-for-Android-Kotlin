import { SymbolView } from 'expo-symbols';
import { memo, useState } from 'react';
import { Pressable, useColorScheme } from 'react-native';

import { SettingsSheet } from '@/components/settings/SettingsSheet';
import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';

/** Gear button that opens the general-user settings sheet. */
export const SettingsButton = memo(function SettingsButton() {
  const isDark = useColorScheme() === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('settings.open')}
        hitSlop={8}
        onPress={() => setVisible(true)}
        style={{ paddingHorizontal: 10, paddingVertical: 6 }}>
        <SymbolView
          name={{ ios: 'gearshape.fill', android: 'settings', web: 'settings' }}
          tintColor={colors.textSecondary}
          size={22}
        />
      </Pressable>
      <SettingsSheet visible={visible} onClose={() => setVisible(false)} />
    </>
  );
});
