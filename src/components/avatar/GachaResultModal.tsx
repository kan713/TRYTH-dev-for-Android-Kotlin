import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import {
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
import {
  GACHA_AVATAR_DUPLICATE_FALLBACK_COIN,
  isGachaAvatarResult,
  resolveGachaResultImageUrl,
} from '@/lib/items-gacha-api';
import type { GachaDrawResult } from '@/types/items-gacha';

export interface GachaResultModalProps {
  result: GachaDrawResult | null;
  onClose: () => void;
}

/**
 * Gacha result modal reproducing Web `html/avatar.html` (`#gachaResultModal`, lines 159-168),
 * `html/script/avatar/script.js` (`openGachaResultModal`, lines 955-990), and
 * `html/css/mypage/style.css` (lines 2208-2290):
 * - Avatar part result: preview image (if present), part name, and duplicate-conversion callout
 *   (`既に持っている衣装のため、{converted_coin || 50}コインに変換されました`) when `duplicate === true`.
 * - Item result: item name, quantity (`×N`), and overflow-conversion callout
 *   (`所持上限のため、{converted_coin}コインに変換されました`) when `converted_coin > 0`.
 */
export function GachaResultModal({ result, onClose }: GachaResultModalProps) {
  const isDark = useColorScheme() === 'dark';
  const { t } = useI18n();
  const imageKey = `${result?.code ?? ''}|${result?.image_path ?? ''}`;
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const imageFailed = failedImageKey === imageKey;

  const palette = useMemo(
    () => ({
      dialogBg: isDark ? '#1E293B' : '#FFFFFF',
      border: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      thumbBg: isDark ? '#E2E8F0' : '#F8F9FF',
      thumbBorder: isDark ? '#475569' : '#DBE1FF',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      secondary: isDark ? '#60A5FA' : '#0051D5',
      noteBg: isDark ? '#451A03' : '#FEF3C7',
      noteBorder: isDark ? '#B45309' : '#FDE68A',
      noteText: isDark ? '#FDE68A' : '#92400E',
      closeBg: isDark ? '#0F172A' : '#FFFFFF',
      closeBorder: isDark ? '#475569' : '#CBD5E1',
    }),
    [isDark]
  );

  if (!result) {
    return null;
  }

  const isAvatar = isGachaAvatarResult(result);
  const imageUri = isAvatar ? resolveGachaResultImageUrl(result.image_path) : null;
  const convertedCoin = Math.max(0, Number(result.converted_coin || 0));
  const quantity = Math.max(1, Number(result.quantity || 1));

  let conversionNote: string | null = null;
  if (isAvatar && result.duplicate === true) {
    conversionNote = t('gacha.duplicateNote', {
      coins: convertedCoin || GACHA_AVATAR_DUPLICATE_FALLBACK_COIN,
    });
  } else if (!isAvatar && convertedCoin > 0) {
    conversionNote = t('gacha.overflowNote', { coins: convertedCoin });
  }

  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Animated.View
          entering={FadeIn.duration(160)}
          style={[StyleSheet.absoluteFill, styles.backdrop]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('gacha.resultCloseA11y')}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <Animated.View
          entering={ZoomIn.duration(200)}
          accessibilityViewIsModal
          style={[
            styles.dialog,
            {
              backgroundColor: palette.dialogBg,
              borderColor: palette.border,
            },
          ]}
        >
          <Text style={[styles.title, { color: palette.textMain }]}>
            {t('gacha.resultTitle')}
          </Text>

          <ScrollView style={styles.bodyScroll} showsVerticalScrollIndicator={false}>
          <View style={styles.body}>
            {imageUri && !imageFailed ? (
              <View
                style={[
                  styles.thumbFrame,
                  {
                    backgroundColor: palette.thumbBg,
                    borderColor: palette.thumbBorder,
                  },
                ]}
              >
                <Image
                  source={{ uri: imageUri }}
                  contentFit="contain"
                  contentPosition="center"
                  cachePolicy="memory-disk"
                  onError={() => setFailedImageKey(imageKey)}
                  style={styles.thumbImage}
                  accessibilityLabel={result.name || result.code}
                />
              </View>
            ) : null}

            <Text style={[styles.resultName, { color: palette.textMain }]}>
              {result.name || result.code}
            </Text>

            {!isAvatar ? (
              <Text style={[styles.resultQty, { color: palette.secondary }]}>
                {`×${quantity}`}
              </Text>
            ) : null}

            {conversionNote ? (
              <View
                style={[
                  styles.noteBox,
                  {
                    backgroundColor: palette.noteBg,
                    borderColor: palette.noteBorder,
                  },
                ]}
              >
                <Text style={[styles.noteText, { color: palette.noteText }]}>
                  {conversionNote}
                </Text>
              </View>
            ) : null}
          </View>
          </ScrollView>

          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              onPress={onClose}
              style={({ pressed }) => [
                styles.closeButton,
                {
                  backgroundColor: palette.closeBg,
                  borderColor: palette.closeBorder,
                },
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.closeButtonText, { color: palette.textMain }]}>
                {t('common.close')}
              </Text>
            </Pressable>
          </View>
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
    backgroundColor: 'rgba(8, 21, 52, 0.55)',
  },
  dialog: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    gap: 14,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 20 },
    shadowOpacity: 0.28,
    shadowRadius: 40,
    elevation: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  bodyScroll: {
    flexGrow: 0,
  },
  body: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  thumbFrame: {
    width: 104,
    height: 104,
    borderRadius: 16,
    borderWidth: 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  resultName: {
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  resultQty: {
    fontSize: 16,
    fontWeight: '700',
  },
  noteBox: {
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 8,
    paddingHorizontal: 12,
    width: '100%',
  },
  noteText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
    textAlign: 'center',
  },
  actions: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButton: {
    minHeight: 38,
    paddingVertical: 6,
    paddingHorizontal: 24,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonText: {
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
