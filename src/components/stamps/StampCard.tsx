import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { memo, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { useI18n } from '@/i18n';
import type { StampItem } from '@/types/stamps';

export interface StampCardProps {
  stamp: StampItem;
  onPress: (stampId: number) => void;
}

/**
 * Individual stamp card reproducing Web `renderStampCard` (`html/script/badge/script.js` lines 465-503)
 * and `html/css/badge/style.css` (lines 151-160, full-text wrapping for long spot names):
 * - Acquired: white card with emerald border, circular badge image (`expo-image` with memory-disk
 *   cache and emoji fallback), full spot name, and earned date (`YYYY.MM.DD` or `獲得済み`).
 * - Unacquired: dashed slate card, lock icon (badge image hidden), full spot name, and
 *   `未獲得・接近で解放`.
 */
export const StampCard = memo(function StampCard({ stamp, onPress }: StampCardProps) {
  const isDark = useColorScheme() === 'dark';
  const { t, formatBadgeName } = useI18n();
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [stamp.badgeImageUrl]);

  const handlePress = () => {
    onPress(stamp.id);
  };

  const displayDate =
    stamp.date && stamp.date !== '獲得済み' ? stamp.date : t('common.collected');

  if (stamp.isCollected && stamp.badgeImageUrl) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('stamps.cardCollectedA11y', {
          name: stamp.name,
          date: displayDate,
        })}
        onPress={handlePress}
        style={({ pressed }) => [
          styles.cardBase,
          styles.acquiredCard,
          {
            backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
            borderColor: isDark ? '#166534' : '#D1FAE5',
          },
          pressed && styles.pressed,
        ]}
      >
        {stamp.shortArea.length > 0 ? (
          <View
            style={[
              styles.areaBadge,
              {
                backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                borderColor: isDark ? '#059669' : '#A7F3D0',
              },
            ]}
          >
            <Text
              numberOfLines={1}
              style={[
                styles.areaBadgeText,
                { color: isDark ? '#6EE7B7' : '#047857' },
              ]}
            >
              {stamp.shortArea}
            </Text>
          </View>
        ) : null}

        <View
          style={[
            styles.acquiredCircle,
            {
              backgroundColor: isDark ? '#052E16' : 'rgba(236, 253, 245, 0.7)',
              borderColor: isDark ? '#22C55E' : 'rgba(16, 185, 129, 0.85)',
            },
          ]}
        >
          {!imageFailed ? (
            <Image
              source={{ uri: stamp.badgeImageUrl }}
              contentFit="contain"
              cachePolicy="memory-disk"
              transition={200}
              recyclingKey={`stamp-badge-${stamp.id}`}
              onError={() => setImageFailed(true)}
              style={styles.badgeImage}
              accessibilityLabel={formatBadgeName(stamp.name)}
            />
          ) : (
            <Text style={styles.fallbackEmoji}>{stamp.icon || '🏅'}</Text>
          )}
        </View>

        <View style={styles.textBlock}>
          <Text
            style={[
              styles.acquiredName,
              { color: isDark ? '#F1F5F9' : '#1E293B' },
            ]}
          >
            {stamp.name}
          </Text>
          <Text
            style={[
              styles.acquiredDate,
              { color: isDark ? '#34D399' : '#059669' },
            ]}
          >
            {displayDate}
          </Text>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('stamps.cardUncollectedA11y', { name: stamp.name })}
      onPress={handlePress}
      style={({ pressed }) => [
        styles.cardBase,
        styles.unacquiredCard,
        {
          backgroundColor: isDark ? 'rgba(30, 41, 59, 0.65)' : 'rgba(241, 245, 249, 0.75)',
          borderColor: isDark ? '#475569' : '#CBD5E1',
        },
        pressed && styles.pressed,
      ]}
    >
      {stamp.shortArea.length > 0 ? (
        <View
          style={[
            styles.areaBadge,
            {
              backgroundColor: isDark ? 'rgba(51, 65, 85, 0.85)' : 'rgba(226, 232, 240, 0.7)',
              borderColor: 'transparent',
            },
          ]}
        >
          <Text
            numberOfLines={1}
            style={[
              styles.areaBadgeText,
              { color: isDark ? '#94A3B8' : '#64748B' },
            ]}
          >
            {stamp.shortArea}
          </Text>
        </View>
      ) : null}

      <View
        style={[
          styles.unacquiredCircle,
          { backgroundColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.75)' },
        ]}
      >
        <SymbolView
          name={{ ios: 'lock', android: 'lock', web: 'lock' }}
          tintColor={isDark ? '#94A3B8' : '#94A3B8'}
          size={20}
        />
      </View>

      <View style={styles.textBlock}>
        <Text
          style={[
            styles.unacquiredName,
            { color: isDark ? '#CBD5E1' : '#475569' },
          ]}
        >
          {stamp.name}
        </Text>
        <Text
          style={[
            styles.unacquiredSubtitle,
            { color: isDark ? '#64748B' : '#94A3B8' },
          ]}
        >
          {t('stamps.cardLockedSubtitle')}
        </Text>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  cardBase: {
    flex: 1,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingTop: 14,
    paddingBottom: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 116,
    position: 'relative',
    overflow: 'hidden',
  },
  acquiredCard: {
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 3,
    elevation: 1,
  },
  unacquiredCard: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.97 }],
  },
  areaBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    maxWidth: '72%',
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 5,
    borderWidth: 0.5,
    zIndex: 1,
  },
  areaBadgeText: {
    fontSize: 9,
    fontWeight: '600',
    lineHeight: 12,
  },
  acquiredCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
    marginTop: 6,
    overflow: 'hidden',
  },
  badgeImage: {
    width: '100%',
    height: '100%',
  },
  fallbackEmoji: {
    fontSize: 20,
  },
  unacquiredCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  textBlock: {
    marginTop: 6,
    width: '100%',
    alignItems: 'center',
  },
  acquiredName: {
    fontSize: 11.5,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 15.5,
  },
  acquiredDate: {
    fontSize: 9.5,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 2,
  },
  unacquiredName: {
    fontSize: 11.5,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 15.5,
  },
  unacquiredSubtitle: {
    fontSize: 9.5,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 2,
  },
});
