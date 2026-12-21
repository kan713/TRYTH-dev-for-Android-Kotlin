/**
 * Stamp book & quiz history domain contracts matching the PHP backend and Web stamp book:
 * - GET /api/app_get_data.php?type=stamps (html/api/app_get_data.php, html/api/lib/spot_master.php)
 * - GET /api/get_user_badges.php (html/api/get_user_badges.php, shared via @/lib/map-api)
 * - GET /api/quiz_history.php?spot_id=<id> (html/api/quiz_history.php)
 */

export interface StampMasterApiItem {
  id: number | string;
  name: string;
  description: string;
  category: string;
  latitude: number;
  longitude: number;
  checkin_radius_m: number;
  badge_name: string;
  badge_image_path: string;
  stamp_category_id: number | string | null;
  stamp_category: string | null;
  short_area: string;
  icon: string;
  tags: string;
  prefecture: string;
  city: string;
}

export interface StampMasterApiResponse {
  status: 'success' | 'error';
  data?: StampMasterApiItem[];
  message?: string;
}

export interface QuizHistoryApiItem {
  quiz_id: number;
  question_text: string;
  choices: [string, string, string, string] | string[];
  correct_choice: number;
  selected_choice: number;
  is_correct: boolean;
  explanation: string;
  answered_at: string;
}

export interface QuizHistorySuccessResponse {
  status: 'success';
  spot_id: number;
  items: QuizHistoryApiItem[];
}

export interface QuizHistoryGuestResponse {
  status: 'guest';
  logged_in: false;
}

export interface QuizHistoryErrorResponse {
  status: 'error';
  message: string;
}

export type QuizHistoryApiResponse =
  | QuizHistorySuccessResponse
  | QuizHistoryGuestResponse
  | QuizHistoryErrorResponse;

export type QuizHistoryOutcome =
  | { kind: 'success'; items: QuizHistoryApiItem[] }
  | { kind: 'hidden' };

export type StampBrowseMode = 'prefectures' | 'prefecture' | 'all';

export type StampStatusFilter = 'all' | 'collected' | 'uncollected';

/**
 * Normalized stamp item used across all stamp book views and the badge detail modal.
 * Matches `appData.stamps` entries in `html/script/badge/script.js` (lines 164-213).
 */
export interface StampItem {
  id: number;
  name: string;
  canonicalName: string;
  description: string;
  shortArea: string;
  stampCategory: string;
  stampCategoryId: number | null;
  subAreaKey: string;
  icon: string;
  lat: number;
  lng: number;
  tags: string;
  prefecture: string;
  city: string;
  isCollected: boolean;
  date: string | null;
  badgeImageUrl: string | null;
}

export interface StampSummaryStats {
  total: number;
  collected: number;
  remaining: number;
  percent: number;
}

export interface PrefectureStats {
  prefecture: string;
  stamps: StampItem[];
  total: number;
  collected: number;
  remaining: number;
  percent: number;
  isCompleted: boolean;
}

export interface RegionGroup {
  region: string;
  prefectures: PrefectureStats[];
  total: number;
  collected: number;
}

export interface SubAreaGroup {
  name: string;
  stampCategoryId: number | null;
  minSpotId: number;
  stamps: StampItem[];
  total: number;
  collected: number;
}

export interface FlatPrefectureGroup {
  prefecture: string;
  jisCode: number;
  stamps: StampItem[];
  total: number;
  collected: number;
}
