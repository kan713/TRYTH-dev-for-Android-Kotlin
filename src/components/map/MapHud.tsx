import { memo, useEffect } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { MAP_HUD_HEIGHT } from '@/constants/map';
import { Colors } from '@/constants/theme';
import { useProfileSummary } from '@/hooks/use-mypage';
import { useI18n } from '@/i18n';
import { useAuthStore } from '@/stores/auth-store';

/**
 * Top-of-map player HUD reproducing Web `html/map.html` `#player-hud` (lines 82-88),
 * `html/css/map/style.css` (lines 327-370), and `html/script/map/map.js` `loadPlayerHud`
 * (lines 3125-3149):
 * - Level pill (`Lv N`)
 * - Animated XP progress bar (UI-thread Reanimated)
 * - Remaining XP text (`あと ○○ XP` or `<total> XP` at max level)
 * - Coin balance with coin icon dot
 *
 * Reuses the existing `useProfileSummary` hook (`['profile', 'summary']`) and isolates
 * its subscription inside this memoized component so HUD updates never re-render the map.
 */
export const MapHud = memo(function MapHud() {
  const isDark = useColorScheme() === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { t, localeTag } = useI18n();
  const isSignedIn = useAuthStore((state) => state.status === 'signedIn');

  const profileQuery = useProfileSummary(isSignedIn);
  const data = profileQuery.data;

  const isLoadedLoggedIn = Boolean(data?.loggedIn);
  const targetPercent = isLoadedLoggedIn
    ? Math.max(0, Math.min(100, data?.xpProgressPercent ?? 0))
    : 0;

  const progressWidth = useSharedValue(targetPercent);

  useEffect(() => {
    progressWidth.value = withTiming(targetPercent, { duration: 400 });
  }, [progressWidth, targetPercent]);

  const animatedBarStyle = useAnimatedStyle(() => ({
    width: `${progressWidth.value}%`,
  }));

  // Match Web loadPlayerHud: hide when not signed in, guest, or API error (map.js:3130-3132, 3147).
  if (!isSignedIn || profileQuery.isError || (data && !data.loggedIn)) {
    return null;
  }

  const levelLabel = isLoadedLoggedIn
    ? t('mapHud.level', { level: data!.level })
    : t('mapHud.levelPlaceholder');

  const xpText = isLoadedLoggedIn
    ? data!.nextLevelXp === null
      ? t('mapHud.xpMax', { xp: data!.xpTotal.toLocaleString(localeTag) })
      : t('mapHud.xpToNext', {
          xp: Math.max(0, data!.xpToNext ?? 0).toLocaleString(localeTag),
        })
    : '';

  const coinsFormatted = isLoadedLoggedIn
    ? Number(data!.coinBalance || 0).toLocaleString(localeTag)
    : '-';

  return (
    <View
      accessible
      accessibilityRole="summary"
      accessibilityLabel={t('mapHud.regionA11y')}
      style={[
        styles.container,
        {
          backgroundColor: colors.background,
          borderBottomColor: colors.border,
        },
      ]}
    >
      <View
        style={[
          styles.levelPill,
          { backgroundColor: isDark ? '#334155' : '#1E293B' },
        ]}
      >
        <Text style={styles.levelText} numberOfLines={1}>
          {levelLabel}
        </Text>
      </View>

      <View
        style={[
          styles.xpTrack,
          { backgroundColor: isDark ? '#334155' : '#E2E8F0' },
        ]}
      >
        <Animated.View
          style={[
            styles.xpBar,
            { backgroundColor: isDark ? '#22C55E' : '#16A34A' },
            animatedBarStyle,
          ]}
        />
      </View>

      {xpText.length > 0 ? (
        <Text
          style={[
            styles.xpText,
            { color: isDark ? '#94A3B8' : '#64748B' },
          ]}
          numberOfLines={1}
        >
          {xpText}
        </Text>
      ) : null}

      <View
        style={styles.coinsWrap}
        accessibilityLabel={t('mapHud.coinsA11y', { coins: coinsFormatted })}
      >
        <View style={styles.coinDot} />
        <Text
          style={[
            styles.coinsText,
            { color: isDark ? '#F8FAFC' : '#1E293B' },
          ]}
          numberOfLines={1}
        >
          {coinsFormatted}
        </Text>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    minHeight: MAP_HUD_HEIGHT,
    paddingVertical: 4,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    zIndex: 25,
  },
  levelPill: {
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  levelText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  xpTrack: {
    flex: 1,
    height: 6,
    borderRadius: 9999,
    overflow: 'hidden',
  },
  xpBar: {
    height: '100%',
    borderRadius: 9999,
  },
  xpText: {
    flexShrink: 1,
    fontSize: 11,
    fontWeight: '500',
  },
  coinsWrap: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  coinDot: {
    width: 11,
    height: 11,
    borderRadius: 9999,
    backgroundColor: '#FBBF24',
    borderWidth: 2,
    borderColor: '#B45309',
  },
  coinsText: {
    fontSize: 12,
    fontWeight: '700',
  },
});
