import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Linking, Pressable, StyleSheet, Text, useColorScheme, View,
} from 'react-native';

import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { fetchAnnouncements, markAnnouncementRead, type Announcement } from '@/lib/notifications-api';

export default function AnnouncementsScreen() {
  const { t } = useI18n();
  const colors = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const [items, setItems] = useState<Announcement[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useFocusEffect(useCallback(() => {
    let active = true;
    setFailed(false);
    void fetchAnnouncements().then(({ announcements }) => {
      if (active) setItems(announcements);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- upstream develop code; intentional (see V272_README.md)
  }, [attempt]));

  async function open(item: Announcement) {
    if (!item.is_read) {
      setItems((rows) => rows?.map((row) =>
        row.id === item.id ? { ...row, is_read: true } : row
      ));
      await markAnnouncementRead(item.id).catch(() => {
        setItems((rows) => rows?.map((row) => row.id === item.id ? item : row));
      });
    }
    if (!item.link_value) return;
    if (item.link_type === 'survey') {
      router.push({ pathname: '/survey', params: { id: item.link_value } });
    } else if (item.link_type === 'url') {
      await Linking.openURL(item.link_value).catch(() => Alert.alert(t('common.error')));
    }
  }

  if (failed) {
    return (
      <View style={styles.center}>
        <Text style={{ color: colors.error }}>{t('notifications.loadFailed')}</Text>
        <Pressable accessibilityRole="button" onPress={() => setAttempt((n) => n + 1)}>
          <Text style={{ color: colors.primary, padding: 14 }}>{t('common.retry')}</Text>
        </Pressable>
      </View>
    );
  }
  if (!items) return <ActivityIndicator style={styles.center} size="large" color={colors.primary} />;

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => String(item.id)}
      contentContainerStyle={items.length ? styles.list : styles.center}
      ListEmptyComponent={<Text style={{ color: colors.textSecondary }}>{t('notifications.empty')}</Text>}
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          onPress={() => void open(item)}
          style={({ pressed }) => [
            styles.card,
            { backgroundColor: pressed ? colors.backgroundSelected : colors.background },
          ]}
        >
          <View style={styles.heading}>
            {!item.is_read && <View style={[styles.dot, { backgroundColor: colors.primary }]} />}
            <Text style={{ flex: 1, fontSize: 17, color: colors.text, fontWeight: item.is_read ? '400' : '700' }}>
              {item.title}
            </Text>
          </View>
          <Text style={{ color: colors.textSecondary, lineHeight: 21 }}>{item.body}</Text>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  list: { padding: 16, gap: 12, paddingBottom: 40 },
  card: { borderRadius: 14, padding: 16, gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
