import { Image } from 'expo-image';
import { memo, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { useI18n } from '@/i18n';
import type { FacilityItem } from '@/types/facilities';

export interface FacilityCardProps {
  facility: FacilityItem;
  onOpenDetail: (facilityId: number) => void;
  onOpenMap: (facility: FacilityItem) => void;
}

/**
 * Facility directory card reproducing Web `html/kankoupage.html` (lines 840-905):
 * - Top visual banner (`h-32` / 128pt): DB badge thumbnail (or future Slice 3 enriched photo)
 *   with `📍` fallback, top-left area pill, top-right acquired status pill (`✅ 獲得済` / `未獲得`)
 * - Body: icon + spot name, 3-line description (`extract`), up to 3 `#tag` pills
 * - Footer actions: `ℹ️ 詳細` (opens detail modal) and `📍 マップで見る` (jumps to Map tab)
 */
export const FacilityCard = memo(function FacilityCard({
  facility,
  onOpenDetail,
  onOpenMap,
}: FacilityCardProps) {
  const isDark = useColorScheme() === 'dark';
  const { t } = useI18n();
  const [enrichedThumbFailed, setEnrichedThumbFailed] = useState(false);
  const [badgeImageFailed, setBadgeImageFailed] = useState(false);

  const enrichedThumb = facility.enrichment?.thumbnailUrl ?? null;
  const useEnrichedThumb = Boolean(enrichedThumb) && !enrichedThumbFailed;
  const thumbnailUri = useEnrichedThumb
    ? enrichedThumb
    : !badgeImageFailed
      ? facility.badgeImageUrl
      : null;
  const isPhotoThumbnail = useEnrichedThumb;
  const displayExtract = facility.enrichment?.extract || facility.extract;

  useEffect(() => {
    setEnrichedThumbFailed(false);
  }, [facility.id, enrichedThumb]);

  useEffect(() => {
    setBadgeImageFailed(false);
  }, [facility.id, facility.badgeImageUrl]);

  const visibleTags = facility.tagList.slice(0, 3);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
          borderColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('facilities.cardOpenDetailA11y', { name: facility.name })}
        onPress={() => onOpenDetail(facility.id)}
        style={({ pressed }) => [styles.bodyPressable, pressed && styles.cardBodyPressed]}
      >
        {/* Top visual & status overlay */}
        <View
          style={[
            styles.thumbBox,
            { backgroundColor: isDark ? '#064E3B' : '#ECFDF5' },
          ]}
        >
          {thumbnailUri ? (
            <Image
              source={{ uri: thumbnailUri }}
              contentFit={isPhotoThumbnail ? 'cover' : 'contain'}
              cachePolicy="memory-disk"
              transition={180}
              onError={() => {
                if (useEnrichedThumb) {
                  setEnrichedThumbFailed(true);
                } else {
                  setBadgeImageFailed(true);
                }
              }}
              style={isPhotoThumbnail ? styles.thumbImageFull : styles.thumbImageBadge}
              accessibilityLabel={facility.name}
            />
          ) : (
            <Text style={styles.thumbFallbackIcon}>{facility.icon || '📍'}</Text>
          )}

          {facility.areaBadgeLabel.length > 0 ? (
            <View
              style={[
                styles.areaBadge,
                {
                  backgroundColor: isDark
                    ? 'rgba(15, 23, 42, 0.88)'
                    : 'rgba(255, 255, 255, 0.92)',
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  styles.areaBadgeText,
                  { color: isDark ? '#E2E8F0' : '#334155' },
                ]}
              >
                {facility.areaBadgeLabel}
              </Text>
            </View>
          ) : null}

          <View
            style={[
              styles.statusBadge,
              facility.isAcquired
                ? styles.statusBadgeAcquired
                : styles.statusBadgeUnacquired,
            ]}
          >
            <Text style={styles.statusBadgeText}>
              {facility.isAcquired
                ? t('facilities.statusAcquiredShort')
                : t('common.uncollected')}
            </Text>
          </View>
        </View>

        {/* Name, description, tags */}
        <View style={styles.content}>
          <Text
            style={[
              styles.title,
              { color: isDark ? '#F8FAFC' : '#0F172A' },
            ]}
          >
            {facility.icon} {facility.name}
          </Text>

          <Text
            numberOfLines={3}
            style={[
              styles.description,
              { color: isDark ? '#CBD5E1' : '#475569' },
            ]}
          >
            {displayExtract}
          </Text>

          {visibleTags.length > 0 ? (
            <View style={styles.tagsRow}>
              {visibleTags.map((tag, idx) => (
                <View
                  key={`${tag}-${idx}`}
                  style={[
                    styles.tagPill,
                    { backgroundColor: isDark ? '#334155' : '#F1F5F9' },
                  ]}
                >
                  <Text
                    style={[
                      styles.tagText,
                      { color: isDark ? '#CBD5E1' : '#475569' },
                    ]}
                  >
                    #{tag}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      </Pressable>

      {/* Bottom action buttons (詳細 / マップで見る) */}
      <View
        style={[
          styles.actionsRow,
          { borderTopColor: isDark ? '#334155' : '#F1F5F9' },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('facilities.cardDetailA11y', { name: facility.name })}
          onPress={() => onOpenDetail(facility.id)}
          style={({ pressed }) => [
            styles.detailButton,
            {
              backgroundColor: isDark ? '#064E3B' : '#E8F3EE',
            },
            pressed && styles.buttonPressed,
          ]}
        >
          <Text
            style={[
              styles.detailButtonText,
              { color: isDark ? '#6EE7B7' : '#13805B' },
            ]}
          >
            {t('facilities.cardDetailBtn')}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('facilities.cardMapA11y', { name: facility.name })}
          onPress={() => onOpenMap(facility)}
          style={({ pressed }) => [
            styles.mapButton,
            { backgroundColor: isDark ? '#059669' : '#13805B' },
            pressed && styles.buttonPressed,
          ]}
        >
          <Text style={styles.mapButtonText}>{t('facilities.cardMapBtn')}</Text>
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'space-between',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  bodyPressable: {
    flex: 1,
  },
  cardBodyPressed: {
    opacity: 0.92,
  },
  thumbBox: {
    height: 128,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  thumbImageFull: {
    width: '100%',
    height: '100%',
  },
  thumbImageBadge: {
    width: 96,
    height: 96,
  },
  thumbFallbackIcon: {
    fontSize: 38,
  },
  areaBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    maxWidth: '62%',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 9999,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 1,
  },
  areaBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  statusBadgeAcquired: {
    backgroundColor: '#059669',
  },
  statusBadgeUnacquired: {
    backgroundColor: 'rgba(30, 41, 59, 0.78)',
  },
  statusBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  content: {
    padding: 14,
  },
  title: {
    fontSize: 15.5,
    fontWeight: '800',
    lineHeight: 21,
    marginBottom: 6,
  },
  description: {
    fontSize: 12.5,
    lineHeight: 18.5,
    marginBottom: 10,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
  },
  tagPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tagText: {
    fontSize: 10.5,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
  },
  detailButton: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailButtonText: {
    fontSize: 12,
    fontWeight: '800',
  },
  mapButton: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  buttonPressed: {
    opacity: 0.82,
  },
});
