import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { useI18n } from '@/i18n';
import { fetchAnnouncements, markAnnouncementRead, type Announcement } from '@/lib/notifications-api';
import { useAuthStore } from '@/stores/auth-store';

export function AnnouncementPopup() {
  const status = useAuthStore((state) => state.status);
  const { t } = useI18n();
  const colors = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const [item, setItem] = useState<Announcement>();

  useEffect(() => {
    if (status !== 'signedIn') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- upstream develop code; intentional (see V272_README.md)
      setItem(undefined);
      return;
    }
    let active = true;
    void fetchAnnouncements().then(({ announcements }) => {
      if (active) setItem(announcements.find((entry) => entry.is_popup && !entry.is_read));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [status]);

  if (!item || status !== 'signedIn') return null;
  function close() {
    if (!item) return;
    setItem(undefined);
    void markAnnouncementRead(item.id).catch(() => undefined);
  }

  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <View style={styles.overlay}>
        <View style={[styles.card, { backgroundColor: colors.background }]}>
          <ScrollView>
            <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
            <Text style={{ color: colors.text, lineHeight: 22 }}>{item.body}</Text>
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={close} style={styles.close}>
            <Text style={{ color: colors.primary, fontWeight: '700' }}>
              {t('notifications.popupClose')}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', padding: 24,
    alignItems: 'center', justifyContent: 'center',
  },
  card: { width: '100%', maxWidth: 480, maxHeight: '80%', borderRadius: 18, padding: 20 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 12 },
  close: { alignItems: 'center', paddingTop: 20, paddingBottom: 6 },
});
