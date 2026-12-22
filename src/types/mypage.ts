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

export interface ProfileBonusConquest {
  type: string;
  name: string;
  achieved_at: string | null;
}

export interface ProfileBonus {
  today_clears: number;
  daily_stages: number[];
  next_daily_stage: number | null;
  to_next_daily_stage: number;
  streak_days: number;
  next_streak_milestone: number | null;
  conquests: ProfileBonusConquest[];
}

export interface ProfileSummarySuccessResponse {
  bonus?: ProfileBonus | null;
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
  bonus: ProfileBonus | null;
  loggedIn: boolean;
  xpTotal: number;
  level: number;
  levelXpBase: number;
  nextLevelXp: number | null;
  xpToNext: number | null;
  coinBalance: number;
  xpProgressPercent: number;
}

export interface AchievementTierItem {
  threshold: number;
  bonus_xp: number;
  achieved: boolean;
  achieved_at: string | null;
}

export interface AchievementNextTier {
  threshold: number;
  bonus_xp: number;
  remaining: number;
}

export interface ConquestEntry extends ProfileBonusConquest {
  total_spots: number;
  cleared_spots: number;
  achieved: boolean;
}

export interface AchievementsSuccessResponse {
  conquests?: ConquestEntry[];
  status: 'ok';
  cleared_spots: number;
  tiers: AchievementTierItem[];
  next_tier: AchievementNextTier | null;
}

export interface AchievementsErrorResponse {
  status: 'error';
  message?: string;
}

export type AchievementsApiResponse =
  | AchievementsSuccessResponse
  | AchievementsErrorResponse;

export interface AchievementsData {
  conquests: ConquestEntry[];
  clearedSpots: number;
  tiers: AchievementTierItem[];
  nextTier: AchievementNextTier | null;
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
