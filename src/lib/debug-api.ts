import { tStatic } from '@/i18n';
import { ApiError, apiFetch, apiFetchRaw } from '@/lib/api';

export const DEBUG_STATE_API_PATH = '/api/debug/state.php';
export const DEBUG_AUTH_API_PATH = '/api/debug/auth.php';
export const DEBUG_TOGGLE_API_PATH = '/api/debug/toggle.php';
export const DEBUG_LOCATION_API_PATH = '/api/debug/location.php';
export const DEBUG_GRANT_API_PATH = '/api/debug/grant.php';
export const DEBUG_RESET_API_PATH = '/api/debug/reset.php';
export const DEBUG_NICKNAME_API_PATH = '/api/debug/nickname.php';

export const DEBUG_PLAY_DATA_RESET_CONFIRM = 'RESET';

export interface DebugUserInfo {
  providers: string[];
  id: number;
  email: string;
  nickname: string | null;
  name: string | null;
}

export interface DebugProgressInfo {
  xp_total: number;
  level: number;
  coin_balance: number;
}

export interface DebugBadgesInfo {
  count: number;
  spot_ids: number[];
}

export interface DebugItemInfo {
  code: string;
  name: string;
  quantity: number;
}

export interface DebugPartsInfo {
  owned: number;
  total: number;
}

export interface DebugMockLocation {
  lat: number;
  lng: number;
}

export interface DebugStateUnregisteredResponse {
  status: 'ok';
  registered: false;
  on: false;
}

export interface DebugStateRegisteredResponse {
  status: 'ok';
  registered: true;
  on: boolean;
  user: DebugUserInfo;
  progress: DebugProgressInfo;
  badges: DebugBadgesInfo;
  items: DebugItemInfo[];
  parts: DebugPartsInfo;
  mock_location: DebugMockLocation | null;
  server_time: string;
  environment: string;
}

export type DebugStateResponse =
  | DebugStateUnregisteredResponse
  | DebugStateRegisteredResponse;

export type DebugAuthApiResponse =
  | {
      status: 'ok';
      registered: true;
      on: boolean;
    }
  | {
      status: 'error';
      message?: string;
    };

export type DebugAuthOutcome =
  | {
      ok: true;
      registered: true;
      on: boolean;
    }
  | {
      ok: false;
      status: number;
      message: string;
    };

export interface DebugToggleResponse {
  status: 'ok';
  on: boolean;
}

export type DebugGrantAction = 'grant' | 'revoke';

export interface DebugActionFailure {
  ok: false;
  status: number;
  message: string;
}

export type DebugActionOutcome<TData> = ({ ok: true } & TData) | DebugActionFailure;

export interface DebugSetMockLocationResult {
  mock_location: DebugMockLocation;
}

export interface DebugClearMockLocationResult {
  mock_location: null;
}

export interface DebugGrantStampResult {
  type: 'stamp';
  action: DebugGrantAction;
  spot_id: number;
  affected: number;
}

export interface DebugGrantStampAllResult {
  type: 'stamp';
  action: DebugGrantAction;
  affected: number;
}

export interface DebugGrantXpResult {
  type: 'xp';
  mode: 'delta' | 'set_level';
  xp_total: number;
  level: number;
}

export interface DebugGrantCoinResult {
  type: 'coin';
  amount: number;
  coin_balance: number;
}

export interface DebugGrantItemResult {
  type: 'item';
  action: DebugGrantAction;
  code: string;
  changed: number;
  quantity: number;
}

export interface DebugGrantPartResult {
  type: 'part';
  action: DebugGrantAction;
  code: string;
  affected: number;
}

export interface DebugGrantPartAllResult {
  type: 'part';
  action: DebugGrantAction;
  affected: number;
}

export interface DebugResetQuizHistoryResult {
  type: 'quiz_history';
  affected: number;
}

export interface DebugResetFirstClearResult {
  type: 'first_clear';
  spot_id: number;
  affected: number;
}

export interface DebugResetAchievementsResult {
  type: 'achievements';
  affected: number;
}

export interface DebugResetPlayDataResult {
  type: 'play_data';
  deleted: Record<string, number>;
}

type DebugRawApiResponse<TData> =
  | ({ status: 'ok' } & TData)
  | { status: 'error'; message?: string };

/**
 * Fetches the current user's staging debug mode state via `GET /api/debug/state.php`.
 * Non-staging hosts return 404 and unauthenticated sessions return 401 (`ApiError` propagates).
 */
export async function fetchDebugState(signal?: AbortSignal): Promise<DebugStateResponse> {
  const response = await apiFetch<DebugStateResponse>(DEBUG_STATE_API_PATH, {
    method: 'GET',
    signal,
  });

  if (!response || response.status !== 'ok' || typeof response.registered !== 'boolean') {
    throw new Error('Invalid debug state response.');
  }

  if (response.registered && !Array.isArray(response.user.providers)) {
    response.user.providers = [];
  }
  return response;
}

/**
 * Authenticates the current user into staging debug mode via `POST /api/debug/auth.php`.
 * Uses `apiFetchRaw` so 403 / 429 / 503 responses return their server `message` cleanly.
 * Never logs, stores, or includes the password in returned values or errors.
 */
export async function debugAuth(password: string): Promise<DebugAuthOutcome> {
  try {
    const res = await apiFetchRaw<DebugAuthApiResponse>(DEBUG_AUTH_API_PATH, {
      method: 'POST',
      json: { password },
    });

    if (res.ok && res.data && res.data.status === 'ok' && res.data.registered === true) {
      return {
        ok: true,
        registered: true,
        on: Boolean(res.data.on),
      };
    }

    const serverMsg =
      res.data &&
      'message' in res.data &&
      typeof res.data.message === 'string' &&
      res.data.message.trim().length > 0
        ? res.data.message.trim()
        : tStatic('mypage.debugAuthFailed');

    return {
      ok: false,
      status: res.status,
      message: serverMsg,
    };
  } catch (error) {
    const fallbackMessage =
      error instanceof ApiError && error.serverMessage
        ? error.serverMessage
        : tStatic('mypage.debugAuthFailed');

    return {
      ok: false,
      status: error instanceof ApiError ? (error.status ?? 0) : 0,
      message: fallbackMessage,
    };
  }
}

/**
 * Toggles the server-held debug mode ON/OFF flag via `POST /api/debug/toggle.php`.
 */
export async function debugToggle(on: boolean): Promise<DebugToggleResponse> {
  const response = await apiFetch<DebugToggleResponse>(DEBUG_TOGGLE_API_PATH, {
    method: 'POST',
    json: { on },
  });

  if (!response || response.status !== 'ok') {
    throw new Error(tStatic('mypage.debugToggleFailed'));
  }

  return {
    status: 'ok',
    on: Boolean(response.on),
  };
}

export interface DebugChangeNicknameResult {
  nickname: string;
}

/** Changes the signed-in user's nickname. */
export function debugChangeNickname(nickname: string) {
  return postDebugAction<DebugChangeNicknameResult, DebugChangeNicknameResult>(
    DEBUG_NICKNAME_API_PATH,
    { nickname },
    (data) => ({ nickname: data.nickname })
  );
}

async function postDebugAction<TResponseData, TResult>(
  path: string,
  payload: Record<string, unknown>,
  extract: (data: { status: 'ok' } & TResponseData) => TResult
): Promise<DebugActionOutcome<TResult>> {
  try {
    const res = await apiFetchRaw<DebugRawApiResponse<TResponseData>>(path, {
      method: 'POST',
      json: payload,
    });

    if (res.ok && res.data && res.data.status === 'ok') {
      return {
        ok: true,
        ...extract(res.data),
      };
    }

    const serverMsg =
      res.data &&
      'message' in res.data &&
      typeof res.data.message === 'string' &&
      res.data.message.trim().length > 0
        ? res.data.message.trim()
        : tStatic('mypage.debugActionFailed');

    return {
      ok: false,
      status: res.status,
      message: serverMsg,
    };
  } catch (error) {
    const fallbackMessage =
      error instanceof ApiError && error.serverMessage
        ? error.serverMessage
        : tStatic('mypage.debugActionFailed');

    return {
      ok: false,
      status: error instanceof ApiError ? (error.status ?? 0) : 0,
      message: fallbackMessage,
    };
  }
}

/**
 * Sets the server-session mock location (`POST /api/debug/location.php`).
 */
export async function debugSetMockLocation(
  lat: number,
  lng: number
): Promise<DebugActionOutcome<DebugSetMockLocationResult>> {
  return postDebugAction<
    { mock_location: DebugMockLocation },
    DebugSetMockLocationResult
  >(DEBUG_LOCATION_API_PATH, { action: 'set', lat, lng }, (data) => ({
    mock_location: {
      lat: Number(data.mock_location?.lat ?? lat),
      lng: Number(data.mock_location?.lng ?? lng),
    },
  }));
}

/**
 * Clears the server-session mock location (`POST /api/debug/location.php`).
 */
export async function debugClearMockLocation(): Promise<
  DebugActionOutcome<DebugClearMockLocationResult>
> {
  return postDebugAction<{ mock_location: null }, DebugClearMockLocationResult>(
    DEBUG_LOCATION_API_PATH,
    { action: 'clear' },
    () => ({ mock_location: null })
  );
}

/**
 * Grants or revokes a single spot stamp (`POST /api/debug/grant.php`, `type: 'stamp'`).
 */
export async function debugGrantStamp(
  spotId: number,
  action: DebugGrantAction
): Promise<DebugActionOutcome<DebugGrantStampResult>> {
  return postDebugAction<DebugGrantStampResult, DebugGrantStampResult>(
    DEBUG_GRANT_API_PATH,
    { type: 'stamp', action, spot_id: spotId },
    (data) => ({
      type: 'stamp',
      action: data.action ?? action,
      spot_id: Number(data.spot_id ?? spotId),
      affected: Number(data.affected ?? 0),
    })
  );
}

/**
 * Grants or revokes all spot stamps (`POST /api/debug/grant.php`, `type: 'stamp'`, `all: true`).
 */
export async function debugGrantAllStamps(
  action: DebugGrantAction
): Promise<DebugActionOutcome<DebugGrantStampAllResult>> {
  return postDebugAction<DebugGrantStampAllResult, DebugGrantStampAllResult>(
    DEBUG_GRANT_API_PATH,
    { type: 'stamp', action, all: true },
    (data) => ({
      type: 'stamp',
      action: data.action ?? action,
      affected: Number(data.affected ?? 0),
    })
  );
}

/**
 * Adjusts XP by a signed integer delta (`POST /api/debug/grant.php`, `type: 'xp'`, `{ amount }`).
 */
export async function debugGrantXpDelta(
  amount: number
): Promise<DebugActionOutcome<DebugGrantXpResult>> {
  return postDebugAction<DebugGrantXpResult, DebugGrantXpResult>(
    DEBUG_GRANT_API_PATH,
    { type: 'xp', amount },
    (data) => ({
      type: 'xp',
      mode: data.mode ?? 'delta',
      xp_total: Number(data.xp_total ?? 0),
      level: Number(data.level ?? 1),
    })
  );
}

/**
 * Sets level directly and lets the server recompute `xp_total`
 * (`POST /api/debug/grant.php`, `type: 'xp'`, `{ level }`).
 */
export async function debugSetXpLevel(
  level: number
): Promise<DebugActionOutcome<DebugGrantXpResult>> {
  return postDebugAction<DebugGrantXpResult, DebugGrantXpResult>(
    DEBUG_GRANT_API_PATH,
    { type: 'xp', level },
    (data) => ({
      type: 'xp',
      mode: data.mode ?? 'set_level',
      xp_total: Number(data.xp_total ?? 0),
      level: Number(data.level ?? level),
    })
  );
}

/**
 * Adjusts coin balance by a signed integer delta (`POST /api/debug/grant.php`, `type: 'coin'`).
 */
export async function debugGrantCoinDelta(
  amount: number
): Promise<DebugActionOutcome<DebugGrantCoinResult>> {
  return postDebugAction<DebugGrantCoinResult, DebugGrantCoinResult>(
    DEBUG_GRANT_API_PATH,
    { type: 'coin', amount },
    (data) => ({
      type: 'coin',
      amount: Number(data.amount ?? 0),
      coin_balance: Number(data.coin_balance ?? 0),
    })
  );
}

/**
 * Grants or revokes a quantity of an item (`POST /api/debug/grant.php`, `type: 'item'`).
 */
export async function debugGrantItem(
  code: string,
  quantity: number,
  action: DebugGrantAction
): Promise<DebugActionOutcome<DebugGrantItemResult>> {
  return postDebugAction<DebugGrantItemResult, DebugGrantItemResult>(
    DEBUG_GRANT_API_PATH,
    { type: 'item', action, code, quantity },
    (data) => ({
      type: 'item',
      action: data.action ?? action,
      code: String(data.code ?? code),
      changed: Number(data.changed ?? 0),
      quantity: Number(data.quantity ?? 0),
    })
  );
}

/**
 * Grants or revokes a single avatar part (`POST /api/debug/grant.php`, `type: 'part'`).
 */
export async function debugGrantPart(
  code: string,
  action: DebugGrantAction
): Promise<DebugActionOutcome<DebugGrantPartResult>> {
  return postDebugAction<DebugGrantPartResult, DebugGrantPartResult>(
    DEBUG_GRANT_API_PATH,
    { type: 'part', action, code },
    (data) => ({
      type: 'part',
      action: data.action ?? action,
      code: String(data.code ?? code),
      affected: Number(data.affected ?? 0),
    })
  );
}

/**
 * Grants or revokes all avatar parts (`POST /api/debug/grant.php`, `type: 'part'`, `all: true`).
 */
export async function debugGrantAllParts(
  action: DebugGrantAction
): Promise<DebugActionOutcome<DebugGrantPartAllResult>> {
  return postDebugAction<DebugGrantPartAllResult, DebugGrantPartAllResult>(
    DEBUG_GRANT_API_PATH,
    { type: 'part', action, all: true },
    (data) => ({
      type: 'part',
      action: data.action ?? action,
      affected: Number(data.affected ?? 0),
    })
  );
}

/**
 * Resets quiz answer history for a specific spot or all spots (`POST /api/debug/reset.php`, `type: 'quiz_history'`).
 */
export async function debugResetQuizHistory(
  spotId?: number
): Promise<DebugActionOutcome<DebugResetQuizHistoryResult>> {
  const payload =
    typeof spotId === 'number' && spotId > 0
      ? { type: 'quiz_history', spot_id: spotId }
      : { type: 'quiz_history' };

  return postDebugAction<DebugResetQuizHistoryResult, DebugResetQuizHistoryResult>(
    DEBUG_RESET_API_PATH,
    payload,
    (data) => ({
      type: 'quiz_history',
      affected: Number(data.affected ?? 0),
    })
  );
}

/**
 * Resets global first-clear state for a spot (`POST /api/debug/reset.php`, `type: 'first_clear'`).
 */
export async function debugResetFirstClear(
  spotId: number
): Promise<DebugActionOutcome<DebugResetFirstClearResult>> {
  return postDebugAction<DebugResetFirstClearResult, DebugResetFirstClearResult>(
    DEBUG_RESET_API_PATH,
    { type: 'first_clear', spot_id: spotId },
    (data) => ({
      type: 'first_clear',
      spot_id: Number(data.spot_id ?? spotId),
      affected: Number(data.affected ?? 0),
    })
  );
}

/**
 * Resets achievement award records (`POST /api/debug/reset.php`, `type: 'achievements'`).
 */
export async function debugResetAchievements(): Promise<
  DebugActionOutcome<DebugResetAchievementsResult>
> {
  return postDebugAction<DebugResetAchievementsResult, DebugResetAchievementsResult>(
    DEBUG_RESET_API_PATH,
    { type: 'achievements' },
    (data) => ({
      type: 'achievements',
      affected: Number(data.affected ?? 0),
    })
  );
}

/**
 * Resets play data (`POST /api/debug/reset.php`, `type: 'play_data'`, `confirm: 'RESET'`).
 */
export async function debugResetPlayData(
  confirm: string
): Promise<DebugActionOutcome<DebugResetPlayDataResult>> {
  return postDebugAction<DebugResetPlayDataResult, DebugResetPlayDataResult>(
    DEBUG_RESET_API_PATH,
    { type: 'play_data', confirm },
    (data) => {
      const deleted: Record<string, number> = {};
      if (data.deleted && typeof data.deleted === 'object') {
        for (const [k, v] of Object.entries(data.deleted)) {
          deleted[k] = Number(v ?? 0);
        }
      }
      return {
        type: 'play_data',
        deleted,
      };
    }
  );
}

export const DEBUG_SPOTS_API_PATH = '/api/debug/spots.php';
export const DEBUG_SPOT_UPDATE_API_PATH = '/api/debug/spot_update.php';

export type DebugSpotVerdict = 'FAIL' | 'WARN';
export type DebugSpotFlagStatus = 'unreviewed' | 'adjusted' | 'accepted' | 'recheck';

export interface DebugSpotFlagReason {
  reason?: string;
  [key: string]: unknown;
}

export interface DebugSpotFlag {
  verdict: DebugSpotVerdict;
  reasons: DebugSpotFlagReason[];
  status: DebugSpotFlagStatus;
  original_latitude: number;
  original_longitude: number;
  note: string | null;
  reviewed_by: number | null;
  reviewed_at: string | null;
}

export interface DebugSpotItem {
  id: number;
  name: string;
  category: string;
  prefecture: string | null;
  city: string | null;
  latitude: number;
  longitude: number;
  flag: DebugSpotFlag | null;
}

export interface DebugSpotsSummary {
  total_spots: number;
  flagged: number;
  by_status: Record<DebugSpotFlagStatus, number>;
}

export interface DebugSpotsResponse {
  status: 'ok';
  summary: DebugSpotsSummary;
  spots: DebugSpotItem[];
}

export interface DebugSpotsQuery {
  verdict?: DebugSpotVerdict;
  status?: DebugSpotFlagStatus;
  flaggedOnly?: boolean;
  q?: string;
  prefecture?: string;
}

export interface DebugSpotUpdateInput {
  spot_id: number;
  latitude?: number;
  longitude?: number;
  status?: DebugSpotFlagStatus;
  note?: string;
}

export interface DebugSpotUpdateResult {
  spot: DebugSpotItem;
}

function normalizeSpot(spot: DebugSpotItem): DebugSpotItem {
  const { flag } = spot;
  return {
    ...spot,
    id: Number(spot.id),
    latitude: Number(spot.latitude),
    longitude: Number(spot.longitude),
    flag: flag && {
      ...flag,
      original_latitude: Number(flag.original_latitude),
      original_longitude: Number(flag.original_longitude),
      reviewed_by: flag.reviewed_by == null ? null : Number(flag.reviewed_by),
      reasons: Array.isArray(flag.reasons) ? flag.reasons : [],
    },
  };
}

/** Lists spots in server review order with optional filters. */
export async function fetchDebugSpots(
  query: DebugSpotsQuery,
  signal?: AbortSignal
): Promise<DebugSpotsResponse> {
  const params = new URLSearchParams();
  if (query.verdict) params.set('verdict', query.verdict);
  if (query.status) params.set('status', query.status);
  if (query.flaggedOnly) params.set('flagged', '1');
  if (query.q) params.set('q', query.q);
  if (query.prefecture) params.set('prefecture', query.prefecture);
  const search = params.toString();
  const response = await apiFetch<DebugSpotsResponse>(
    DEBUG_SPOTS_API_PATH + (search ? '?' + search : ''),
    { method: 'GET', signal }
  );
  if (response?.status !== 'ok' || !response.summary?.by_status || !Array.isArray(response.spots)) {
    throw new Error('Invalid debug spots response.');
  }
  const { total_spots, flagged, by_status } = response.summary;
  return {
    status: 'ok',
    summary: {
      total_spots: Number(total_spots),
      flagged: Number(flagged),
      by_status: {
        unreviewed: Number(by_status.unreviewed),
        adjusted: Number(by_status.adjusted),
        accepted: Number(by_status.accepted),
        recheck: Number(by_status.recheck),
      },
    },
    spots: response.spots.map(normalizeSpot),
  };
}

/** Updates only the supplied spot fields, preserving empty notes for clearing. */
export async function debugUpdateSpot(
  input: DebugSpotUpdateInput
): Promise<DebugActionOutcome<DebugSpotUpdateResult>> {
  return postDebugAction<DebugSpotUpdateResult, DebugSpotUpdateResult>(
    DEBUG_SPOT_UPDATE_API_PATH,
    Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)),
    ({ spot }) => ({ spot: normalizeSpot(spot) })
  );
}
