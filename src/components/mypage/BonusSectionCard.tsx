import { memo } from 'react';
import { StyleSheet, Text, useColorScheme, View } from 'react-native';

import { useI18n } from '@/i18n';
import type { ProfileBonus } from '@/types/mypage';

export interface BonusSectionCardProps {
  bonus: ProfileBonus | null;
}

export const BonusSectionCard = memo(function BonusSectionCard({ bonus }: BonusSectionCardProps) {
  const isDark = useColorScheme() === 'dark';
  const { t } = useI18n();
  if (!bonus) return null;

  const { next_daily_stage: stage, to_next_daily_stage: left, next_streak_milestone: milestone } = bonus;
  let today = t('mypage.bonus.today', { n: bonus.today_clears });
  if (stage === null) {
    today += ' ' + t('mypage.bonus.allStages');
  } else if (Number.isInteger(stage) && Number.isInteger(left)) {
    today += ' ' + t('mypage.bonus.nextStage', { n: stage, left });
  }
  let streak = t('mypage.bonus.streak', { n: bonus.streak_days });
  if (milestone !== null && Number.isInteger(milestone)) {
    streak += ' ' + t('mypage.bonus.nextMilestone', { n: milestone });
  }

  const text = { color: isDark ? '#F1F5F9' : '#0B1C30' };
  const borderColor = isDark ? '#334155' : '#F1F5F9';
  return (
    <View style={[styles.card, { borderColor, backgroundColor: isDark ? '#1E293B' : '#FFFFFF' }]}>
      <View style={[styles.header, { borderBottomColor: borderColor }]}>
        <Text style={[styles.title, text]}>{t('mypage.bonus.title')}</Text>
      </View>
      <Text style={text}>{today}</Text>
      <Text style={text}>{streak}</Text>
      <Text style={[styles.title, text]}>{t('mypage.bonus.conquests')}</Text>
      {bonus.conquests?.length ? (
        bonus.conquests.map(({ type, name, achieved_at }) => (
          <Text key={`${type}-${name}`} style={text}>
            {name}
            {typeof achieved_at === 'string' ? ` (${achieved_at.slice(0, 10)})` : ''}
          </Text>
        ))
      ) : (
        <Text style={text}>{t('mypage.bonus.none')}</Text>
      )}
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
});
