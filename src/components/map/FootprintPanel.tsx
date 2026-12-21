import { useMemo, useState } from 'react';
import { durations } from './useFootprintPlayback';
import { ActivityIndicator, PanResponder, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { formatLocalDateKey, getLocalStartOfDay } from '@/lib/steps';

import { localDate, resolvePeriodRange, type FootprintPeriod } from './footprintOverlayModel';
import type { useFootprintOverlay } from './useFootprintOverlay';

interface Props {
  top: number;
  footprints: ReturnType<typeof useFootprintOverlay>;
  spotsLoading: boolean;
}

export function FootprintPanel({ top, footprints, spotsLoading }: Props) {
  const { lang, t } = useI18n();
  const colors = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const { period, setPeriod, loading, overlay, selected, dismiss } = footprints;
  const { panelExpanded, setPanelExpanded } = footprints;
  const p = footprints.playback;
  const playing = p.status === 'playing';
  const [seekWidth, setSeekWidth] = useState(1);
  const { seekToFraction } = p;
  const responder = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: e => seekToFraction(e.nativeEvent.locationX / seekWidth),
    onPanResponderMove: e => seekToFraction(e.nativeEvent.locationX / seekWidth),
  });
  const date = p.datetime;
  const now = new Date();
  const today = formatLocalDateKey(now);
  const floor = getLocalStartOfDay(now);
  floor.setFullYear(now.getFullYear() - 1);
  const firstPointTs = overlay?.points[0]?.ts;
  const oldestTs = useMemo(() => {
    let oldest = firstPointTs ?? Infinity;
    for (const { visitDate } of overlay?.visitedItems ?? []) {
      if (visitDate && visitDate.getTime() < oldest) oldest = visitDate.getTime();
    }
    return oldest;
  }, [firstPointTs, overlay?.visitedItems]);
  const earliest = formatLocalDateKey(Number.isFinite(oldestTs) ? new Date(oldestTs) : floor);
  const range = resolvePeriodRange(period, now);
  const rangeStart = formatLocalDateKey(new Date(range.startTsMs));
  const startKey = rangeStart < earliest ? earliest : rangeStart;
  const endKey = formatLocalDateKey(new Date(range.endTsMs));
  const text = { color: colors.text };
  const surface = { backgroundColor: colors.backgroundElement, borderColor: colors.border };

  const playChip = (
    <Pressable accessibilityRole="button" style={[styles.chip, styles.active]}
      onPress={playing ? p.pause : p.play}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.caption, styles.white]}>
        {t(playing ? 'footprints.pause' : 'footprints.play')}
      </Text>
    </Pressable>
  );

  function choose(next: FootprintPeriod) {
    dismiss();
    setPeriod(next);
  }

  function dateRow(start: boolean) {
    const key = start ? startKey : endKey;
    const label = t(start ? 'footprints.startDate' : 'footprints.endDate');
    function step(delta: number) {
      const date = localDate(key);
      date.setDate(date.getDate() + delta);
      const next = formatLocalDateKey(date);
      const disabled = next < (start ? earliest : startKey) || next > (start ? endKey : today);
      return (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label + ' ' + t(delta < 0 ? 'footprints.prevDayA11y' : 'footprints.nextDayA11y')}
          disabled={disabled}
          onPress={() => choose({
            kind: 'custom',
            startKey: start ? next : startKey,
            endKey: start ? endKey : next,
          })}
          style={[styles.step, disabled && styles.disabled]}
        >
          <Text style={[text, styles.arrow]}>{delta < 0 ? '‹' : '›'}</Text>
        </Pressable>
      );
    }
    return (
      <View style={styles.row}>
        <Text style={[text, styles.label]}>{label}</Text>
        {step(-1)}
        <Text style={[text, styles.date]}>{key.replace(/-/g, '/')}</Text>
        {step(1)}
      </View>
    );
  }

  return (
    <View pointerEvents="box-none" style={[styles.container, { top }]}>
      <View style={[styles.panel, surface]}>
        <View style={styles.row}>
          {(['today', 'week', 'month', 'all'] as const).map((preset) => {
            const active = period.kind === 'preset' && period.preset === preset;
            return (
              <Pressable
                key={preset}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => choose({ kind: 'preset', preset })}
                style={[styles.chip, active && styles.active]}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit style={[styles.caption, active ? styles.white : text]}>
                  {t(`footprints.${preset}`)}
                </Text>
              </Pressable>
            );
          })}
          {!panelExpanded && p.available && date && playChip}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: panelExpanded }}
            accessibilityLabel={t(panelExpanded ? 'footprints.collapsePanel' : 'footprints.expandPanel')}
            onPress={() => setPanelExpanded(!panelExpanded)}
            style={styles.step}
          >
            <Text style={[text, styles.arrow]}>{panelExpanded ? '▴' : '▾'}</Text>
          </Pressable>
        </View>
        {panelExpanded && dateRow(true)}
        {panelExpanded && dateRow(false)}
        {panelExpanded && p.available && date && (
          <View>
            <View style={styles.row}>
              {playChip}
              {p.marker && (
                <Text style={[styles.date, text]}>
                  {formatLocalDateKey(date).replace(/-/g, '/')}
                  {p.mode === 'trajectory' && ' ' + date.toTimeString().slice(0, 5)}
                </Text>
              )}
            </View>
            {p.marker && (
              <>
                {p.mode === 'pin' && <Text style={[styles.caption, text]}>{t('footprints.pinPlayback')}</Text>}
                {p.inGap && <Text style={[styles.caption, text]}>{t('footprints.gap')}</Text>}
                <View style={styles.seek} onLayout={e => { setSeekWidth(e.nativeEvent.layout.width || 1); }}
                  {...responder.panHandlers}>
                  <View pointerEvents="none" style={[styles.track, { backgroundColor: colors.border }]}>
                    <View style={[styles.active, styles.thumb, { left: `${100 * p.fraction}%` }]} />
                  </View>
                </View>
                <View style={styles.row}>
                  {durations.map(seconds => (
                    <Pressable key={seconds} accessibilityRole="button"
                      accessibilityState={{ selected: seconds === p.duration }}
                      style={[styles.chip, seconds === p.duration && styles.active]}
                      onPress={() => p.setDuration(seconds)}>
                      <Text style={[styles.caption, seconds === p.duration ? styles.white : text]}>
                        {t(`footprints.duration${seconds}`)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {!p.following && (
                  <Pressable accessibilityRole="button" style={styles.chip} onPress={() => p.setFollowing(true)}>
                    <Text style={[styles.caption, text]}>{t('footprints.follow')}</Text>
                  </Pressable>
                )}
              </>
            )}
          </View>
        )}
        {panelExpanded && (loading || spotsLoading ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : !overlay?.points.length && !overlay?.visitedItems.length ? (
          <Text style={[text, styles.caption]}>{t('footprints.emptyPeriod')}</Text>
        ) : null)}
      </View>
      {selected ? (
        <View style={[styles.panel, surface, styles.row]}>
          <View style={styles.label}>
            <Text numberOfLines={2} style={[text, styles.name]}>✓ {selected.spot.name}</Text>
            {selected.visitDate ? (
              <Text style={[text, styles.caption]}>
                {t('footprints.visitDate', {
                  date: selected.visitDate.toLocaleDateString(lang, {
                    year: 'numeric', month: lang === 'en' ? 'short' : 'long', day: 'numeric',
                  }),
                })}
              </Text>
            ) : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} onPress={dismiss} style={styles.step}>
            <Text style={[text, styles.arrow]}>×</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  seek: { height: 32, justifyContent: 'center', marginHorizontal: 7 },
  track: { height: 4, borderRadius: 2 },
  thumb: { width: 14, height: 14, marginLeft: -7, marginTop: -5 },
  container: { position: 'absolute', left: 12, width: 268, maxWidth: '88%', maxHeight: '70%', gap: 6, zIndex: 15 },
  panel: { borderRadius: 12, borderWidth: 1, padding: 7 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 },
  chip: { borderRadius: 8, paddingHorizontal: 5, paddingVertical: 7, flexShrink: 1 },
  active: { backgroundColor: '#2563EB' },
  white: { color: '#FFFFFF' },
  caption: { fontSize: 12, fontWeight: '600' },
  label: { flex: 1, minWidth: 0, fontSize: 13 },
  date: { fontSize: 13, fontVariant: ['tabular-nums'] },
  step: { width: 36, height: 34, alignItems: 'center', justifyContent: 'center' },
  arrow: { fontSize: 22 },
  disabled: { opacity: 0.3 },
  name: { fontSize: 14, fontWeight: '700' },
});
