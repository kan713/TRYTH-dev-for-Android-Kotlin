import { SymbolView } from 'expo-symbols';
import { memo } from 'react';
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
import type { LpUpdateEntry } from '@/types/lp';

export interface VersionHistoryModalProps {
  visible: boolean;
  updates: readonly LpUpdateEntry[];
  onClose: () => void;
}

/**
 * Full version history modal reproducing `#version-history-modal` in `html/index.html`
 * (lines 558-578) and `renderUpdates` in `html/script/lp/app-store.js` (lines 386-401).
 */
export const VersionHistoryModal = memo(function VersionHistoryModal({
  visible,
  updates,
  onClose,
}: VersionHistoryModalProps) {
  const isDark = useColorScheme() === 'dark';
  const { t, pickLocalized } = useI18n();

  if (!visible) {
    return null;
  }

  const dialogBg = isDark ? '#1E293B' : '#FFFFFF';
  const border = isDark ? '#334155' : '#E5E5EA';
  const textMain = isDark ? '#F1F5F9' : '#181D17';
  const textSub = isDark ? '#94A3B8' : '#636366';
  const closeBg = isDark ? '#334155' : '#F2F2F7';
  const pillBg = isDark ? '#064E3B' : '#DCFCE7';
  const pillText = isDark ? '#86EFAC' : '#003916';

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
          entering={FadeIn.duration(150)}
          style={[StyleSheet.absoluteFill, styles.backdrop]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.closeModal')}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
        </Animated.View>

        <Animated.View
          entering={ZoomIn.duration(170)}
          accessibilityViewIsModal
          style={[
            styles.dialog,
            { backgroundColor: dialogBg, borderColor: border },
          ]}
        >
          <View style={[styles.header, { borderBottomColor: border }]}>
            <Text style={[styles.title, { color: textMain }]}>
              {t('lp.versionHistory')}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => [
                styles.closeBtn,
                { backgroundColor: closeBg },
                pressed && styles.pressed,
              ]}
            >
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                tintColor={textSub}
                size={13}
              />
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator
          >
            {updates.length === 0 ? (
              <Text style={[styles.emptyText, { color: textSub }]}>
                {t('lp.emptyUpdates')}
              </Text>
            ) : (
              updates.map((entry, idx) => {
                const dateText = pickLocalized(entry.date);
                const summaryText = pickLocalized(entry.summary);
                const highlights = Array.isArray(entry.highlights)
                  ? entry.highlights.map((item) => pickLocalized(item)).filter(Boolean)
                  : [];

                return (
                  <View
                    key={`${entry.version}-${idx}`}
                    style={[
                      styles.entryBlock,
                      idx > 0 && [styles.entryDivider, { borderTopColor: border }],
                    ]}
                  >
                    <View style={styles.entryHeaderRow}>
                      <View style={styles.versionGroup}>
                        <Text style={[styles.versionLabel, { color: textSub }]}>
                          {t('lp.versionPrefix', { version: entry.version })}
                        </Text>
                        {entry.isNew === true ? (
                          <View style={[styles.latestPill, { backgroundColor: pillBg }]}>
                            <Text style={[styles.latestPillText, { color: pillText }]}>
                              {t('lp.latestBadge')}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      {dateText ? (
                        <Text style={[styles.dateText, { color: textSub }]}>
                          {dateText}
                        </Text>
                      ) : null}
                    </View>

                    {summaryText ? (
                      <Text style={[styles.summaryText, { color: textMain }]}>
                        {summaryText}
                      </Text>
                    ) : null}

                    {highlights.length > 0 ? (
                      <View style={styles.highlightsList}>
                        {highlights.map((line, hIdx) => (
                          <View key={`h-${idx}-${hIdx}`} style={styles.highlightRow}>
                            <Text style={[styles.bullet, { color: textSub }]}>•</Text>
                            <Text style={[styles.highlightText, { color: textSub }]}>
                              {line}
                            </Text>
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  backdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  dialog: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '82%',
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.24,
    shadowRadius: 24,
    elevation: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.78,
  },
  scroll: {
    flexGrow: 0,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingVertical: 16,
    gap: 14,
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 16,
  },
  entryBlock: {
    gap: 6,
  },
  entryDivider: {
    borderTopWidth: 1,
    paddingTop: 14,
  },
  entryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  versionGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  versionLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  latestPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 9999,
  },
  latestPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  dateText: {
    fontSize: 12,
  },
  summaryText: {
    fontSize: 13.5,
    lineHeight: 20,
  },
  highlightsList: {
    marginTop: 4,
    gap: 4,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  bullet: {
    fontSize: 13,
    lineHeight: 19,
  },
  highlightText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 19,
  },
});
