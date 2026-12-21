import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { type ReactNode, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';

import { useI18n } from '@/i18n';
import { isValidWikipediaArticleUrl } from '@/lib/facilities-api';
import type { FacilityItem } from '@/types/facilities';

export interface FacilityDetailModalProps {
  facility: FacilityItem | null;
  onClose: () => void;
  onOpenMap: (facility: FacilityItem) => void;
  /**
   * Optional slot reserved for Slice 3's in-app MapLibre preview
   * (replacing Web's Google Maps `<iframe>` embed in `html/kankoupage.html:193-201`).
   */
  mapPreviewSlot?: ReactNode;
}

/**
 * Facility detail modal reproducing Web `html/kankoupage.html` (`#spot-map-modal`, lines 171-223 & 731-769)
 * using DB/API data:
 * - Header: icon, spot name, `category / shortArea`, close button
 * - Visual/Map-preview container: displays DB badge & location metadata in Slice 2d,
 *   and exposes `mapPreviewSlot` ready for Slice 3's in-app MapLibre replacement
 * - Summary box (`📍 スポット概要`): acquired status pill (`✅ バッジ獲得済み` / `🔒 未獲得スポット`),
 *   earned date (when available from canonical `get_user_badges.php`), DB description
 *   (ready for Slice 3 `facility.enrichment?.extract`), and tags
 * - Primary CTA: `📍 アプリ内マップでピンの場所を見る` -> jumps to Map tab focusing this spot
 */
export function FacilityDetailModal({
  facility,
  onClose,
  onOpenMap,
  mapPreviewSlot,
}: FacilityDetailModalProps) {
  const isDark = useColorScheme() === 'dark';
  const { t, formatBadgeName } = useI18n();
  const enrichedThumb = facility?.enrichment?.thumbnailUrl ?? null;
  const enrichedThumbKey = `${facility?.id ?? ''}|${enrichedThumb ?? ''}`;
  const badgeImageKey = `${facility?.id ?? ''}|${facility?.badgeImageUrl ?? ''}`;
  const [failedEnrichedThumbKey, setFailedEnrichedThumbKey] = useState<string | null>(null);
  const [failedBadgeImageKey, setFailedBadgeImageKey] = useState<string | null>(null);
  const enrichedThumbFailed = failedEnrichedThumbKey === enrichedThumbKey;
  const badgeImageFailed = failedBadgeImageKey === badgeImageKey;
  const useEnrichedThumb = Boolean(enrichedThumb) && !enrichedThumbFailed;
  const visualUri = useEnrichedThumb
    ? enrichedThumb
    : !badgeImageFailed
      ? (facility?.badgeImageUrl ?? null)
      : null;

  if (!facility) {
    return null;
  }

  const enrichedExtract = facility.enrichment?.extract?.trim() || null;
  const displayExtract = enrichedExtract || facility.extract;
  const isWikiSourced = Boolean(enrichedExtract);
  const wikiTitle = facility.enrichment?.title?.trim() || null;
  const rawWikiUrl = facility.enrichment?.url?.trim() || null;
  const wikiUrl = rawWikiUrl && isValidWikipediaArticleUrl(rawWikiUrl) ? rawWikiUrl : null;
  const showWikiAttribution = isWikiSourced && Boolean(wikiTitle) && Boolean(wikiUrl);

  const hasEarnedDate =
    facility.isAcquired &&
    facility.earnedDate !== null &&
    facility.earnedDate.length > 0 &&
    facility.earnedDate !== '獲得済み';
  const hasCoords = facility.lat !== null && facility.lng !== null;

  const handleOpenWikiUrl = async (url: string) => {
    if (!isValidWikipediaArticleUrl(url)) return;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert(t('common.error'), t('common.openLinkFailed', { label: 'Wikipedia' }));
    }
  };

  const handlePressOpenMap = () => {
    const target = facility;
    onClose();
    onOpenMap(target);
  };

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        {/* Backdrop */}
        <Animated.View
          entering={FadeIn.duration(160)}
          style={[StyleSheet.absoluteFill, styles.backdrop]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.closeModal')}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        {/* Dialog panel */}
        <Animated.View
          entering={ZoomIn.duration(180)}
          accessibilityViewIsModal
          style={[
            styles.panel,
            {
              backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
              borderColor: isDark ? '#334155' : '#E2E8F0',
            },
          ]}
        >
          {/* Header (matches kankoupage.html:175-188) */}
          <View
            style={[
              styles.header,
              {
                backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
                borderBottomColor: isDark ? '#334155' : '#F1F5F9',
              },
            ]}
          >
            <View style={styles.headerTitleGroup}>
              <Text style={styles.headerIcon}>{facility.icon || '📍'}</Text>
              <View style={styles.headerTextWrap}>
                <Text
                  numberOfLines={2}
                  style={[
                    styles.headerTitle,
                    { color: isDark ? '#F8FAFC' : '#0F172A' },
                  ]}
                >
                  {facility.name}
                </Text>
                {facility.detailAreaLabel.length > 0 ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.headerArea,
                      { color: isDark ? '#94A3B8' : '#64748B' },
                    ]}
                  >
                    {facility.detailAreaLabel}
                  </Text>
                ) : null}
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => [
                styles.closeButton,
                {
                  backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
                  borderColor: isDark ? '#334155' : '#E2E8F0',
                },
                pressed && styles.pressed,
              ]}
            >
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                tintColor={isDark ? '#CBD5E1' : '#475569'}
                size={14}
              />
            </Pressable>
          </View>

          {/* Body */}
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator
            bounces={false}
          >
            {/* Visual / Slice 3 in-app map preview container */}
            {mapPreviewSlot ? (
              <View
                style={[
                  styles.mapPreviewContainer,
                  {
                    backgroundColor: isDark ? '#0F172A' : '#F1F5F9',
                    borderColor: isDark ? '#334155' : '#E2E8F0',
                  },
                ]}
              >
                {mapPreviewSlot}
              </View>
            ) : (
              <View
                style={[
                  styles.badgeHeroBox,
                  {
                    backgroundColor: isDark ? '#064E3B' : '#ECFDF5',
                    borderColor: isDark ? '#059669' : '#D1FAE5',
                  },
                ]}
              >
                <View
                  style={[
                    styles.badgeFrame,
                    {
                      backgroundColor: isDark
                        ? 'rgba(15, 23, 42, 0.55)'
                        : 'rgba(255, 255, 255, 0.9)',
                      borderColor: facility.isAcquired
                        ? '#10B981'
                        : isDark
                          ? '#475569'
                          : '#CBD5E1',
                    },
                  ]}
                >
                  {visualUri ? (
                    <Image
                      source={{ uri: visualUri }}
                      contentFit={useEnrichedThumb ? 'cover' : 'contain'}
                      cachePolicy="memory-disk"
                      transition={180}
                      onError={() => {
                        if (useEnrichedThumb) {
                          setFailedEnrichedThumbKey(enrichedThumbKey);
                        } else {
                          setFailedBadgeImageKey(badgeImageKey);
                        }
                      }}
                      style={styles.badgeImage}
                      accessibilityLabel={formatBadgeName(facility.badgeName || facility.name)}
                    />
                  ) : (
                    <Text style={styles.badgeFallbackIcon}>{facility.icon || '📍'}</Text>
                  )}
                </View>

                <View style={styles.badgeHeroMeta}>
                  {facility.badgeName.length > 0 ? (
                    <Text
                      numberOfLines={2}
                      style={[
                        styles.badgeNameText,
                        { color: isDark ? '#ECFDF5' : '#064E3B' },
                      ]}
                    >
                      🏅 {facility.badgeName}
                    </Text>
                  ) : null}

                  {hasEarnedDate ? (
                    <Text
                      style={[
                        styles.heroSubText,
                        { color: isDark ? '#A7F3D0' : '#047857' },
                      ]}
                    >
                      {t('facilities.modalEarnedDate', { date: facility.earnedDate ?? '' })}
                    </Text>
                  ) : null}

                  {hasCoords ? (
                    <Text
                      style={[
                        styles.heroCoordText,
                        { color: isDark ? '#A7F3D0' : '#065F46' },
                      ]}
                    >
                      {t('facilities.modalCoords', {
                        lat: facility.lat!.toFixed(5),
                        lng: facility.lng!.toFixed(5),
                      })}
                    </Text>
                  ) : null}

                  <Text
                    style={[
                      styles.heroRadiusText,
                      { color: isDark ? '#6EE7B7' : '#047857' },
                    ]}
                  >
                    {t('spotCard.checkinRadius', { radius: facility.allowedRadiusM })}
                  </Text>
                </View>
              </View>
            )}

            {/* Spot summary card (matches kankoupage.html:204-212) */}
            <View
              style={[
                styles.summaryBox,
                {
                  backgroundColor: isDark ? '#0F172A' : '#F8FAFC',
                  borderColor: isDark ? '#334155' : 'rgba(226, 232, 240, 0.85)',
                },
              ]}
            >
              <View style={styles.summaryHeaderRow}>
                <Text
                  style={[
                    styles.summaryHeading,
                    { color: isDark ? '#34D399' : '#047857' },
                  ]}
                >
                  {t('facilities.modalSummaryTitle')}
                </Text>

                <View
                  style={[
                    styles.statusPill,
                    facility.isAcquired
                      ? {
                          backgroundColor: isDark ? '#064E3B' : '#D1FAE5',
                        }
                      : {
                          backgroundColor: isDark ? '#451A03' : '#FEF3C7',
                        },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusPillText,
                      facility.isAcquired
                        ? { color: isDark ? '#6EE7B7' : '#065F46' }
                        : { color: isDark ? '#FDE68A' : '#92400E' },
                    ]}
                  >
                    {facility.isAcquired
                      ? t('facilities.modalStatusAcquired')
                      : t('facilities.modalStatusUnacquired')}
                  </Text>
                </View>
              </View>

              <Text
                style={[
                  styles.summaryBody,
                  { color: isDark ? '#E2E8F0' : '#334155' },
                ]}
              >
                {displayExtract}
              </Text>

              {showWikiAttribution && wikiTitle && wikiUrl ? (
                <Pressable
                  accessibilityRole="link"
                  accessibilityLabel={t('facilities.wikiSourceAttribution', { title: wikiTitle })}
                  hitSlop={6}
                  onPress={(event) => {
                    event.stopPropagation();
                    void handleOpenWikiUrl(wikiUrl);
                  }}
                  style={({ pressed }) => [styles.wikiAttributionBtn, pressed && styles.pressed]}
                >
                  <Text
                    style={[
                      styles.wikiAttributionText,
                      { color: isDark ? '#94A3B8' : '#64748B' },
                    ]}
                  >
                    {t('facilities.wikiSourceAttribution', { title: wikiTitle })}
                  </Text>
                </Pressable>
              ) : null}

              {facility.tagList.length > 0 ? (
                <View style={styles.tagsRow}>
                  {facility.tagList.map((tag, idx) => (
                    <View
                      key={`${tag}-${idx}`}
                      style={[
                        styles.tagPill,
                        { backgroundColor: isDark ? '#1E293B' : '#E2E8F0' },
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

            {/* In-app map jump button (matches kankoupage.html:215-220) */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('facilities.modalOpenMapA11y', { name: facility.name })}
              onPress={handlePressOpenMap}
              style={({ pressed }) => [
                styles.openMapButton,
                { backgroundColor: isDark ? '#059669' : '#13805B' },
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.openMapButtonText}>
                {t('facilities.modalOpenMapBtn')}
              </Text>
            </Pressable>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  backdrop: {
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
  },
  panel: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '88%',
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.25,
    shadowRadius: 20,
    elevation: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  headerTitleGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  headerIcon: {
    fontSize: 20,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 15.5,
    fontWeight: '800',
    lineHeight: 21,
  },
  headerArea: {
    fontSize: 11.5,
    marginTop: 1,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    padding: 16,
    gap: 12,
  },
  mapPreviewContainer: {
    width: '100%',
    height: 220,
    borderRadius: 14,
    borderWidth: 1,
    overflow: 'hidden',
  },
  badgeHeroBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  badgeFrame: {
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    flexShrink: 0,
  },
  badgeImage: {
    width: '100%',
    height: '100%',
  },
  badgeFallbackIcon: {
    fontSize: 34,
  },
  badgeHeroMeta: {
    flex: 1,
    gap: 3,
    minWidth: 0,
  },
  badgeNameText: {
    fontSize: 13.5,
    fontWeight: '800',
    lineHeight: 19,
  },
  heroSubText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  heroCoordText: {
    fontSize: 11,
    fontWeight: '500',
  },
  heroRadiusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  summaryBox: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 13,
    gap: 8,
  },
  summaryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  summaryHeading: {
    fontSize: 12,
    fontWeight: '800',
  },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 9999,
  },
  statusPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  summaryBody: {
    fontSize: 13,
    lineHeight: 20,
  },
  wikiAttributionBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 2,
  },
  wikiAttributionText: {
    fontSize: 11.5,
    lineHeight: 16,
    textDecorationLine: 'underline',
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 2,
  },
  tagPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tagText: {
    fontSize: 11,
    fontWeight: '600',
  },
  openMapButton: {
    width: '100%',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#13805B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  openMapButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
});
