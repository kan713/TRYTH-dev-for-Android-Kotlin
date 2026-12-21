import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { MaxContentWidth } from '@/constants/theme';
import { useI18n } from '@/i18n';
import type { StampsSectionTab } from '@/types/facilities';

export interface StampsSectionSwitcherProps {
  activeSection: StampsSectionTab;
  onChangeSection: (section: StampsSectionTab) => void;
}

/**
 * Top 2-way section switcher (`スタンプ帳` / `施設情報`) placed inside the Stamps tab,
 * reproducing the sticky top switcher shared by Web `html/badge.html` (lines 36-51)
 * and `html/kankoupage.html` (lines 78-94).
 */
export function StampsSectionSwitcher({
  activeSection,
  onChangeSection,
}: StampsSectionSwitcherProps) {
  const isDark = useColorScheme() === 'dark';
  const { t } = useI18n();

  const isStampsActive = activeSection === 'stamps';
  const isFacilitiesActive = activeSection === 'facilities';

  return (
    <View
      style={[
        styles.outerBar,
        {
          backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
          borderBottomColor: isDark ? '#1E293B' : 'rgba(226, 232, 240, 0.7)',
        },
      ]}
    >
      <View
        accessibilityRole="tablist"
        accessibilityLabel={t('nav.stampsFacilitiesSwitch')}
        style={[
          styles.pillTrack,
          {
            backgroundColor: isDark ? '#064E3B' : '#E8F3EE',
            borderColor: isDark ? 'rgba(52, 211, 153, 0.3)' : 'rgba(19, 128, 91, 0.25)',
          },
        ]}
      >
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: isStampsActive }}
          accessibilityLabel={t('nav.stamps')}
          onPress={() => onChangeSection('stamps')}
          style={({ pressed }) => [
            styles.tabButton,
            isStampsActive && [
              styles.tabButtonActive,
              {
                backgroundColor: isDark ? '#059669' : '#13805B',
                borderColor: isDark ? 'rgba(255, 255, 255, 0.35)' : '#FFFFFF',
              },
            ],
            !isStampsActive && pressed && {
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.6)',
            },
          ]}
        >
          <SymbolView
            name={{ ios: 'bookmark.fill', android: 'bookmark', web: 'bookmark' }}
            tintColor={
              isStampsActive
                ? '#FFFFFF'
                : isDark
                  ? 'rgba(167, 243, 208, 0.8)'
                  : 'rgba(19, 128, 91, 0.78)'
            }
            size={15}
          />
          <Text
            style={[
              styles.tabLabel,
              isStampsActive
                ? styles.tabLabelActive
                : {
                    color: isDark ? 'rgba(167, 243, 208, 0.85)' : 'rgba(19, 128, 91, 0.8)',
                    fontWeight: '700',
                  },
            ]}
          >
            {t('nav.stamps')}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: isFacilitiesActive }}
          accessibilityLabel={t('nav.facilities')}
          onPress={() => onChangeSection('facilities')}
          style={({ pressed }) => [
            styles.tabButton,
            isFacilitiesActive && [
              styles.tabButtonActive,
              {
                backgroundColor: isDark ? '#059669' : '#13805B',
                borderColor: isDark ? 'rgba(255, 255, 255, 0.35)' : '#FFFFFF',
              },
            ],
            !isFacilitiesActive && pressed && {
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.6)',
            },
          ]}
        >
          <SymbolView
            name={{ ios: 'building.columns.fill', android: 'account_balance', web: 'account_balance' }}
            tintColor={
              isFacilitiesActive
                ? '#FFFFFF'
                : isDark
                  ? 'rgba(167, 243, 208, 0.8)'
                  : 'rgba(19, 128, 91, 0.78)'
            }
            size={15}
          />
          <Text
            style={[
              styles.tabLabel,
              isFacilitiesActive
                ? styles.tabLabelActive
                : {
                    color: isDark ? 'rgba(167, 243, 208, 0.85)' : 'rgba(19, 128, 91, 0.8)',
                    fontWeight: '700',
                  },
            ]}
          >
            {t('nav.facilities')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outerBar: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pillTrack: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 5,
    borderRadius: 16,
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 2,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minWidth: 0,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  tabButtonActive: {
    shadowColor: '#13805B',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
    elevation: 4,
  },
  tabLabel: {
    flexShrink: 1,
    fontSize: 13,
    textAlign: 'center',
  },
  tabLabelActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
});
