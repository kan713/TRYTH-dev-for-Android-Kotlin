import type { AvatarSlotKey } from '@/types/avatar';

export interface ProfileSummaryEquippedPart {
  code: string;
  name: string;
}

export interface ProfileSummaryItem {
  code: string;
  name: string;
  quantity: number;
}

export interface ProfileSummarySuccessResponse {
  status: 'success';
  logged_in: true;
  xp_total: number;
  level: number;
  level_xp_base: number;
  next_level_xp: number | null;
  xp_to_next: number | null;
  coin_balance: number;
  avatar?: {
    equipped?: Partial<Record<AvatarSlotKey, ProfileSummaryEquippedPart | null>>;
  };
  items?: ProfileSummaryItem[];
}

export interface ProfileSummaryGuestResponse {
  status: 'guest';
  logged_in: false;
}

export interface ProfileSummaryErrorResponse {
  status: 'error';
  message?: string;
}

export type ProfileSummaryApiResponse =
  | ProfileSummarySuccessResponse
  | ProfileSummaryGuestResponse
  | ProfileSummaryErrorResponse;

export interface ProfileSummaryData {
  loggedIn: boolean;
  xpTotal: number;
  level: number;
  levelXpBase: number;
  nextLevelXp: number | null;
  xpToNext: number | null;
  coinBalance: number;
  xpProgressPercent: number;
}

export interface MypageNationalSummary {
  total_spots: number;
  earned_spots: number;
  spot_rate: number;
  total_quizzes: number;
  correct_quizzes: number;
  quiz_rate: number;
}

export interface MypagePrefectureSummary {
  prefecture: string;
  region: string;
  region_index: number;
  prefecture_code: number;
  total_spots: number;
  earned_spots: number;
  total_quizzes: number;
  correct_quizzes: number;
  spot_rate: number;
  quiz_rate: number;
}

export interface MypageProgressBlock {
  xp_total: number;
  level: number;
  level_xp_base: number;
  next_level_xp: number | null;
  xp_to_next: number | null;
  coin_balance: number;
}

export interface MypageProgressSummaryResponse {
  status: 'ok';
  mode: 'summary';
  logged_in: boolean;
  user_id: number | null;
  national: MypageNationalSummary;
  prefectures: MypagePrefectureSummary[];
  progress: MypageProgressBlock | null;
}

export interface MypageSpotQuizStatus {
  quiz_id: number;
  question_order: number;
  question_text: string;
  answered: boolean;
  is_correct: boolean;
  attempt_count: number;
  best_earned: number;
  last_date: string | null;
}

export interface MypageSpotDetail {
  spot_id: number;
  spot_name: string;
  city: string;
  category: string;
  has_badge: boolean;
  quizzes: MypageSpotQuizStatus[];
  total_count: number;
  correct_count: number;
  answered_count: number;
  score: number;
  passed: boolean;
  achieved_count: number;
  taken_count: number;
  last_date: string | null;
}

export interface MypagePrefectureDetailResponse {
  status: 'ok';
  mode: 'detail';
  logged_in: boolean;
  user_id: number | null;
  prefecture: string;
  total_spots: number;
  earned_spots: number;
  total_quizzes: number;
  correct_quizzes: number;
  rate: number;
  spots: MypageSpotDetail[];
  progress: MypageProgressBlock | null;
}

export interface AchievementTierDefinition {
  readonly threshold: number;
  readonly bonusXp: number;
}

export interface AchievementTierState extends AchievementTierDefinition {
  reached: boolean;
  remaining: number;
  isNextTarget: boolean;
}

export interface UpdateProfileSuccessResponse {
  status: 'ok';
  name: string;
}

export interface UpdateProfileErrorResponse {
  status: 'error';
  message?: string;
}

export type UpdateProfileApiResponse =
  | UpdateProfileSuccessResponse
  | UpdateProfileErrorResponse;

export interface DeleteAccountSuccessResponse {
  status: 'ok';
}

export interface DeleteAccountErrorResponse {
  status: 'error';
  message?: string;
}

export type DeleteAccountApiResponse =
  | DeleteAccountSuccessResponse
  | DeleteAccountErrorResponse;

export interface SpotAdminCheckSuccessResponse {
  status: 'ok';
  is_spot_admin: true;
}

export interface SpotAdminCheckErrorResponse {
  status: 'error';
  message?: string;
}

export type SpotAdminCheckApiResponse =
  | SpotAdminCheckSuccessResponse
  | SpotAdminCheckErrorResponse;
