import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const SESSION_TOKEN_KEY = 'kankore_session_token';

/**
 * Matches iOS SessionStore.swift (`kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly`).
 */
const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

let cachedToken: string | null = null;

async function isSecureStoreSupported(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

/**
 * Synchronous read of the in-memory session token cache.
 * Populated by `loadSessionToken` on startup and updated by `saveSessionToken` / `clearSessionToken`.
 */
export function getCachedSessionToken(): string | null {
  return cachedToken;
}

/**
 * Persists the PHPSESSID session token into encrypted device storage (iOS Keychain / Android Keystore).
 */
export async function saveSessionToken(token: string): Promise<void> {
  const normalized = token.trim();
  if (!normalized) {
    throw new Error('Cannot save an empty session token.');
  }
  cachedToken = normalized;
  if (await isSecureStoreSupported()) {
    await SecureStore.setItemAsync(SESSION_TOKEN_KEY, normalized, SECURE_STORE_OPTIONS);
  }
}

/**
 * Loads the persisted session token from encrypted device storage into memory.
 */
export async function loadSessionToken(): Promise<string | null> {
  if (await isSecureStoreSupported()) {
    try {
      const value = await SecureStore.getItemAsync(SESSION_TOKEN_KEY, SECURE_STORE_OPTIONS);
      cachedToken = value && value.trim().length > 0 ? value.trim() : null;
      return cachedToken;
    } catch {
      cachedToken = null;
      return null;
    }
  }
  return cachedToken;
}

/**
 * Clears the persisted session token from memory and encrypted device storage.
 */
export async function clearSessionToken(): Promise<void> {
  cachedToken = null;
  if (await isSecureStoreSupported()) {
    try {
      await SecureStore.deleteItemAsync(SESSION_TOKEN_KEY, SECURE_STORE_OPTIONS);
    } catch {
      // Ignore errors when the item does not exist.
    }
  }
}
