import { memo, useMemo } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { AvatarCompositeView } from '@/components/avatar/AvatarCompositeView';
import { useI18n } from '@/i18n';
import { buildThumbnailLayers } from '@/lib/avatar-api';

export interface AvatarPartCardProps {
  name: string;
  imagePath: string | null;
  unlocked: boolean;
  isApplied: boolean;
  isPreview: boolean;
  unlockConditionText?: string;
  disabled?: boolean;
  onPress?: () => void;
  onLockedPress?: () => void;
}

/**
 * Individual avatar part card reproducing Web `renderAvatarGrid` (`html/script/avatar/script.js`
 * lines 429-501) and `html/css/mypage/style.css` (lines 1782-1875):
 * - Unlocked: interactive card with 66x88 composited thumbnail (`base_front` + part image),
 *   green `着用中` badge when currently saved, blue selection border/tint when previewed.
 * - Locked: non-interactive dashed card with black 35%-opacity silhouette, part name, and
 *   acquisition hint (`LvNで解放` / `バッジN個で解放` / `ガチャで入手` / `N月限定`).
 */
export const AvatarPartCard = memo(function AvatarPartCard({
  name,
  imagePath,
  unlocked,
  isApplied,
  isPreview,
  unlockConditionText,
  disabled = false,
  onPress,
  onLockedPress,
}: AvatarPartCardProps) {
  const isDark = useColorScheme() === 'dark';
  const { t } = useI18n();

  const thumbLayers = useMemo(() => buildThumbnailLayers(imagePath), [imagePath]);

  const thumbBackground = isDark ? '#E2E8F0' : '#FFFFFF';

  if (!unlocked) {
    return (
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityState={{ disabled: true }}
        accessibilityLabel={
          unlockConditionText
            ? t('avatar.lockedWithCondA11y', { name, cond: unlockConditionText })
            : t('avatar.lockedA11y', { name })
        }
        onPress={onLockedPress}
        style={[
          styles.cardBase,
          styles.lockedCard,
          {
            backgroundColor: isDark ? 'rgba(30, 41, 59, 0.7)' : '#F8F9FF',
            borderColor: isDark ? '#475569' : '#CBD5E1',
          },
        ]}
      >
        <View style={[styles.thumbFrame, { backgroundColor: thumbBackground }]}>
          <AvatarCompositeView layers={thumbLayers} locked />
        </View>
        <Text
          numberOfLines={1}
          ellipsizeMode="tail"
          style={[styles.cardName, { color: isDark ? '#94A3B8' : '#45464E' }]}
        >
          {name}
        </Text>
        {unlockConditionText ? (
          <Text
            style={[styles.unlockCond, { color: isDark ? '#94A3B8' : '#64748B' }]}
          >
            {unlockConditionText}
          </Text>
        ) : null}
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: isPreview, disabled }}
      accessibilityLabel={`${name}${isApplied ? ` ${t('avatar.equippedBadge')}` : ''}${isPreview ? t('avatar.selectedA11y') : ''}`}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.cardBase,
        styles.unlockedCard,
        {
          backgroundColor: isPreview
            ? isDark
              ? '#1E3A5F'
              : '#EFF4FF'
            : isDark
              ? '#1E293B'
              : '#FFFFFF',
          borderColor: isPreview
            ? isDark
              ? '#3B82F6'
              : '#0051D5'
            : isDark
              ? '#334155'
              : 'rgba(226, 232, 240, 0.9)',
        },
        isPreview && styles.selectedCard,
        pressed && !disabled && styles.pressed,
      ]}
    >
      {isApplied ? (
        <View style={styles.equippedBadge}>
          <Text style={styles.equippedBadgeText}>{t('avatar.equippedBadge')}</Text>
        </View>
      ) : null}

      <View style={[styles.thumbFrame, { backgroundColor: thumbBackground }]}>
        <AvatarCompositeView layers={thumbLayers} />
      </View>

      <Text
        numberOfLines={1}
        ellipsizeMode="tail"
        style={[styles.cardName, { color: isDark ? '#F1F5F9' : '#0B1C30' }]}
      >
        {name}
      </Text>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  cardBase: {
    flex: 1,
    position: 'relative',
    borderWidth: 1.5,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 6,
  },
  unlockedCard: {},
  selectedCard: {
    shadowColor: '#0051D5',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  lockedCard: {
    borderStyle: 'dashed',
  },
  pressed: {
    opacity: 0.84,
    transform: [{ scale: 0.98 }],
  },
  equippedBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: '#059669',
    zIndex: 2,
  },
  equippedBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 12,
  },
  thumbFrame: {
    width: 66,
    height: 88,
    borderRadius: 10,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardName: {
    width: '100%',
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  unlockCond: {
    fontSize: 10,
    fontWeight: '600',
    lineHeight: 13,
    textAlign: 'center',
  },
});
