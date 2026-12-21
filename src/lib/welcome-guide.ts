import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const WELCOME_DISMISSED_STORAGE_KEY = 'kankore_welcome_dismissed_v1';
const MAX_STORED_USER_IDS = 50;

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

async function isSecureStoreAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

function parseUserIdList(raw: string | null): number[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => Number(item))
      .filter((id) => Number.isInteger(id) && id > 0);
  } catch {
    return [];
  }
}

export async function loadDismissedWelcomeUserIds(): Promise<Set<number>> {
  let raw: string | null = null;

  if (Platform.OS === 'web') {
    try {
      raw = window.localStorage.getItem(WELCOME_DISMISSED_STORAGE_KEY);
    } catch {
      raw = null;
    }
  } else if (await isSecureStoreAvailable()) {
    try {
      raw = await SecureStore.getItemAsync(WELCOME_DISMISSED_STORAGE_KEY, SECURE_STORE_OPTIONS);
    } catch {
      raw = null;
    }
  }

  return new Set(parseUserIdList(raw));
}

export async function persistDismissedWelcomeUserId(
  userId: number,
  currentSet: ReadonlySet<number>
): Promise<Set<number>> {
  const next = new Set(currentSet);
  if (Number.isInteger(userId) && userId > 0) {
    next.add(userId);
  }

  const trimmed = Array.from(next).slice(-MAX_STORED_USER_IDS);
  const serialized = JSON.stringify(trimmed);

  if (Platform.OS === 'web') {
    try {
      window.localStorage.setItem(WELCOME_DISMISSED_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage write failure.
    }
  } else if (await isSecureStoreAvailable()) {
    try {
      await SecureStore.setItemAsync(
        WELCOME_DISMISSED_STORAGE_KEY,
        serialized,
        SECURE_STORE_OPTIONS
      );
    } catch {
      // Ignore storage write failure.
    }
  }

  return new Set(trimmed);
}

export interface WelcomeInferenceInput {
  userId: number | null;
  dismissedLoaded: boolean;
  dismissedUserIds: ReadonlySet<number>;
  badgesLoaded: boolean;
  badgesLoggedIn: boolean;
  badgeCount: number;
  profileLoaded: boolean;
  profileLoggedIn: boolean;
  xpTotal: number;
  level: number;
  coinBalance: number;
}

/**
 * Conservative client-side new-user inference rule for Map welcome guidance.
 *
 * Because the phase-1 app login handoff (`exchange_token.php` / `poll_exchange.php`) does not
 * return an `is_new_user` flag (unlike Web `callback.php` redirecting to `/map.html?welcome=1`),
 * we infer a demonstrably brand-new account strictly and fail-closed:
 *
 * Show ONLY when ALL conditions hold simultaneously:
 * 1. Authenticated account with valid positive `userId`.
 * 2. Local dismissed-user store (`kankore_welcome_dismissed_v1`) has loaded and does NOT contain `userId`.
 * 3. `GET /api/get_user_badges.php` succeeded with `logged_in === true` AND `badgeCount === 0`.
 * 4. `GET /api/profile_summary.php` succeeded with `logged_in === true` AND `xpTotal === 0`
 *    AND `level === 1` AND `coinBalance === 0`.
 *
 * If either API is loading, errored, or guest, or the user has any progress at all, returns `false`.
 */
export function shouldShowWelcomeGuide(input: WelcomeInferenceInput): boolean {
  if (input.userId === null || !Number.isInteger(input.userId) || input.userId <= 0) {
    return false;
  }
  if (!input.dismissedLoaded || input.dismissedUserIds.has(input.userId)) {
    return false;
  }
  if (!input.badgesLoaded || !input.badgesLoggedIn || input.badgeCount !== 0) {
    return false;
  }
  if (
    !input.profileLoaded ||
    !input.profileLoggedIn ||
    input.xpTotal !== 0 ||
    input.level !== 1 ||
    input.coinBalance !== 0
  ) {
    return false;
  }
  return true;
}
