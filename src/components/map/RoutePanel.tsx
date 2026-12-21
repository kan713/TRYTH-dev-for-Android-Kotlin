import { SymbolView } from 'expo-symbols';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';

import { ROUTE_PROFILE_ORDER } from '@/constants/map';
import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { formatDistanceM } from '@/lib/geo';
import {
  formatRouteDuration,
  formatRouteDurationShort,
  getRouteProfileLabelKey,
} from '@/lib/route-api';
import type { ActiveRouteState, RouteProfile } from '@/types/map';

export interface RoutePanelProps {
  activeRoute: ActiveRouteState | null;
  statusText: string;
  isSearching: boolean;
  onSelectProfile: (profile: RouteProfile) => void;
  onClear: () => void;
}

/**
 * Floating bottom route info & transport-mode panel reproducing Web `#route-panel`
 * (`html/script/map/map.js:499-601`):
 * - Destination title (`{{name}} へのルート`) + close/clear button (`×`)
 * - Summary line (`徒歩 ・ 1.2km ・ 約15分`) or loading / update-error status
 * - Profile switcher pills (`徒歩`, `自転車`, `車`) showing each profile's short duration
 */
export function RoutePanel({
  activeRoute,
  statusText,
  isSearching,
  onSelectProfile,
  onClear,
}: RoutePanelProps) {
  const isDark = useColorScheme() === 'dark';
  const colors = Colors[isDark ? 'dark' : 'light'];
  const { t } = useI18n();

  if (!activeRoute && !statusText) {
    return null;
  }

  const titleText = activeRoute
    ? t('route.panelTitle', { name: activeRoute.destination.name })
    : t('route.panelTitleFallback');

  const summaryText =
    statusText ||
    (activeRoute
      ? t('route.summaryLine', {
          profile: t(getRouteProfileLabelKey(activeRoute.profile)),
          distance: formatDistanceM(activeRoute.distanceM),
          duration: formatRouteDuration(activeRoute.durationSec, t),
        })
      : '');

  return (
    <Animated.View
      entering={FadeInDown.duration(200)}
      exiting={FadeOutDown.duration(160)}
      style={[
        styles.panel,
        {
          backgroundColor: isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.97)',
          borderColor: colors.border,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
          {titleText}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('route.clearA11y')}
          onPress={onClear}
          hitSlop={10}
          style={({ pressed }) => [
            styles.closeButton,
            { backgroundColor: colors.backgroundElement },
            pressed && styles.pressed,
          ]}
        >
          <SymbolView
            name={{ ios: 'xmark', android: 'close', web: 'close' }}
            tintColor={colors.textSecondary}
            size={14}
          />
        </Pressable>
      </View>

      {summaryText ? (
        <View style={styles.summaryRow}>
          {isSearching ? (
            <ActivityIndicator size="small" color="#2563EB" style={styles.summarySpinner} />
          ) : null}
          <Text
            style={[
              styles.summaryText,
              { color: isDark ? '#CBD5E1' : '#334155' },
            ]}
          >
            {summaryText}
          </Text>
        </View>
      ) : null}

      <View style={styles.profileRow}>
        {ROUTE_PROFILE_ORDER.map((profile) => {
          const isActive = Boolean(activeRoute && activeRoute.profile === profile);
          const profileRoute = activeRoute?.routesByProfile[profile];
          const label = t(getRouteProfileLabelKey(profile));
          const buttonText = profileRoute
            ? `${label} ${formatRouteDurationShort(profileRoute.durationSec, t)}`
            : label;

          return (
            <Pressable
              key={profile}
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              onPress={() => onSelectProfile(profile)}
              style={({ pressed }) => [
                styles.profileButton,
                isActive
                  ? styles.profileButtonActive
                  : {
                      backgroundColor: isDark ? colors.backgroundElement : '#FFFFFF',
                      borderColor: isDark ? colors.border : '#CBD5E1',
                    },
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.profileButtonText,
                  {
                    color: isActive
                      ? '#FFFFFF'
                      : isDark
                        ? colors.text
                        : '#334155',
                  },
                ]}
                numberOfLines={1}
              >
                {buttonText}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  panel: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    maxWidth: 420,
    maxHeight: '60%',
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
    elevation: 8,
    zIndex: 25,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  closeButton: {
    flexShrink: 0,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 6,
  },
  summarySpinner: {
    transform: [{ scale: 0.8 }],
  },
  summaryText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  profileRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 10,
  },
  profileButton: {
    flex: 1,
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileButtonActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  profileButtonText: {
    fontSize: 12,
    textAlign: 'center',
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
