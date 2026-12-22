import { Platform } from 'react-native';

import { apiFetch } from '@/lib/api';

interface Ok {
  status: 'ok';
}

export interface Announcement {
  id: number;
  type: string;
  title: string;
  body: string;
  link_type: 'url' | 'survey' | 'screen' | 'none';
  link_value: string | null;
  is_popup: boolean;
  priority: number;
  starts_at: string | null;
  ends_at: string | null;
  is_read: boolean;
  created_at: string;
}

export interface SurveyQuestion {
  id: number;
  type: 'single' | 'multi' | 'text' | 'rating';
  title: string;
  options: string[] | null;
  is_required: boolean;
}

export interface SurveyDetail {
  survey: {
    id: number;
    title: string;
    description: string | null;
    reward_coins: number;
    partner_id: number | null;
  };
  questions: SurveyQuestion[];
}

export async function registerPushToken(token: string): Promise<void> {
  const platform = Platform.OS;
  if (platform !== 'ios' && platform !== 'android') return;
  await apiFetch<Ok>('/api/notifications/register_token.php', {
    method: 'POST',
    json: { token, platform },
  });
}

export async function unregisterPushToken(token: string): Promise<void> {
  await apiFetch<Ok>('/api/notifications/unregister_token.php', {
    method: 'POST',
    json: { token },
  });
}

export async function fetchAnnouncements(): Promise<{
  announcements: Announcement[];
  unreadCount: number;
}> {
  const data = await apiFetch<Ok & { announcements: Announcement[]; unread_count: number }>(
    '/api/announcements/list.php'
  );
  return { announcements: data.announcements, unreadCount: data.unread_count };
}

export async function markAnnouncementRead(id: number): Promise<void> {
  await apiFetch<Ok>('/api/announcements/read.php', {
    method: 'POST',
    json: { announcement_id: id },
  });
}

export async function fetchSurvey(id: number): Promise<SurveyDetail & { alreadyResponded: boolean }> {
  const data = await apiFetch<Ok & SurveyDetail & { already_responded: boolean }>(
    '/api/surveys/get.php', { query: { id } }
  );
  return {
    survey: data.survey,
    questions: data.questions,
    alreadyResponded: data.already_responded,
  };
}

export async function submitSurvey(
  id: number,
  answers: Record<number, string | string[] | number>
): Promise<{ rewardCoins: number }> {
  const data = await apiFetch<Ok & { reward_coins: number }>('/api/surveys/submit.php', {
    method: 'POST',
    json: { survey_id: id, answers },
  });
  return { rewardCoins: data.reward_coins };
}
