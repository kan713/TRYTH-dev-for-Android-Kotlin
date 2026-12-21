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

export interface AchievementsSuccessResponse {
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
