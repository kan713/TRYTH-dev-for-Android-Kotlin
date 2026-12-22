/**
 * Quiz and item-use API contracts matching the PHP backend:
 * - GET  /api/get_quizzes.php
 * - POST /api/save_quiz_result.php
 * - POST /api/items/use.php
 *
 * Sources of truth:
 * - html/api/get_quizzes.php
 * - html/api/save_quiz_result.php
 * - html/api/items/use.php
 * - html/api/lib/progress.php
 * - html/script/quiz/quiz.js
 */

export type QuizMode = 'challenge' | 'peek';

export interface QuizEffectWindow {
  expires_at: string;
  remaining_sec: number;
}

export interface QuizQuestionApiItem {
  id: number;
  spot_name: string;
  latitude: number;
  longitude: number;
  question_text: string;
  choice_1: string;
  choice_2: string;
  choice_3: string;
  choice_4: string;
  question_order: number;
  hint_used: boolean;
  hint_eliminated_choice: number | null;
}

export interface GetQuizzesSuccessResponse {
  status: 'success';
  mode: QuizMode;
  effective_radius_m: number;
  base_radius_m: number;
  range_effect: QuizEffectWindow | null;
  peek_effect: QuizEffectWindow | null;
  boost_active: boolean;
  hint_ticket_count: number | null;
  quizzes: QuizQuestionApiItem[];
}

export interface GetQuizzesForbiddenResponse {
  status: 'error';
  error: 'location_required' | 'out_of_range' | string;
  message?: string;
  distance_m?: number;
  effective_radius_m?: number;
  peek_ticket_count?: number;
  logged_in?: boolean;
}

export interface QuizQuestion {
  id: number;
  spotName: string;
  questionText: string;
  choices: [string, string, string, string];
  questionOrder: number;
  hintUsed: boolean;
  hintEliminatedChoice: number | null;
}

export interface QuizAnswerRecord {
  quiz_id: number;
  question_order: number;
  selected_choice: number;
}

export interface SaveQuizResultRequest {
  spot_id: number;
  total_questions: number;
  answers: QuizAnswerRecord[];
  lat?: number;
  lng?: number;
}

export interface SaveQuizResultItem {
  quiz_id: number;
  question_order: number;
  is_correct: boolean;
  correct_choice: number;
  explanation: string;
}

export interface SaveQuizRewardItem {
  code: string;
  name: string;
  quantity: number;
}

export interface SaveQuizBonusEntry {
  code: string;
  ref: string | number;
  coins: number;
  xp: number;
  items: SaveQuizRewardItem[];
}

export interface SaveQuizRewards {
  bonuses?: SaveQuizBonusEntry[];
  coins: number;
  /** Included in coins. */
  first_clear_bonus_coins?: number;
  items: SaveQuizRewardItem[];
  avatars: string[];
}

export interface SaveQuizResultResponse {
  status: 'success' | 'guest' | 'error';
  logged_in?: boolean;
  user_id?: number;
  saved_count?: number;
  is_cleared?: boolean;
  results?: SaveQuizResultItem[];
  xp_gained?: number;
  xp_total?: number;
  level?: number;
  level_up?: boolean;
  rewards?: SaveQuizRewards;
  newly_unlocked?: string[];
  message?: string;
}

export interface UseRangeTicketResponse {
  status: 'success' | 'error';
  consumed?: boolean;
  admin_skip?: boolean;
  item_code?: 'range_ticket';
  remaining?: number;
  message?: string;
  effect?: {
    spot_id: number;
    radius_m: number;
    expires_at: string;
    remaining_sec: number;
  };
}

export interface UsePeekTicketResponse {
  status: 'success' | 'error';
  consumed?: boolean;
  item_code?: 'peek_ticket';
  remaining?: number;
  message?: string;
  effect?: {
    spot_id: number;
    expires_at: string;
    remaining_sec: number;
  };
}

export interface UseHintTicketResponse {
  status: 'success' | 'error';
  consumed?: boolean;
  item_code?: 'hint_ticket';
  remaining?: number;
  quiz_id?: number;
  eliminated_choice?: number;
  message?: string;
}

export interface QuizBadgeInfo {
  spotId: number;
  name: string;
  badgeName: string;
  imageUrl: string;
}
