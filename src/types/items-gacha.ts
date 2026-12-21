/**
 * Items and Gacha API contracts matching the PHP backend:
 * - GET  /api/items/list.php
 * - POST /api/items/use.php
 * - POST /api/items/exchange.php
 * - GET  /api/gacha/rates.php
 * - POST /api/gacha/draw.php
 *
 * Sources of truth:
 * - html/api/items/list.php
 * - html/api/items/use.php
 * - html/api/items/exchange.php
 * - html/api/gacha/rates.php
 * - html/api/gacha/draw.php
 * - html/api/lib/gacha.php
 * - html/script/avatar/script.js
 */

export type ItemCode =
  | 'range_ticket'
  | 'hint_ticket'
  | 'xp_boost'
  | 'peek_ticket'
  | (string & {});

export type ItemEffectType =
  | 'radius_expand'
  | 'peek'
  | 'xp_boost'
  | 'hint'
  | (string & {});

export interface ItemEffectParams {
  radius_m?: number;
  duration_sec?: number;
  multiplier?: number;
  [key: string]: unknown;
}

export interface ItemListEntry {
  code: ItemCode;
  name: string;
  description: string;
  icon_path: string | null;
  effect_type: ItemEffectType;
  effect_params: ItemEffectParams;
  max_hold: number;
  coin_price: number | null;
  quantity: number;
}

export interface ActiveItemEffectApiEntry {
  item_code: ItemCode;
  effect_type: ItemEffectType;
  spot_id: number | null;
  effect_params: ItemEffectParams;
  started_at: string;
  expires_at: string;
  remaining_sec: number;
}

export interface ActiveItemEffect extends ActiveItemEffectApiEntry {
  /**
   * Client wall-clock timestamp (`fetchedAtMs + remaining_sec * 1000`) used for live
   * remaining-minute countdowns, consistent with `src/lib/map-api.ts` (`fetchMapItemEffects`).
   */
  expiresAtMs: number;
}

export interface ItemsListSuccessResponse {
  status: 'success';
  logged_in: true;
  coin_balance: number;
  items: ItemListEntry[];
  active_effects: ActiveItemEffectApiEntry[];
}

export interface ItemsListGuestResponse {
  status: 'guest';
  logged_in: false;
}

export interface ItemsGachaErrorResponse {
  status: 'error';
  message?: string;
}

export type ItemsListApiResponse =
  | ItemsListSuccessResponse
  | ItemsListGuestResponse
  | ItemsGachaErrorResponse;

export interface ItemsListData {
  loggedIn: boolean;
  coinBalance: number;
  items: ItemListEntry[];
  activeEffects: ActiveItemEffect[];
  fetchedAtMs: number;
}

export interface UseXpBoostSuccessResponse {
  status: 'success';
  consumed: true;
  item_code: 'xp_boost';
  remaining: number;
  effect: {
    multiplier: number;
    expires_at: string;
    remaining_sec: number;
  };
}

export type UseXpBoostApiResponse =
  | UseXpBoostSuccessResponse
  | ItemsGachaErrorResponse;

export interface ExchangeItemSuccessResponse {
  status: 'success';
  item_code: ItemCode;
  quantity: number;
  coin_balance: number;
}

export type ExchangeItemApiResponse =
  | ExchangeItemSuccessResponse
  | ItemsGachaErrorResponse;

export type GachaPrizeType = 'avatar_part' | 'avatar' | 'item' | (string & {});

export interface GachaRateEntry {
  type: GachaPrizeType;
  code: string;
  name: string;
  rate_percent: number;
  quantity: number;
}

export interface GachaRatesSuccessResponse {
  status: 'success';
  cost_coin: number;
  rates: GachaRateEntry[];
}

export type GachaRatesApiResponse =
  | GachaRatesSuccessResponse
  | ItemsGachaErrorResponse;

export interface GachaRatesData {
  costCoin: number;
  rates: GachaRateEntry[];
}

export interface GachaDrawResult {
  type: GachaPrizeType;
  code: string;
  name: string;
  image_path: string | null;
  quantity: number;
  duplicate: boolean;
  converted_coin: number;
}

export interface GachaDrawSuccessResponse {
  status: 'success';
  result: GachaDrawResult;
  coin_balance: number;
}

export type GachaDrawApiResponse =
  | GachaDrawSuccessResponse
  | ItemsGachaErrorResponse;
