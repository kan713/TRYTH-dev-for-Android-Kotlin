import { DEFAULT_CHECKIN_RADIUS_M } from '@/constants/map';
import { MAP_QUERY_KEYS } from '@/hooks/use-map-spots';
import { ApiError, apiFetchRaw } from '@/lib/api';
import {
  fetchSpots,
  resolveBadgeImageUrl,
  type UserBadgesResult,
} from '@/lib/map-api';
import { queryClient } from '@/lib/query-client';
import type { Coordinates, SpotApiItem } from '@/types/map';
import type {
  GetQuizzesForbiddenResponse,
  GetQuizzesSuccessResponse,
  QuizBadgeInfo,
  QuizEffectWindow,
  QuizMode,
  QuizQuestion,
  SaveQuizResultRequest,
  SaveQuizResultResponse,
  UseHintTicketResponse,
  UsePeekTicketResponse,
  UseRangeTicketResponse,
} from '@/types/quiz';

export const GET_QUIZZES_API_PATH = '/api/get_quizzes.php';
export const SAVE_QUIZ_RESULT_API_PATH = '/api/save_quiz_result.php';
export const ITEMS_USE_API_PATH = '/api/items/use.php';

export type FetchSpotQuizzesResult =
  | {
      kind: 'ok';
      mode: QuizMode;
      effectiveRadiusM: number;
      baseRadiusM: number;
      rangeEffect: QuizEffectWindow | null;
      peekEffect: QuizEffectWindow | null;
      boostActive: boolean;
      hintTicketCount: number | null;
      quizzes: QuizQuestion[];
    }
  | {
      kind: 'forbidden';
      status: 403;
      data: GetQuizzesForbiddenResponse | null;
    }
  | {
      kind: 'error';
      status: number;
      reason: string;
    };

/**
 * Starts a quiz session for a spot via `GET /api/get_quizzes.php?spot_id=&lat=&lng=`.
 *
 * Preserves server-side gate and snapshot semantics:
 * - Server evaluates Haversine distance against base radius (default 50m) or active range_ticket (200m).
 * - When mode === 'challenge', server writes `quiz_started_at = NOW()` on active range/boost effects
 *   so `save_quiz_result.php` can apply the 60-minute snapshot window.
 * - When out of range with an active peek_ticket effect, server returns mode === 'peek'.
 * - Otherwise returns HTTP 403 with `error`, `message`, `distance_m`, `effective_radius_m`,
 *   `peek_ticket_count`, and `logged_in`.
 *
 * Source of truth: html/api/get_quizzes.php, html/script/quiz/quiz.js (`fetchQuizzesPayload`).
 */
export async function fetchSpotQuizzes(
  spotId: number,
  coords: Coordinates | null,
  signal?: AbortSignal
): Promise<FetchSpotQuizzesResult> {
  const query: Record<string, string | number | undefined> = {
    spot_id: spotId,
  };
  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
    query.lat = coords.lat;
    query.lng = coords.lng;
  }

  try {
    const res = await apiFetchRaw<GetQuizzesSuccessResponse | GetQuizzesForbiddenResponse>(
      GET_QUIZZES_API_PATH,
      {
        method: 'GET',
        query,
        signal,
      }
    );

    if (res.status === 403) {
      return {
        kind: 'forbidden',
        status: 403,
        data:
          res.data && typeof res.data === 'object'
            ? (res.data as GetQuizzesForbiddenResponse)
            : null,
      };
    }

    if (!res.ok) {
      return {
        kind: 'error',
        status: res.status,
        reason: `HTTP ${res.status}`,
      };
    }

    const payload = res.data as GetQuizzesSuccessResponse | null;
    if (
      !payload ||
      typeof payload !== 'object' ||
      Array.isArray(payload) ||
      !Array.isArray(payload.quizzes)
    ) {
      return {
        kind: 'error',
        status: res.status,
        reason: 'invalid response format',
      };
    }

    const quizzes: QuizQuestion[] = payload.quizzes
      .map((row) => ({
        id: Number(row.id),
        spotName: row.spot_name || '',
        questionText: row.question_text || '',
        choices: [
          row.choice_1 || '',
          row.choice_2 || '',
          row.choice_3 || '',
          row.choice_4 || '',
        ] as [string, string, string, string],
        questionOrder: Number(row.question_order || 0),
        hintUsed: Boolean(row.hint_used),
        hintEliminatedChoice:
          row.hint_eliminated_choice !== null && row.hint_eliminated_choice !== undefined
            ? Number(row.hint_eliminated_choice)
            : null,
      }))
      .sort((a, b) => a.questionOrder - b.questionOrder);

    const mode: QuizMode = payload.mode === 'peek' ? 'peek' : 'challenge';
    const effectiveRadiusM = Number(payload.effective_radius_m) || DEFAULT_CHECKIN_RADIUS_M;
    const baseRadiusM = Number(payload.base_radius_m) || DEFAULT_CHECKIN_RADIUS_M;
    const hintTicketCount =
      payload.hint_ticket_count === null || payload.hint_ticket_count === undefined
        ? null
        : Number(payload.hint_ticket_count);

    return {
      kind: 'ok',
      mode,
      effectiveRadiusM,
      baseRadiusM,
      rangeEffect: payload.range_effect ?? null,
      peekEffect: payload.peek_effect ?? null,
      boostActive: Boolean(payload.boost_active),
      hintTicketCount,
      quizzes,
    };
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'aborted') {
      throw error;
    }
    const reason = error instanceof Error ? error.message : 'network error';
    return {
      kind: 'error',
      status: error instanceof ApiError ? (error.status ?? 0) : 0,
      reason,
    };
  }
}

export interface SubmitQuizResultOutcome {
  ok: boolean;
  status: number;
  data: SaveQuizResultResponse | null;
}

export type QuizSaveFailureCategory =
  | 'network'
  | 'forbidden'
  | 'bad_request'
  | 'server'
  | 'other';

export interface QuizSaveFailureInfo {
  category: QuizSaveFailureCategory;
  serverMessage: string;
}

/**
 * Classifies a failed `POST /api/save_quiz_result.php` outcome to match Web
 * `html/script/quiz/quiz.js` (`describeSaveFailure`, PR #333 / Issue #330).
 *
 * - `status === 0` -> `'network'`
 * - `status === 403` -> `'forbidden'`
 * - `status === 400` -> `'bad_request'`
 * - `status >= 500` -> `'server'` (appends `data.message` when present)
 * - any other non-ok status -> `'other'` (appends `data.message` when present)
 */
export function classifyQuizSaveFailure(
  status: number,
  data: SaveQuizResultResponse | null
): QuizSaveFailureInfo {
  const normalizedStatus = Number(status) || 0;
  const serverMessage =
    typeof data?.message === 'string' ? data.message.trim() : '';

  if (normalizedStatus === 0) {
    return { category: 'network', serverMessage: '' };
  }
  if (normalizedStatus === 403) {
    return { category: 'forbidden', serverMessage: '' };
  }
  if (normalizedStatus === 400) {
    return { category: 'bad_request', serverMessage: '' };
  }
  if (normalizedStatus >= 500) {
    return { category: 'server', serverMessage };
  }
  return { category: 'other', serverMessage };
}

/**
 * Submits all recorded answers for server-side grading, XP/coin/level rewards, and badge grant
 * via `POST /api/save_quiz_result.php`.
 *
 * Source of truth: html/api/save_quiz_result.php, html/script/quiz/quiz.js (`saveQuizResultToDb`).
 */
export async function submitQuizResult(
  request: SaveQuizResultRequest
): Promise<SubmitQuizResultOutcome> {
  try {
    const res = await apiFetchRaw<SaveQuizResultResponse>(SAVE_QUIZ_RESULT_API_PATH, {
      method: 'POST',
      json: request,
    });
    return {
      ok: res.ok,
      status: res.status,
      data: res.data,
    };
  } catch (error) {
    return {
      ok: false,
      status: error instanceof ApiError ? (error.status ?? 0) : 0,
      data: null,
    };
  }
}

export interface UseItemOutcome<T> {
  ok: boolean;
  status: number;
  data: T | null;
}

/**
 * Consumes 1 `range_ticket` for a spot (200m radius for 30 min) via `POST /api/items/use.php`.
 * Source of truth: html/api/items/use.php, html/script/map/map.js (lines 1069-1104).
 */
export async function consumeRangeTicket(spotId: number): Promise<UseItemOutcome<UseRangeTicketResponse>> {
  try {
    const res = await apiFetchRaw<UseRangeTicketResponse>(ITEMS_USE_API_PATH, {
      method: 'POST',
      json: {
        item_code: 'range_ticket',
        spot_id: spotId,
      },
    });
    return { ok: res.ok, status: res.status, data: res.data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

/**
 * Consumes 1 `peek_ticket` for a spot (30 min out-of-range viewing) via `POST /api/items/use.php`.
 * Source of truth: html/api/items/use.php, html/script/quiz/quiz.js (lines 206-218).
 */
export async function consumePeekTicket(spotId: number): Promise<UseItemOutcome<UsePeekTicketResponse>> {
  try {
    const res = await apiFetchRaw<UsePeekTicketResponse>(ITEMS_USE_API_PATH, {
      method: 'POST',
      json: {
        item_code: 'peek_ticket',
        spot_id: spotId,
      },
    });
    return { ok: res.ok, status: res.status, data: res.data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

/**
 * Consumes 1 `hint_ticket` for a quiz question via `POST /api/items/use.php`.
 * Server picks and persists the eliminated wrong choice in `quiz_hint_uses`.
 *
 * Source of truth: html/api/items/use.php (lines 302-432), html/script/quiz/quiz.js (lines 375-411).
 */
export async function consumeHintTicket(
  quizId: number,
  coords: Coordinates | null
): Promise<UseItemOutcome<UseHintTicketResponse>> {
  const payload: {
    item_code: 'hint_ticket';
    quiz_id: number;
    lat?: number;
    lng?: number;
  } = {
    item_code: 'hint_ticket',
    quiz_id: quizId,
  };
  if (coords && Number.isFinite(coords.lat) && Number.isFinite(coords.lng)) {
    payload.lat = coords.lat;
    payload.lng = coords.lng;
  }

  try {
    const res = await apiFetchRaw<UseHintTicketResponse>(ITEMS_USE_API_PATH, {
      method: 'POST',
      json: payload,
    });
    return { ok: res.ok, status: res.status, data: res.data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

/**
 * Resolves badge display metadata (name and image URL) for a spot from cached `spots.php` data
 * or fetches `/api/spots.php` if not yet cached, matching `quiz.js:fetchBadgeInfo` (lines 167-187).
 */
export async function resolveQuizBadgeInfo(
  spotId: number,
  signal?: AbortSignal
): Promise<QuizBadgeInfo | null> {
  try {
    const cached = queryClient.getQueryData<SpotApiItem[]>(MAP_QUERY_KEYS.spots);
    const rows = cached ?? (await fetchSpots(null, signal));
    const row = rows.find((item) => Number(item.spot_id) === Number(spotId));
    if (!row) {
      return null;
    }

    const name = row.name || '';
    const badgeName = row.badge_name || name;
    return {
      spotId: Number(row.spot_id),
      name,
      badgeName,
      imageUrl: resolveBadgeImageUrl(Number(row.spot_id), row.badge_image_path),
    };
  } catch {
    return null;
  }
}

function formatEarnedDateYYYYMMDD(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}.${month}.${day}`;
}

/**
 * Updates/invalidates map, badge, stamp, and XP/progress caches after a quiz submission
 * so returning to the map (and other tabs) immediately reflects newly earned badges and progress.
 */
export async function invalidateAfterQuizSubmit(
  spotId: number,
  options: { isCleared: boolean }
): Promise<void> {
  if (options.isCleared) {
    const todayStr = formatEarnedDateYYYYMMDD(new Date());
    queryClient.setQueryData<UserBadgesResult>(MAP_QUERY_KEYS.userBadges, (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        earnedDateBySpotId: {
          ...prev.earnedDateBySpotId,
          [spotId]: prev.earnedDateBySpotId[spotId] ?? todayStr,
        },
      };
    });
  }

  await Promise.all([
    queryClient.invalidateQueries({ queryKey: MAP_QUERY_KEYS.spots }),
    queryClient.invalidateQueries({ queryKey: MAP_QUERY_KEYS.userBadges }),
    queryClient.invalidateQueries({ queryKey: MAP_QUERY_KEYS.itemEffects }),
    queryClient.invalidateQueries({ queryKey: ['stamps'] }),
    queryClient.invalidateQueries({ queryKey: ['avatar'] }),
    queryClient.invalidateQueries({ queryKey: ['profile'] }),
    queryClient.invalidateQueries({ queryKey: ['progress'] }),
    queryClient.invalidateQueries({ queryKey: ['quizHistory'] }),
  ]);
}

/**
 * Invalidates active item effects & inventory caches after consuming a ticket.
 */
export async function invalidateAfterItemUse(): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: MAP_QUERY_KEYS.itemEffects }),
    queryClient.invalidateQueries({ queryKey: ['items'] }),
    queryClient.invalidateQueries({ queryKey: ['profile'] }),
  ]);
}
