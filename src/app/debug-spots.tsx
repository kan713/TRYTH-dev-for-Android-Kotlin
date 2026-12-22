import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput,
  useColorScheme, View,
} from 'react-native';

import {
  DebugSpotPinEditor, reasonText, statusKeys,
} from '@/components/mypage/DebugSpotPinEditor';
import { useDebugSpots, useDebugState } from '@/hooks/use-debug';
import { useI18n } from '@/i18n';
import { isStoreBuild } from '@/lib/build-channel';
import type { DebugSpotFlagStatus, DebugSpotItem, DebugSpotVerdict } from '@/lib/debug-api';

const statuses = Object.keys(statusKeys) as DebugSpotFlagStatus[];

/** Mount spot queries only for registered staging users with debug mode on. */
export default function DebugSpotsScreen() {
  const state = useDebugState();
  const { t } = useI18n();
  const dark = useColorScheme() === 'dark';
  if (isStoreBuild() || !state.isSuccess || !state.data.registered || !state.data.on) {
    return (
      <View style={styles.center}>
        {state.isLoading && <ActivityIndicator />}
        <Text style={{ color: dark ? '#fff' : '#172033' }}>
          {t('mypage.debugSpotsUnavailable')}
        </Text>
      </View>
    );
  }
  return <SpotList />;
}

function SpotList() {
  const { t } = useI18n();
  const dark = useColorScheme() === 'dark';
  const ink = { color: dark ? '#f1f5f9' : '#172033' };
  const [selected, setSelected] = useState<DebugSpotItem>();
  const closeEditor = useCallback(() => setSelected(undefined), []);
  const [scope, setScope] = useState<'all' | 'flagged' | DebugSpotVerdict>('all');
  const [status, setStatus] = useState<DebugSpotFlagStatus>();
  const [q, setQ] = useState('');
  const [prefecture, setPrefecture] = useState('');
  const base = useDebugSpots({ flaggedOnly: true });
  const list = useDebugSpots({
    flaggedOnly: scope === 'flagged',
    verdict: scope === 'FAIL' || scope === 'WARN' ? scope : undefined,
    status, q, prefecture,
  });
  const prefectures = useMemo(() => {
    const names = base.data?.spots.flatMap(s => s.prefecture ? [s.prefecture] : []);
    return [...new Set(names)].sort();
  }, [base.data]);
  const summary = list.data?.summary ?? base.data?.summary;

  if (selected) {
    return <DebugSpotPinEditor spot={selected} onBack={closeEditor} />;
  }

  function chip(label: string, active: boolean, onPress: () => void) {
    return (
      <Pressable key={label} onPress={onPress} accessibilityRole="button"
        accessibilityState={{ selected: active }} style={[styles.chip, active && styles.active]}>
        <Text style={active ? styles.white : ink}>{label}</Text>
      </Pressable>
    );
  }

  function row({ item }: { item: DebugSpotItem }) {
    const { flag } = item;
    const fail = flag?.verdict === 'FAIL';
    const accent = fail ? '#bc3030' : '#925600';
    const backgroundColor = fail
      ? (dark ? '#451e28' : '#ffeded')
      : (dark ? '#403119' : '#fff6d5');
    return (
      <Pressable onPress={() => setSelected(item)} style={[
        styles.row, flag && { backgroundColor, borderLeftWidth: 4, borderLeftColor: accent },
      ]}>
        <Text style={[styles.bold, ink]}>{item.name} #{item.id}</Text>
        <Text style={ink}>{[item.prefecture, item.city, item.category].filter(Boolean).join(' · ')}</Text>
        {flag && (
          <>
            <View style={styles.group}>
              <Text style={[styles.badge, { backgroundColor: accent }]}>{flag.verdict}</Text>
              <Text style={ink}>{t(statusKeys[flag.status])}</Text>
            </View>
            {flag.reasons.length > 0 && (
              <View style={styles.reason}>
                <Text numberOfLines={1} style={[styles.shrink, ink]}>{reasonText(flag.reasons[0])}</Text>
                {flag.reasons.length > 1 && (
                  <Text style={ink}>{t('mypage.debugSpotsReasonsMore', { count: flag.reasons.length - 1 })}</Text>
                )}
              </View>
            )}
          </>
        )}
      </Pressable>
    );
  }

  return (
    <FlatList
      style={{ backgroundColor: dark ? '#0f172a' : '#fff' }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      data={list.data?.spots ?? []}
      keyExtractor={item => String(item.id)}
      renderItem={row}
      ListHeaderComponent={
        <View style={styles.header}>
          {summary && (
            <>
              <Text style={[styles.bold, ink]}>
                {t('mypage.debugSpotsSummaryTotal', { count: summary.total_spots })} ·{' '}
                {t('mypage.debugSpotsSummaryFlagged', { count: summary.flagged })}
              </Text>
              <Text style={ink}>
                {statuses.map(s => t(statusKeys[s]) + ' ' + summary.by_status[s]).join(' · ')}
              </Text>
            </>
          )}
          <View style={styles.group}>
            {chip(t('mypage.debugSpotsFilterAll'), scope === 'all', () => setScope('all'))}
            {chip(t('mypage.debugSpotsFilterFlagged'), scope === 'flagged', () => setScope('flagged'))}
            {chip('FAIL', scope === 'FAIL', () => setScope('FAIL'))}
            {chip('WARN', scope === 'WARN', () => setScope('WARN'))}
          </View>
          <View style={styles.group}>
            {chip(t('mypage.debugSpotsFilterStatusAny'), !status, () => setStatus(undefined))}
            {statuses.map(s => chip(t(statusKeys[s]), s === status, () => setStatus(s)))}
          </View>
          <TextInput style={[styles.input, ink]} value={q} onChangeText={setQ}
            placeholderTextColor={dark ? '#94a3b8' : '#64748b'}
            placeholder={t('mypage.debugSpotsSearchPlaceholder')} />
          <ScrollView horizontal contentContainerStyle={styles.reason} keyboardShouldPersistTaps="handled">
            {chip(t('mypage.debugSpotsPrefectureAll'), !prefecture, () => setPrefecture(''))}
            {prefectures.map(p => chip(p, p === prefecture, () => setPrefecture(p)))}
          </ScrollView>
          {(list.isError || base.isError) && <Text style={ink}>{t('mypage.debugSpotsLoadFailed')}</Text>}
        </View>
      }
      ListEmptyComponent={list.isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator />
          <Text style={ink}>{t('common.loading')}</Text>
        </View>
      ) : list.isError ? undefined : <Text style={ink}>{t('mypage.debugSpotsEmpty')}</Text>}
    />
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  content: { padding: 14, paddingBottom: 48, gap: 8 },
  header: { gap: 10, marginBottom: 10 },
  group: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  reason: { flexDirection: 'row', gap: 6 },
  shrink: { flexShrink: 1 },
  bold: { fontSize: 16, fontWeight: '700' },
  white: { color: '#fff' },
  chip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 20, borderWidth: 1, borderColor: '#8292a6' },
  active: { backgroundColor: '#116950', borderColor: '#116950' },
  input: { padding: 10, borderRadius: 8, borderWidth: 1, borderColor: '#8292a6' },
  row: { padding: 12, gap: 5, borderRadius: 8, borderBottomWidth: 1, borderBottomColor: '#8899aa55' },
  badge: { color: '#fff', fontWeight: '700', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
});
