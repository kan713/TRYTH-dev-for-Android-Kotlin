import { translate, tStatic, type LanguageCode, type TranslationKey } from '@/i18n';
import { apiFetch, apiFetchRaw, getApiBaseUrl } from '@/lib/api';
import { getCurrentLanguage } from '@/stores/language-store';
import type {
  AvatarCompositeLayer,
  AvatarDirection,
  AvatarEquippedMap,
  AvatarListApiResponse,
  AvatarListData,
  AvatarPartItem,
  AvatarSelectApiResponse,
  AvatarSelectRequest,
  AvatarSlotDefinition,
  AvatarSlotKey,
  AvatarSlotsMap,
  AvatarStateApiResponse,
  AvatarStateData,
  AvatarStateLayers,
} from '@/types/avatar';

export const AVATAR_LIST_API_PATH = '/api/avatar/list.php';
export const AVATAR_STATE_API_PATH = '/api/avatar/state.php';
export const AVATAR_SELECT_API_PATH = '/api/avatar/select.php';

export const AVATAR_BASE_FRONT_PATH = 'assets/avatar_parts/base_front.png';

/**
 * Exact 6 slot definitions, display labels, tab order, and nullable flags from
 * `html/script/avatar/script.js` (`AVATAR_SLOT_DEFINITIONS`, lines 6-13) and
 * `html/api/avatar/{list,state,select}.php`.
 */
export const AVATAR_SLOT_DEFINITIONS: readonly AvatarSlotDefinition[] = [
  { key: 'tops', label: 'トップス', nullable: false },
  { key: 'bottoms', label: 'ボトムス', nullable: false },
  { key: 'shoes', label: '靴', nullable: false },
  { key: 'hat', label: '帽子', nullable: true },
  { key: 'accessory', label: 'アクセサリー', nullable: true },
  { key: 'hair', label: '髪型', nullable: false },
] as const;

/**
 * Exact layer compositing order stacked above `base_<dir>.png` from
 * `html/script/avatar/script.js` (`AVATAR_LAYER_ORDER`, line 14) and
 * `html/api/avatar/{list,state}.php` (`$layerOrder`).
 */
export const AVATAR_LAYER_ORDER: readonly AvatarSlotKey[] = [
  'bottoms',
  'shoes',
  'tops',
  'hair',
  'hat',
  'accessory',
] as const;

export const AVATAR_DIRECTIONS: readonly AvatarDirection[] = [
  'front',
  'right',
  'back',
  'left',
] as const;

/**
 * Default equipment codes matching `html/api/avatar/{list,state,select}.php` (`$defaultCodes`).
 */
export const AVATAR_DEFAULT_EQUIPPED: AvatarEquippedMap = {
  tops: 'tops_tabi',
  bottoms: 'bottoms_tabi',
  shoes: 'shoes_tabi',
  hat: null,
  accessory: 'acc_backpack',
  hair: 'hair_tabi',
};

export function createEmptySlotsMap(): AvatarSlotsMap {
  return {
    tops: [],
    bottoms: [],
    shoes: [],
    hat: [],
    accessory: [],
    hair: [],
  };
}

export function createEmptyEquippedMap(): AvatarEquippedMap {
  return {
    tops: null,
    bottoms: null,
    shoes: null,
    hat: null,
    accessory: null,
    hair: null,
  };
}

export function createDefaultStateLayers(): AvatarStateLayers {
  const defaultParts = [
    'assets/avatar_parts/bottoms_tabi_front.png',
    'assets/avatar_parts/shoes_tabi_front.png',
    'assets/avatar_parts/tops_tabi_front.png',
    'assets/avatar_parts/acc_backpack_front.png',
  ];
  return {
    front: ['assets/avatar_parts/base_front.png', ...defaultParts],
    right: ['assets/avatar_parts/base_right.png', ...defaultParts],
    back: ['assets/avatar_parts/base_back.png', ...defaultParts],
    left: ['assets/avatar_parts/base_left.png', ...defaultParts],
  };
}

/**
 * Resolves a server-relative avatar asset path (e.g. `assets/avatar_parts/tops_tabi_front.png`)
 * to an absolute URL using the configured API base URL.
 * Matches `html/script/avatar/script.js` `resolveMypageAvatarImageUrl` (lines 159-164).
 */
export function resolveAvatarAssetUrl(imagePath?: string | null): string | null {
  if (typeof imagePath !== 'string') {
    return null;
  }
  const trimmed = imagePath.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const baseUrl = getApiBaseUrl();
  const normalizedPath = trimmed.replace(/^\/+/, '');
  return `${baseUrl}/${normalizedPath}`;
}

export const AVATAR_SLOT_LABEL_KEYS: Readonly<Record<AvatarSlotKey, TranslationKey>> = {
  tops: 'avatar.slotTops',
  bottoms: 'avatar.slotBottoms',
  shoes: 'avatar.slotShoes',
  hat: 'avatar.slotHat',
  accessory: 'avatar.slotAccessory',
  hair: 'avatar.slotHair',
};

export function getAvatarSlotLabel(slotKey: AvatarSlotKey, lang?: LanguageCode): string {
  const key = AVATAR_SLOT_LABEL_KEYS[slotKey];
  return lang ? translate(lang, key) : tStatic(key);
}

const ENGLISH_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

/**
 * Formats the unlock condition hint text for a locked avatar part.
 * Exact parity with `formatAvatarUnlockCondition` in `html/script/avatar/script.js`
 * (lines 169-185, including `season` added in Web PR #327).
 */
export function formatAvatarUnlockCondition(
  part: Pick<AvatarPartItem, 'unlock_type' | 'unlock_value'>,
  lang?: LanguageCode
): string {
  const type = String(part.unlock_type || '');
  const val = Number(part.unlock_value || 0);
  const lookup = (key: TranslationKey, params?: Record<string, string | number>) =>
    lang ? translate(lang, key, params) : tStatic(key, params);
  if (type === 'level') {
    return lookup('avatar.unlockLevel', { level: val });
  }
  if (type === 'badge_count') {
    return lookup('avatar.unlockBadgeCount', { count: val });
  }
  if (type === 'gacha') {
    return lookup('avatar.unlockGacha');
  }
  if (type === 'season') {
    const resolvedLang = lang ?? getCurrentLanguage();
    const monthParam =
      resolvedLang === 'en'
        ? Number.isInteger(val) && val >= 1 && val <= 12
          ? ENGLISH_MONTH_NAMES[val - 1]
          : `Month ${val}`
        : val;
    return lookup('avatar.unlockSeason', { month: monthParam });
  }
  return '';
}

export function findPartBySlotAndCode(
  slots: AvatarSlotsMap,
  slotKey: AvatarSlotKey,
  code: string | null
): AvatarPartItem | null {
  if (!code) {
    return null;
  }
  const list = slots[slotKey];
  if (!Array.isArray(list)) {
    return null;
  }
  return list.find((item) => item.code === code) ?? null;
}

/**
 * Builds the ordered front-view compositing layers (`base_front.png` -> `bottoms` -> `shoes`
 * -> `tops` -> `hair` -> `hat` -> `accessory`) for the given equipped codes.
 * Parts with `image_path === null` (e.g. `hair_tabi`) are skipped just like Web.
 */
export function buildPreviewLayersFromEquipped(
  slots: AvatarSlotsMap,
  equipped: AvatarEquippedMap
): AvatarCompositeLayer[] {
  const layers: AvatarCompositeLayer[] = [];
  const baseUri = resolveAvatarAssetUrl(AVATAR_BASE_FRONT_PATH);
  if (baseUri) {
    layers.push({ key: 'base', uri: baseUri });
  }

  for (const slotKey of AVATAR_LAYER_ORDER) {
    const code = equipped[slotKey] ?? null;
    if (!code) {
      continue;
    }
    const part = findPartBySlotAndCode(slots, slotKey, code);
    const partUri = resolveAvatarAssetUrl(part?.image_path);
    if (partUri) {
      layers.push({ key: slotKey, uri: partUri });
    }
  }

  return layers;
}

/**
 * Builds the thumbnail compositing layers (`base_front.png` + optional single part image)
 * matching Web `composePartThumbnail` (`html/script/avatar/script.js` lines 213-256).
 */
export function buildThumbnailLayers(imagePath?: string | null): AvatarCompositeLayer[] {
  const layers: AvatarCompositeLayer[] = [];
  const baseUri = resolveAvatarAssetUrl(AVATAR_BASE_FRONT_PATH);
  if (baseUri) {
    layers.push({ key: 'base', uri: baseUri });
  }
  const partUri = resolveAvatarAssetUrl(imagePath);
  if (partUri) {
    layers.push({ key: 'part', uri: partUri });
  }
  return layers;
}

export function isSlotModified(
  slotKey: AvatarSlotKey,
  previewEquipped: AvatarEquippedMap,
  appliedEquipped: AvatarEquippedMap
): boolean {
  return (previewEquipped[slotKey] ?? null) !== (appliedEquipped[slotKey] ?? null);
}

export function hasPendingAvatarChanges(
  previewEquipped: AvatarEquippedMap,
  appliedEquipped: AvatarEquippedMap
): boolean {
  return AVATAR_SLOT_DEFINITIONS.some((slotDef) =>
    isSlotModified(slotDef.key, previewEquipped, appliedEquipped)
  );
}

function normalizeEquippedRecord(
  raw: Partial<Record<AvatarSlotKey, string | null>> | undefined | null
): AvatarEquippedMap {
  const result = createEmptyEquippedMap();
  for (const slotDef of AVATAR_SLOT_DEFINITIONS) {
    const value = raw?.[slotDef.key];
    result[slotDef.key] = typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
  }
  return result;
}

function normalizePartItem(raw: AvatarPartItem): AvatarPartItem {
  const imagePath =
    typeof raw.image_path === 'string' && raw.image_path.trim().length > 0
      ? raw.image_path.trim()
      : null;

  return {
    code: String(raw.code ?? ''),
    name: String(raw.name ?? ''),
    image_path: imagePath,
    unlock_type: String(raw.unlock_type ?? 'initial'),
    unlock_value: Number(raw.unlock_value || 0),
    unlocked: Boolean(raw.unlocked),
    equipped: Boolean(raw.equipped),
  };
}

/**
 * Fetches all 6 avatar slots, part unlock states, equipped codes, and front preview layers
 * via `GET /api/avatar/list.php`.
 * Source of truth: `html/api/avatar/list.php` & `html/script/avatar/script.js` `loadAvatarList`.
 */
export async function fetchAvatarList(signal?: AbortSignal): Promise<AvatarListData> {
  const response = await apiFetch<AvatarListApiResponse>(AVATAR_LIST_API_PATH, {
    method: 'GET',
    signal,
  });

  if (response.status === 'guest' || ('logged_in' in response && !response.logged_in)) {
    return {
      loggedIn: false,
      slots: createEmptySlotsMap(),
      equipped: createEmptyEquippedMap(),
      previewLayers: [],
    };
  }

  if (response.status !== 'success' || !response.slots || typeof response.slots !== 'object') {
    const msg =
      response.status === 'error' && response.message
        ? response.message
        : tStatic('avatar.listFetchError');
    throw new Error(msg);
  }

  const slots = createEmptySlotsMap();
  for (const slotDef of AVATAR_SLOT_DEFINITIONS) {
    const rawList = response.slots[slotDef.key];
    slots[slotDef.key] = Array.isArray(rawList) ? rawList.map(normalizePartItem) : [];
  }

  const equipped = normalizeEquippedRecord(response.equipped);
  const previewLayers = Array.isArray(response.preview_layers)
    ? response.preview_layers.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : [];

  return {
    loggedIn: true,
    slots,
    equipped,
    previewLayers,
  };
}

/**
 * Fetches the 4-direction compositing layers (`front`, `right`, `back`, `left`), level, and
 * display name via `GET /api/avatar/state.php`.
 * Shared between Avatar screen cache invalidation and Slice 3's composite map avatar marker.
 * Source of truth: `html/api/avatar/state.php` & `html/script/map/map.js` `loadUserAvatarProfile`.
 */
export async function fetchAvatarState(signal?: AbortSignal): Promise<AvatarStateData> {
  const response = await apiFetch<AvatarStateApiResponse>(AVATAR_STATE_API_PATH, {
    method: 'GET',
    signal,
  });

  if (response.status === 'guest' || ('logged_in' in response && !response.logged_in)) {
    return {
      loggedIn: false,
      level: 1,
      displayName: 'たびびと',
      layers: createDefaultStateLayers(),
    };
  }

  if (response.status !== 'success' || !response.layers || typeof response.layers !== 'object') {
    const msg =
      response.status === 'error' && response.message
        ? response.message
        : tStatic('avatar.stateFetchError');
    throw new Error(msg);
  }

  const fallbackLayers = createDefaultStateLayers();
  const layers: AvatarStateLayers = {
    front: Array.isArray(response.layers.front) && response.layers.front.length > 0
      ? response.layers.front.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : fallbackLayers.front,
    right: Array.isArray(response.layers.right) && response.layers.right.length > 0
      ? response.layers.right.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : fallbackLayers.right,
    back: Array.isArray(response.layers.back) && response.layers.back.length > 0
      ? response.layers.back.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : fallbackLayers.back,
    left: Array.isArray(response.layers.left) && response.layers.left.length > 0
      ? response.layers.left.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : fallbackLayers.left,
  };

  const levelNum = Number(response.level);
  const displayName =
    typeof response.display_name === 'string' && response.display_name.trim().length > 0
      ? response.display_name.trim()
      : 'たびびと';

  return {
    loggedIn: true,
    level: Number.isFinite(levelNum) && levelNum >= 1 ? Math.floor(levelNum) : 1,
    displayName,
    layers,
  };
}

export interface SelectAvatarPartOutcome {
  ok: boolean;
  equipped?: AvatarEquippedMap;
  message?: string;
}

/**
 * Persists a single slot's equipped part (`code` or `null` for nullable slots `hat` / `accessory`)
 * via `POST /api/avatar/select.php`.
 * Source of truth: `html/api/avatar/select.php` & `html/script/avatar/script.js` lines 587-616.
 */
export async function selectAvatarPart(
  slot: AvatarSlotKey,
  code: string | null
): Promise<SelectAvatarPartOutcome> {
  const payload: AvatarSelectRequest = { slot, code };
  try {
    const res = await apiFetchRaw<AvatarSelectApiResponse>(AVATAR_SELECT_API_PATH, {
      method: 'POST',
      json: payload,
    });

    if (!res.ok || !res.data || res.data.status !== 'success' || !res.data.equipped) {
      const serverMessage =
        res.data && res.data.status === 'error' && typeof res.data.message === 'string'
          ? res.data.message
          : undefined;
      return {
        ok: false,
        message: serverMessage,
      };
    }

    return {
      ok: true,
      equipped: normalizeEquippedRecord(res.data.equipped),
    };
  } catch {
    return {
      ok: false,
      message: tStatic('avatar.saveNetworkError'),
    };
  }
}
