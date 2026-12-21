import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { create } from 'zustand';

import {
  DEFAULT_LANGUAGE,
  isSupportedLanguage,
  LANGUAGE_STORAGE_KEY,
  LEGACY_LANGUAGE_STORAGE_KEY,
  normalizeLanguageCode,
  type LanguageCode,
} from '@/i18n/types';

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

async function isSecureStoreAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') {
    return false;
  }
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

async function readPersistedLanguage(): Promise<LanguageCode | null> {
  if (Platform.OS === 'web') {
    try {
      const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (saved) {
        return normalizeLanguageCode(saved);
      }
      const legacy = window.localStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY);
      if (legacy) {
        return normalizeLanguageCode(legacy);
      }
    } catch {
      // Ignore storage failures on restricted web contexts.
    }
    return null;
  }

  if (await isSecureStoreAvailable()) {
    try {
      const saved = await SecureStore.getItemAsync(LANGUAGE_STORAGE_KEY, SECURE_STORE_OPTIONS);
      if (saved && saved.trim().length > 0) {
        return normalizeLanguageCode(saved);
      }
    } catch {
      // Ignore storage read failures and keep default.
    }
  }
  return null;
}

async function writePersistedLanguage(lang: LanguageCode): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      document.cookie = `${LANGUAGE_STORAGE_KEY}=${lang}; Path=/; SameSite=Lax; Max-Age=31536000`;
    } catch {
      // Ignore storage write failures.
    }
    return;
  }

  if (await isSecureStoreAvailable()) {
    try {
      await SecureStore.setItemAsync(LANGUAGE_STORAGE_KEY, lang, SECURE_STORE_OPTIONS);
    } catch {
      // Non-fatal: in-memory state still updates.
    }
  }
}

interface LanguageState {
  language: LanguageCode;
  hydrated: boolean;
  /** True when the user (or saved device storage) explicitly set a language. */
  hasExplicitPreference: boolean;
  hydrate: () => Promise<void>;
  setLanguage: (next: LanguageCode) => Promise<void>;
  /**
   * Aligns with server `users.language` returned by `retarn.php` / login handoff
   * ONLY when the user has not explicitly persisted a device language yet
   * (matching Web `kobe_language` device precedence while honoring server user default).
   */
  syncFromServerUserLanguage: (serverLang: string | null | undefined) => void;
}

let hydratePromise: Promise<void> | null = null;

export const useLanguageStore = create<LanguageState>((set, get) => ({
  language: DEFAULT_LANGUAGE,
  hydrated: false,
  hasExplicitPreference: false,

  hydrate: async () => {
    if (get().hydrated) return;
    if (hydratePromise) return hydratePromise;

    hydratePromise = (async () => {
      const saved = await readPersistedLanguage();
      if (saved) {
        set({
          language: saved,
          hydrated: true,
          hasExplicitPreference: true,
        });
      } else {
        set({
          hydrated: true,
        });
      }
    })().finally(() => {
      hydratePromise = null;
    });

    return hydratePromise;
  },

  setLanguage: async (next: LanguageCode) => {
    if (!isSupportedLanguage(next)) return;
    set({
      language: next,
      hydrated: true,
      hasExplicitPreference: true,
    });
    await writePersistedLanguage(next);
  },

  syncFromServerUserLanguage: (serverLang: string | null | undefined) => {
    if (!serverLang || get().hasExplicitPreference) {
      return;
    }
    const normalized = normalizeLanguageCode(serverLang);
    if (normalized !== get().language) {
      set({ language: normalized });
    }
  },
}));

export function getCurrentLanguage(): LanguageCode {
  return useLanguageStore.getState().language;
}
