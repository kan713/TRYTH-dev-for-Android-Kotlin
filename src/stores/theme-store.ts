import * as SecureStore from 'expo-secure-store';
import { Appearance, Platform } from 'react-native';
import { create } from 'zustand';

/**
 * Theme preference (v2.7.0): system / light / dark / schedule.
 *
 * The resolved scheme is applied through `Appearance.setColorScheme`, so every
 * existing `useColorScheme()` call site (screens, MapLibre styles, native
 * dialogs) follows the setting without each component subscribing to this
 * store. `system` clears the override and follows the OS again.
 */

export type ThemeMode = 'system' | 'light' | 'dark' | 'schedule';

const STORAGE_KEY = 'mapriddle_theme_settings';

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export interface ThemeSettings {
  mode: ThemeMode;
  /** "HH:MM" local time when dark mode starts in schedule mode. */
  darkStart: string;
  /** "HH:MM" local time when dark mode ends in schedule mode. */
  darkEnd: string;
}

const DEFAULT_SETTINGS: ThemeSettings = {
  mode: 'system',
  darkStart: '19:00',
  darkEnd: '07:00',
};

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark' || value === 'schedule';
}

export function isValidTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function minutesOfDay(value: string): number {
  const [h, m] = value.split(':').map((n) => parseInt(n, 10) || 0);
  return h * 60 + m;
}

/** Resolves schedule mode for a given date (handles overnight ranges). */
export function isDarkBySchedule(settings: ThemeSettings, now: Date = new Date()): boolean {
  const start = minutesOfDay(settings.darkStart);
  const end = minutesOfDay(settings.darkEnd);
  const current = now.getHours() * 60 + now.getMinutes();
  if (start === end) return false;
  if (start < end) return current >= start && current < end;
  return current >= start || current < end;
}

function applySettings(settings: ThemeSettings): void {
  if (Platform.OS === 'web') return;
  try {
    if (settings.mode === 'system') {
      Appearance.setColorScheme('auto');
    } else if (settings.mode === 'schedule') {
      Appearance.setColorScheme(isDarkBySchedule(settings) ? 'dark' : 'light');
    } else {
      Appearance.setColorScheme(settings.mode);
    }
  } catch {
    // Appearance override is best-effort; the OS scheme remains as fallback.
  }
}

async function readPersisted(): Promise<ThemeSettings | null> {
  try {
    let raw: string | null = null;
    if (Platform.OS === 'web') {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } else if (await SecureStore.isAvailableAsync()) {
      raw = await SecureStore.getItemAsync(STORAGE_KEY, SECURE_STORE_OPTIONS);
    }
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ThemeSettings>;
    return {
      mode: isThemeMode(parsed.mode) ? parsed.mode : DEFAULT_SETTINGS.mode,
      darkStart:
        typeof parsed.darkStart === 'string' && isValidTime(parsed.darkStart)
          ? parsed.darkStart
          : DEFAULT_SETTINGS.darkStart,
      darkEnd:
        typeof parsed.darkEnd === 'string' && isValidTime(parsed.darkEnd)
          ? parsed.darkEnd
          : DEFAULT_SETTINGS.darkEnd,
    };
  } catch {
    return null;
  }
}

async function writePersisted(settings: ThemeSettings): Promise<void> {
  try {
    const raw = JSON.stringify(settings);
    if (Platform.OS === 'web') {
      window.localStorage.setItem(STORAGE_KEY, raw);
    } else if (await SecureStore.isAvailableAsync()) {
      await SecureStore.setItemAsync(STORAGE_KEY, raw, SECURE_STORE_OPTIONS);
    }
  } catch {
    // Non-fatal: in-memory state still applies for this session.
  }
}

interface ThemeState extends ThemeSettings {
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setMode: (mode: ThemeMode) => void;
  setSchedule: (darkStart: string, darkEnd: string) => void;
  /** Re-apply schedule resolution (called on a minute tick from the root layout). */
  refreshSchedule: () => void;
}

let hydratePromise: Promise<void> | null = null;

export const useThemeStore = create<ThemeState>((set, get) => ({
  ...DEFAULT_SETTINGS,
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) return;
    if (hydratePromise) return hydratePromise;
    hydratePromise = (async () => {
      const saved = await readPersisted();
      const settings = saved ?? DEFAULT_SETTINGS;
      set({ ...settings, hydrated: true });
      applySettings(settings);
    })().finally(() => {
      hydratePromise = null;
    });
    return hydratePromise;
  },

  setMode: (mode) => {
    const settings: ThemeSettings = { mode, darkStart: get().darkStart, darkEnd: get().darkEnd };
    set({ mode });
    applySettings(settings);
    void writePersisted(settings);
  },

  setSchedule: (darkStart, darkEnd) => {
    if (!isValidTime(darkStart) || !isValidTime(darkEnd)) return;
    const settings: ThemeSettings = { mode: get().mode, darkStart, darkEnd };
    set({ darkStart, darkEnd });
    applySettings(settings);
    void writePersisted(settings);
  },

  refreshSchedule: () => {
    const { mode, darkStart, darkEnd } = get();
    if (mode === 'schedule') {
      applySettings({ mode, darkStart, darkEnd });
    }
  },
}));
