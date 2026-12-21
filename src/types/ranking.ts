export type RankingPeriod = 'total' | 'weekly' | 'daily';

export type RankingMetric = 'level' | 'stamps' | 'steps';

export interface RankingApiRow {
  rank: number;
  user_id: number;
  nickname: string;
  value: number;
  is_me: boolean;
}

export interface RankingApiResponse {
  status: 'ok' | 'error';
  period?: string;
  metric?: string;
  my_nickname?: string | null;
  ranking?: RankingApiRow[];
  message?: string;
}

export interface RankingRow {
  rank: number;
  userId: number;
  nickname: string;
  value: number;
  isMe: boolean;
}

export interface RankingData {
  period: RankingPeriod;
  metric: RankingMetric;
  myNickname: string | null;
  ranking: RankingRow[];
}

export interface RankingNicknameApiResponse {
  status: 'ok' | 'error';
  nickname?: string | null;
  message?: string;
}

export type RankingNicknameValidationReason = 'empty' | 'control_chars' | 'too_long';

export interface RankingNicknameValidationResult {
  valid: boolean;
  trimmed: string;
  reason?: RankingNicknameValidationReason;
  errorMessage?: string;
}

export interface SaveRankingNicknameOutcome {
  ok: boolean;
  nickname?: string;
  errorMessage?: string;
}
