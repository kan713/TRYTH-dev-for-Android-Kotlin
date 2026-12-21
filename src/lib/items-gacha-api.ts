import { tStatic } from '@/i18n';
import { apiFetch, apiFetchRaw } from '@/lib/api';
import { resolveAvatarAssetUrl } from '@/lib/avatar-api';
import { ITEMS_LIST_API_PATH } from '@/lib/map-api';
import { ITEMS_USE_API_PATH } from '@/lib/quiz-api';
import type {
  ActiveItemEffect,
  ActiveItemEffectApiEntry,
  ExchangeItemApiResponse,
  GachaDrawApiResponse,
  GachaDrawResult,
  GachaRateEntry,
  GachaRatesApiResponse,
  GachaRatesData,
  ItemListEntry,
  ItemsListApiResponse,
  ItemsListData,
  UseXpBoostApiResponse,
} from '@/types/items-gacha';

export { ITEMS_LIST_API_PATH, ITEMS_USE_API_PATH };

export const ITEMS_EXCHANGE_API_PATH = '/api/items/exchange.php';
export const GACHA_RATES_API_PATH = '/api/gacha/rates.php';
export const GACHA_DRAW_API_PATH = '/api/gacha/draw.php';

/**
 * Default gacha draw cost and duplicate fallback values matching `html/api/lib/gacha.php`
 * (`GACHA_COST_COIN = 100`, `GACHA_AVATAR_DUPLICATE_COIN = 50`) and
 * `html/script/avatar/script.js` lines 83 and 978.
 * Actual draw deduction, prize selection, and conversion amounts are always server-authoritative.
 */
export const GACHA_COST_COIN = 100;
export const GACHA_AVATAR_DUPLICATE_FALLBACK_COIN = 50;

export function formatCoinAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.max(0, Math.floor(amount)) : 0;
  return safe.toLocaleString('ja-JP');
}

export function isGachaAvatarResult(result: Pick<GachaDrawResult, 'type'>): boolean {
  return result.type === 'avatar' || result.type === 'avatar_part';
}

export function resolveGachaResultImageUrl(imagePath?: string | null): string | null {
  return resolveAvatarAssetUrl(imagePath);
}

export interface LiveMatchedItemEffect {
  effect: ActiveItemEffect;
  remainingSec: number;
}

/**
 * Finds currently active effects matching an item row in the Items subtab.
 * Exact parity with `getMatchedItemEffects` in `html/script/avatar/script.js` (lines 709-720):
 * - Matches by `item_code === item.code` and live `remainingSec > 0`.
 * - For `xp_boost`, requires `spot_id === null` (global effect).
 * - For spot-scoped tickets (`range_ticket`, `peek_ticket`), matches any active spot effect so
 *   tickets activated on the Map / Quiz screens show their active badge here as well.
 */
export function getMatchedActiveItemEffects(
  item: Pick<ItemListEntry, 'code'>,
  activeEffects: readonly ActiveItemEffect[],
  nowMs: number
): LiveMatchedItemEffect[] {
  const matched: LiveMatchedItemEffect[] = [];

  for (const ef of activeEffects) {
    if (!ef || ef.item_code !== item.code) {
      continue;
    }
    const remainingSec = Math.floor((ef.expiresAtMs - nowMs) / 1000);
    if (remainingSec <= 0) {
      continue;
    }
    if (item.code === 'xp_boost' && ef.spot_id !== null && ef.spot_id !== undefined) {
      continue;
    }
    matched.push({ effect: ef, remainingSec });
  }

  return matched;
}

function normalizeItemEntry(raw: ItemListEntry): ItemListEntry {
  const coinPrice =
    raw.coin_price !== null && raw.coin_price !== undefined && Number.isFinite(Number(raw.coin_price))
      ? Math.max(0, Math.floor(Number(raw.coin_price)))
      : null;

  return {
    code: String(raw.code ?? ''),
    name: String(raw.name ?? ''),
    description: String(raw.description ?? ''),
    icon_path:
      typeof raw.icon_path === 'string' && raw.icon_path.trim().length > 0
        ? raw.icon_path.trim()
        : null,
    effect_type: String(raw.effect_type ?? ''),
    effect_params:
      raw.effect_params && typeof raw.effect_params === 'object' && !Array.isArray(raw.effect_params)
        ? raw.effect_params
        : {},
    max_hold: Math.max(0, Math.floor(Number(raw.max_hold || 0))),
    coin_price: coinPrice,
    quantity: Math.max(0, Math.floor(Number(raw.quantity || 0))),
  };
}

function normalizeActiveEffect(
  raw: ActiveItemEffectApiEntry,
  fetchedAtMs: number
): ActiveItemEffect {
  const remainingSec = Math.max(0, Math.floor(Number(raw.remaining_sec || 0)));
  const spotId =
    raw.spot_id !== null && raw.spot_id !== undefined && Number.isFinite(Number(raw.spot_id))
      ? Number(raw.spot_id)
      : null;

  return {
    item_code: String(raw.item_code ?? ''),
    effect_type: String(raw.effect_type ?? ''),
    spot_id: spotId,
    effect_params:
      raw.effect_params && typeof raw.effect_params === 'object' && !Array.isArray(raw.effect_params)
        ? raw.effect_params
        : {},
    started_at: String(raw.started_at ?? ''),
    expires_at: String(raw.expires_at ?? ''),
    remaining_sec: remainingSec,
    expiresAtMs: fetchedAtMs + remainingSec * 1000,
  };
}

/**
 * Fetches coin balance, owned item quantities/master info, and active item effects
 * from `GET /api/items/list.php`.
 *
 * Source of truth: `html/api/items/list.php` & `html/script/avatar/script.js` `loadItemSection`.
 */
export async function fetchItemsList(signal?: AbortSignal): Promise<ItemsListData> {
  const response = await apiFetch<ItemsListApiResponse>(ITEMS_LIST_API_PATH, {
    method: 'GET',
    signal,
  });

  const fetchedAtMs = Date.now();

  if (response.status === 'guest' || ('logged_in' in response && !response.logged_in)) {
    return {
      loggedIn: false,
      coinBalance: 0,
      items: [],
      activeEffects: [],
      fetchedAtMs,
    };
  }

  if (response.status !== 'success' || !Array.isArray(response.items)) {
    const msg =
      response.status === 'error' && response.message
        ? response.message
        : tStatic('items.fetchError');
    throw new Error(msg);
  }

  const items = response.items.map(normalizeItemEntry);
  const activeEffects = Array.isArray(response.active_effects)
    ? response.active_effects.map((ef) => normalizeActiveEffect(ef, fetchedAtMs))
    : [];

  return {
    loggedIn: true,
    coinBalance: Math.max(0, Math.floor(Number(response.coin_balance || 0))),
    items,
    activeEffects,
    fetchedAtMs,
  };
}

export interface UseXpBoostOutcome {
  ok: boolean;
  status: number;
  remaining?: number;
  expiresAt?: string;
  remainingSec?: number;
  message?: string;
}

/**
 * Consumes 1 `xp_boost` item via `POST /api/items/use.php` (`{ item_code: "xp_boost" }`).
 * Server creates the 30-minute 1.5x XP boost window in `user_item_effects`.
 *
 * Source of truth: `html/api/items/use.php` (lines 266-300) &
 * `html/script/avatar/script.js` (lines 801-834).
 */
export async function consumeXpBoostItem(): Promise<UseXpBoostOutcome> {
  try {
    const res = await apiFetchRaw<UseXpBoostApiResponse>(ITEMS_USE_API_PATH, {
      method: 'POST',
      json: { item_code: 'xp_boost' },
    });

    if (!res.ok || !res.data || res.data.status !== 'success') {
      const serverMessage =
        res.data && res.data.status === 'error' && typeof res.data.message === 'string'
          ? res.data.message
          : undefined;
      return {
        ok: false,
        status: res.status,
        message: serverMessage || tStatic('items.useFailed'),
      };
    }

    return {
      ok: true,
      status: res.status,
      remaining: Math.max(0, Math.floor(Number(res.data.remaining || 0))),
      expiresAt: res.data.effect?.expires_at,
      remainingSec: Math.max(0, Math.floor(Number(res.data.effect?.remaining_sec || 0))),
    };
  } catch {
    return {
      ok: false,
      status: 0,
      message: tStatic('items.useNetworkError'),
    };
  }
}

export interface ExchangeItemOutcome {
  ok: boolean;
  status: number;
  itemCode?: string;
  quantity?: number;
  coinBalance?: number;
  message?: string;
}

/**
 * Exchanges coins for 1 unit of an exchangeable item via `POST /api/items/exchange.php`.
 * Server validates coin price, coin balance, and `max_hold` atomically.
 *
 * Source of truth: `html/api/items/exchange.php` &
 * `html/script/avatar/script.js` (lines 838-873).
 */
export async function exchangeItemWithCoins(itemCode: string): Promise<ExchangeItemOutcome> {
  try {
    const res = await apiFetchRaw<ExchangeItemApiResponse>(ITEMS_EXCHANGE_API_PATH, {
      method: 'POST',
      json: { item_code: itemCode },
    });

    if (!res.ok || !res.data || res.data.status !== 'success') {
      const serverMessage =
        res.data && res.data.status === 'error' && typeof res.data.message === 'string'
          ? res.data.message
          : undefined;
      return {
        ok: false,
        status: res.status,
        message: serverMessage || tStatic('items.exchangeFailed'),
      };
    }

    return {
      ok: true,
      status: res.status,
      itemCode: res.data.item_code,
      quantity: Math.max(0, Math.floor(Number(res.data.quantity || 0))),
      coinBalance: Math.max(0, Math.floor(Number(res.data.coin_balance || 0))),
    };
  } catch {
    return {
      ok: false,
      status: 0,
      message: tStatic('items.exchangeNetworkError'),
    };
  }
}

function normalizeRateEntry(raw: GachaRateEntry): GachaRateEntry {
  return {
    type: String(raw.type ?? ''),
    code: String(raw.code ?? ''),
    name: String(raw.name ?? ''),
    rate_percent: Number(raw.rate_percent || 0),
    quantity: Math.max(1, Math.floor(Number(raw.quantity || 1))),
  };
}

/**
 * Fetches the authoritative gacha cost and prize probability catalog from
 * `GET /api/gacha/rates.php`.
 *
 * Source of truth: `html/api/gacha/rates.php` & `html/script/avatar/script.js` `openGachaRatesModal`.
 */
export async function fetchGachaRates(signal?: AbortSignal): Promise<GachaRatesData> {
  const response = await apiFetch<GachaRatesApiResponse>(GACHA_RATES_API_PATH, {
    method: 'GET',
    signal,
  });

  if (response.status !== 'success' || !Array.isArray(response.rates)) {
    const msg =
      response.status === 'error' && response.message
        ? response.message
        : tStatic('gacha.ratesFetchError');
    throw new Error(msg);
  }

  return {
    costCoin: Math.max(0, Math.floor(Number(response.cost_coin ?? GACHA_COST_COIN))),
    rates: response.rates.map(normalizeRateEntry),
  };
}

export interface DrawGachaOutcome {
  ok: boolean;
  status: number;
  result?: GachaDrawResult;
  coinBalance?: number;
  message?: string;
}

/**
 * Executes a single server-authoritative gacha draw via `POST /api/gacha/draw.php`.
 * The server deducts coins, rolls against `gachaPrizeCatalog()`, grants the part or item
 * (converting duplicate avatar parts to 50 coins and overflow items to 10 coins/unit),
 * and returns the outcome plus updated `coin_balance`.
 *
 * Source of truth: `html/api/gacha/draw.php` & `html/script/avatar/script.js` (lines 1179-1217).
 */
export async function drawGacha(): Promise<DrawGachaOutcome> {
  try {
    const res = await apiFetchRaw<GachaDrawApiResponse>(GACHA_DRAW_API_PATH, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });

    if (!res.ok || !res.data || res.data.status !== 'success' || !res.data.result) {
      const serverMessage =
        res.data && res.data.status === 'error' && typeof res.data.message === 'string'
          ? res.data.message
          : undefined;
      return {
        ok: false,
        status: res.status,
        message: serverMessage || tStatic('gacha.drawFailed'),
      };
    }

    const raw = res.data.result;
    const result: GachaDrawResult = {
      type: String(raw.type ?? ''),
      code: String(raw.code ?? ''),
      name: String(raw.name ?? ''),
      image_path:
        typeof raw.image_path === 'string' && raw.image_path.trim().length > 0
          ? raw.image_path.trim()
          : null,
      quantity: Math.max(1, Math.floor(Number(raw.quantity || 1))),
      duplicate: Boolean(raw.duplicate),
      converted_coin: Math.max(0, Math.floor(Number(raw.converted_coin || 0))),
    };

    return {
      ok: true,
      status: res.status,
      result,
      coinBalance: Math.max(0, Math.floor(Number(res.data.coin_balance || 0))),
    };
  } catch {
    return {
      ok: false,
      status: 0,
      message: tStatic('gacha.drawNetworkError'),
    };
  }
}

/**
 * Server-delivered gacha presentation video paths keyed by prize code.
 * Exact parity with `GACHA_VIDEO_BY_CODE` in `html/script/avatar/script.js` (lines 993-1002).
 * Videos are streamed over HTTPS from the app server (`${getApiBaseUrl()}/${path}`);
 * they are intentionally NOT bundled into the app (spec §11 decision 3).
 */
export const GACHA_VIDEO_BY_CODE: Readonly<Record<string, string>> = {
  hair_starlong: 'assets/gacha/gacha_hair_starlong.mp4',
  hat_festival: 'assets/gacha/gacha_hat_festival.mp4',
  hat_snow: 'assets/gacha/gacha_hat_snow.mp4',
  acc_starmuffler: 'assets/gacha/gacha_acc_starmuffler.mp4',
  range_ticket: 'assets/gacha/gacha_range_ticket.mp4',
  xp_boost: 'assets/gacha/gacha_xp_boost.mp4',
  hint_ticket: 'assets/gacha/gacha_hint_ticket.mp4',
  peek_ticket: 'assets/gacha/gacha_peek_ticket.mp4',
};

/**
 * Hard upper-bound playback timeout matching Web `html/script/avatar/script.js` line 1066
 * (`window.setTimeout(finish, 9000)`; videos are ~5.2s long).
 */
export const GACHA_VIDEO_TIMEOUT_MS = 9000;

/**
 * Resolves the server-delivered HTTPS video URL for a gacha draw prize code,
 * or `null` if the prize code has no mapped video or API base URL is unavailable.
 * Never throws so unknown codes or config issues fall through cleanly to the result modal.
 */
export function resolveGachaVideoUrl(code?: string | null): string | null {
  if (typeof code !== 'string') {
    return null;
  }
  const trimmed = code.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const relativePath = Object.prototype.hasOwnProperty.call(GACHA_VIDEO_BY_CODE, trimmed)
    ? GACHA_VIDEO_BY_CODE[trimmed]
    : undefined;
  if (!relativePath) {
    return null;
  }
  try {
    return resolveAvatarAssetUrl(relativePath);
  } catch {
    return null;
  }
}

export type GachaVideoOutcomeStatus = 'ended' | 'skipped' | 'timeout' | 'error' | 'none';

export interface GachaVideoOutcome {
  status: GachaVideoOutcomeStatus;
  muted: boolean;
}

/**
 * Gacha pre-result presentation hook (spec §5.6 & §11 decision 3: server-delivered mp4).
 *
 * Mirrors Web `html/script/avatar/script.js` lines 1234-1249:
 *   const videoOutcome = await playGachaVideo(data.result);
 *   openGachaResultModal(data.result);
 *
 * In Slice 3c, `GachaSection` uses `useGachaVideoPresenter` / `<GachaVideoModal>` by default
 * to stream `${getApiBaseUrl()}/assets/gacha/gacha_${result.code}.mp4` via `expo-video`,
 * while keeping `noopGachaVideoPresenter` exported for tests or explicit overrides.
 */
export type GachaPreResultPresenter = (
  result: GachaDrawResult
) => Promise<GachaVideoOutcome | void>;

export const noopGachaVideoPresenter: GachaPreResultPresenter = async () => ({
  status: 'none',
  muted: false,
});
