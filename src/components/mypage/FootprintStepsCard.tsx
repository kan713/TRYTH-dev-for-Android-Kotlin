import { SymbolView } from 'expo-symbols';
import { memo, useCallback, useMemo } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  useColorScheme,
  View,
} from 'react-native';

import type { FootprintPermissionNote } from '@/hooks/use-footprints';
import type { StepsStatus } from '@/hooks/use-steps';
import { useI18n } from '@/i18n';
import { formatDistanceM } from '@/lib/geo';

export interface FootprintStepsCardProps {
  status: StepsStatus;
  todaySteps: number;
  weekSteps: number;
  isRequestingPermission: boolean;
  onRequestPermission: () => void;
  footprintSupported: boolean;
  footprintEnabled: boolean;
  footprintBusy: boolean;
  todayDistanceM: number;
  footprintPermissionNote: FootprintPermissionNote;
  showDisclosureModal: boolean;
  showAlwaysUpgradeModal: boolean;
  onToggleFootprint: (nextValue: boolean) => void;
  onConfirmDisclosure: () => void;
  onCancelDisclosure: () => void;
  onConfirmAlwaysUpgrade: () => void;
  onDismissAlwaysUpgrade: () => void;
  onDeleteFootprintData: () => void;
  onOpenFootprintMap: () => void;
}

/**
 * My Page "Footprint & Steps" block (Phase 1 §2 slices 1 & 2).
 *
 * Placed directly under the progress block and above the cumulative achievements card.
 * - Slice 1: today's steps and this week's total (Monday 00:00 local -> now).
 * - Slice 2: today's distance, background footprint recording toggle with prominent
 *   disclosure / staged iOS Always-upgrade prompts, muted permission notes, and
 *   local footprint data deletion.
 */
export const FootprintStepsCard = memo(function FootprintStepsCard({
  status,
  todaySteps,
  weekSteps,
  isRequestingPermission,
  onRequestPermission,
  footprintSupported,
  footprintEnabled,
  footprintBusy,
  todayDistanceM,
  footprintPermissionNote,
  showDisclosureModal,
  showAlwaysUpgradeModal,
  onToggleFootprint,
  onConfirmDisclosure,
  onCancelDisclosure,
  onConfirmAlwaysUpgrade,
  onDismissAlwaysUpgrade,
  onDeleteFootprintData,
  onOpenFootprintMap,
}: FootprintStepsCardProps) {
  const isDark = useColorScheme() === 'dark';
  const { t, localeTag } = useI18n();

  const palette = useMemo(
    () => ({
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      borderLight: isDark ? '#334155' : 'rgba(226, 232, 240, 0.9)',
      tileBg: isDark ? '#0F172A' : '#F8FAFC',
      tileBorder: isDark ? '#334155' : '#E2E8F0',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      textMuted: isDark ? '#94A3B8' : '#64748B',
      secondary: isDark ? '#3B82F6' : '#0051D5',
      switchTrackOff: isDark ? '#475569' : '#CBD5E1',
      switchTrackOn: isDark ? '#22C55E' : '#15803D',
      modalOverlay: 'rgba(15, 23, 42, 0.55)',
      modalBg: isDark ? '#1E293B' : '#FFFFFF',
      modalBorder: isDark ? '#334155' : '#E2E8F0',
    }),
    [isDark]
  );

  const safeDistanceM =
    typeof todayDistanceM === 'number' && Number.isFinite(todayDistanceM) && todayDistanceM > 0
      ? todayDistanceM
      : 0;
  const formattedDistance = formatDistanceM(safeDistanceM);

  const handleDeletePress = useCallback(() => {
    if (footprintBusy) return;
    Alert.alert(
      t('mypage.footprintDeleteConfirmTitle'),
      t('mypage.footprintDeleteConfirmBody'),
      [
        { text: t('mypage.footprintDeleteCancelBtn'), style: 'cancel' },
        {
          text: t('mypage.footprintDeleteConfirmBtn'),
          style: 'destructive',
          onPress: onDeleteFootprintData,
        },
      ]
    );
  }, [footprintBusy, onDeleteFootprintData, t]);

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: palette.cardBg,
          borderColor: palette.cardBorder,
        },
      ]}
    >
      <View style={[styles.header, { borderBottomColor: palette.borderLight }]}>
        <Text style={[styles.title, { color: palette.textMain }]}>
          {t('mypage.stepsTitle')}
        </Text>
      </View>

      {status === 'loading' ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={t('common.loadingA11y')}
          style={styles.centeredBox}
        >
          <ActivityIndicator size="small" color={palette.secondary} />
          <Text style={[styles.mutedText, { color: palette.textSub }]}>
            {t('common.loading')}
          </Text>
        </View>
      ) : status === 'unavailable' ? (
        <View
          style={[
            styles.mutedBox,
            {
              backgroundColor: palette.tileBg,
              borderColor: palette.tileBorder,
            },
          ]}
        >
          <Text style={[styles.mutedText, { color: palette.textSub }]}>
            {t('mypage.stepsUnavailable')}
          </Text>
        </View>
      ) : status === 'needs_permission' ? (
        <View
          style={[
            styles.mutedBox,
            {
              backgroundColor: palette.tileBg,
              borderColor: palette.tileBorder,
            },
          ]}
        >
          <Text style={[styles.mutedText, { color: palette.textSub }]}>
            {t('mypage.stepsPermissionPrompt')}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mypage.stepsPermissionBtn')}
            accessibilityState={{
              disabled: isRequestingPermission,
              busy: isRequestingPermission,
            }}
            disabled={isRequestingPermission}
            onPress={onRequestPermission}
            style={({ pressed }) => [
              styles.permissionBtn,
              { backgroundColor: palette.secondary },
              isRequestingPermission && styles.disabled,
              pressed && !isRequestingPermission && styles.pressed,
            ]}
          >
            {isRequestingPermission ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.permissionBtnText}>
                {t('mypage.stepsPermissionBtn')}
              </Text>
            )}
          </Pressable>
        </View>
      ) : (
        <View style={styles.statsRow}>
          <View
            accessible
            accessibilityLabel={`${t('mypage.stepsTodayLabel')} ${t('mypage.stepsValue', {
              count: todaySteps.toLocaleString(localeTag),
            })}`}
            style={[
              styles.statTile,
              {
                backgroundColor: palette.tileBg,
                borderColor: palette.tileBorder,
              },
            ]}
          >
            <Text style={[styles.statLabel, { color: palette.textSub }]}>
              {t('mypage.stepsTodayLabel')}
            </Text>
            <Text
              style={[styles.statValue, { color: palette.textMain }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {t('mypage.stepsValue', {
                count: todaySteps.toLocaleString(localeTag),
              })}
            </Text>
          </View>

          <View
            accessible
            accessibilityLabel={`${t('mypage.stepsWeekLabel')} ${t('mypage.stepsValue', {
              count: weekSteps.toLocaleString(localeTag),
            })}`}
            style={[
              styles.statTile,
              {
                backgroundColor: palette.tileBg,
                borderColor: palette.tileBorder,
              },
            ]}
          >
            <Text style={[styles.statLabel, { color: palette.textSub }]}>
              {t('mypage.stepsWeekLabel')}
            </Text>
            <Text
              style={[styles.statValue, { color: palette.textMain }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {t('mypage.stepsValue', {
                count: weekSteps.toLocaleString(localeTag),
              })}
            </Text>
          </View>
        </View>
      )}

      {footprintSupported ? (
        <View style={[styles.footprintSection, { borderTopColor: palette.borderLight }]}>
          <View
            accessible
            accessibilityLabel={`${t('mypage.footprintDistanceTodayLabel')} ${formattedDistance}`}
            style={[
              styles.footprintRow,
              {
                backgroundColor: palette.tileBg,
                borderColor: palette.tileBorder,
              },
            ]}
          >
            <Text style={[styles.rowLabel, { color: palette.textSub }]}>
              {t('mypage.footprintDistanceTodayLabel')}
            </Text>
            <Text style={[styles.distanceValue, { color: palette.textMain }]}>
              {formattedDistance}
            </Text>
          </View>

          <View
            style={[
              styles.footprintRow,
              {
                backgroundColor: palette.tileBg,
                borderColor: palette.tileBorder,
              },
            ]}
          >
            <Text style={[styles.rowLabel, { color: palette.textMain }]}>
              {t('mypage.footprintToggleLabel')}
            </Text>
            <Switch
              accessibilityLabel={t('mypage.footprintToggleLabel')}
              value={footprintEnabled}
              disabled={footprintBusy}
              onValueChange={onToggleFootprint}
              trackColor={{
                false: palette.switchTrackOff,
                true: palette.switchTrackOn,
              }}
              thumbColor="#FFFFFF"
            />
          </View>

          {footprintPermissionNote === 'incomplete' ? (
            <View
              style={[
                styles.noteBox,
                {
                  backgroundColor: palette.tileBg,
                  borderColor: palette.tileBorder,
                },
              ]}
            >
              <Text style={[styles.noteText, { color: palette.textSub }]}>
                {t('mypage.footprintPermissionIncompleteNote')}
              </Text>
            </View>
          ) : footprintPermissionNote === 'denied' ? (
            <View
              style={[
                styles.noteBox,
                {
                  backgroundColor: palette.tileBg,
                  borderColor: palette.tileBorder,
                },
              ]}
            >
              <Text style={[styles.noteText, { color: palette.textSub }]}>
                {t('mypage.footprintPermissionDeniedNote')}
              </Text>
            </View>
          ) : null}

          <View style={styles.deleteRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('mypage.footprintDeleteBtn')}
              accessibilityState={{ disabled: footprintBusy }}
              disabled={footprintBusy}
              onPress={handleDeletePress}
              hitSlop={8}
              style={({ pressed }) => [
                styles.deleteButton,
                footprintBusy && styles.disabled,
                pressed && !footprintBusy && styles.pressed,
              ]}
            >
              <Text style={[styles.deleteButtonText, { color: palette.textMuted }]}>
                {t('mypage.footprintDeleteBtn')}
              </Text>
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('mypage.footprintMapLink')}
            onPress={onOpenFootprintMap}
            style={({ pressed }) => [
              styles.mapLinkRow,
              {
                backgroundColor: palette.tileBg,
                borderColor: palette.tileBorder,
              },
              pressed && styles.pressed,
            ]}
          >
            <Text style={[styles.mapLinkText, { color: palette.textMain }]}>
              {t('mypage.footprintMapLink')}
            </Text>
            <SymbolView
              name={{
                ios: 'chevron.right',
                android: 'chevron_right',
                web: 'chevron_right',
              }}
              tintColor={palette.textMuted}
              size={16}
            />
          </Pressable>
        </View>
      ) : null}

      {/* Prominent disclosure modal (shown before any system location permission dialog) */}
      <Modal
        visible={showDisclosureModal}
        transparent
        animationType="fade"
        onRequestClose={onCancelDisclosure}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: palette.modalOverlay }]}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: palette.modalBg,
                borderColor: palette.modalBorder,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: palette.textMain }]}>
              {t('mypage.footprintDisclosureTitle')}
            </Text>
            <Text style={[styles.modalBody, { color: palette.textSub }]}>
              {t('mypage.footprintDisclosureBody')}
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('mypage.footprintDisclosureAgree')}
                onPress={onConfirmDisclosure}
                style={({ pressed }) => [
                  styles.modalPrimaryBtn,
                  { backgroundColor: palette.secondary },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.modalPrimaryBtnText}>
                  {t('mypage.footprintDisclosureAgree')}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('mypage.footprintDisclosureCancel')}
                onPress={onCancelDisclosure}
                style={({ pressed }) => [
                  styles.modalSecondaryBtn,
                  { borderColor: palette.tileBorder, backgroundColor: palette.tileBg },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.modalSecondaryBtnText, { color: palette.textMain }]}>
                  {t('mypage.footprintDisclosureCancel')}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* iOS staged Always-upgrade explanation modal */}
      <Modal
        visible={showAlwaysUpgradeModal}
        transparent
        animationType="fade"
        onRequestClose={onDismissAlwaysUpgrade}
      >
        <View style={[styles.modalBackdrop, { backgroundColor: palette.modalOverlay }]}>
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: palette.modalBg,
                borderColor: palette.modalBorder,
              },
            ]}
          >
            <Text style={[styles.modalTitle, { color: palette.textMain }]}>
              {t('mypage.footprintAlwaysTitle')}
            </Text>
            <Text style={[styles.modalBody, { color: palette.textSub }]}>
              {t('mypage.footprintAlwaysBody')}
            </Text>
            <View style={styles.modalActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('mypage.footprintAlwaysUpgradeBtn')}
                onPress={onConfirmAlwaysUpgrade}
                style={({ pressed }) => [
                  styles.modalPrimaryBtn,
                  { backgroundColor: palette.secondary },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.modalPrimaryBtnText}>
                  {t('mypage.footprintAlwaysUpgradeBtn')}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('mypage.footprintAlwaysKeepWhenInUseBtn')}
                onPress={onDismissAlwaysUpgrade}
                style={({ pressed }) => [
                  styles.modalSecondaryBtn,
                  { borderColor: palette.tileBorder, backgroundColor: palette.tileBg },
                  pressed && styles.pressed,
                ]}
              >
                <Text style={[styles.modalSecondaryBtnText, { color: palette.textMain }]}>
                  {t('mypage.footprintAlwaysKeepWhenInUseBtn')}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 14,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
  },
  centeredBox: {
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  mutedBox: {
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 16,
    paddingHorizontal: 14,
    alignItems: 'center',
    gap: 12,
  },
  mutedText: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  permissionBtn: {
    minHeight: 38,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statTile: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 6,
  },
  statLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '700',
  },
  footprintSection: {
    borderTopWidth: 1,
    paddingTop: 14,
    gap: 10,
  },
  footprintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  rowLabel: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  distanceValue: {
    fontSize: 18,
    fontWeight: '700',
  },
  noteBox: {
    borderRadius: 10,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  noteText: {
    fontSize: 12,
    lineHeight: 18,
  },
  deleteRow: {
    alignItems: 'flex-end',
    paddingTop: 2,
  },
  deleteButton: {
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  deleteButtonText: {
    fontSize: 12,
    fontWeight: '500',
    textDecorationLine: 'underline',
  },
  mapLinkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  mapLinkText: {
    fontSize: 14,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    gap: 14,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  modalBody: {
    fontSize: 13,
    lineHeight: 20,
  },
  modalActions: {
    gap: 10,
    marginTop: 4,
  },
  modalPrimaryBtn: {
    minHeight: 42,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalPrimaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  modalSecondaryBtn: {
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSecondaryBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.6,
  },
});
