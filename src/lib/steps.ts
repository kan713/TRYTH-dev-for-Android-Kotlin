import * as SecureStore from 'expo-secure-store';
import { Pedometer } from 'expo-sensors';
import { Platform } from 'react-native';

/**
 * Local storage key for Android pedometer daily totals and last observed counter.
 * Uses the same persistence mechanism as `welcome-guide.ts` and `language-store.ts`
 * (`expo-secure-store` on native, `window.localStorage` on web).
 */
export const ANDROID_STEPS_STORAGE_KEY = 'kankore_steps_android_v1';

const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

/** Keep at most 14 days of daily step totals to keep SecureStore payload small (< 400 bytes). */
const MAX_STORED_DAYS = 14;

/** CMPedometer retains at most 7 days of historical step data on iOS. */
const IOS_HISTORY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** Throttle Android persistence writes: persist at most every 5 seconds or every 20 steps. */
const PERSIST_THROTTLE_MS = 5000;
const PERSIST_STEP_BATCH = 20;

export interface StepCounts {
  today: number;
  week: number;
}

export interface AndroidStepsStorageState {
  v: 1;
  /** Local YYYY-MM-DD -> accumulated steps for that day. */
  days: Record<string, number>;
  /** Last observed cumulative counter value from watchStepCount, or null if none yet. */
  lastCounter: number | null;
  /** Local YYYY-MM-DD when lastCounter was observed, or null. */
  lastDate: string | null;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * Formats a Date as a local-time `YYYY-MM-DD` key (never UTC).
 */
export function formatLocalDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/**
 * Returns local 00:00:00.000 of the given date.
 */
export function getLocalStartOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

/**
 * Returns Monday 00:00:00.000 local time for the week containing `now`.
 */
export function getLocalStartOfWeek(now: Date): Date {
  const dayOfWeek = now.getDay(); // 0 = Sun, 1 = Mon, ..., 6 = Sat
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - daysSinceMonday,
    0,
    0,
    0,
    0
  );
}

/**
 * Returns all local `YYYY-MM-DD` keys from Monday of the current week through `now` (inclusive).
 */
export function getCurrentWeekDateKeys(now: Date): string[] {
  const monday = getLocalStartOfWeek(now);
  const todayStart = getLocalStartOfDay(now);
  const keys: string[] = [];

  for (let offset = 0; offset < 7; offset += 1) {
    const cursor = new Date(
      monday.getFullYear(),
      monday.getMonth(),
      monday.getDate() + offset,
      0,
      0,
      0,
      0
    );
    if (cursor.getTime() > todayStart.getTime()) {
      break;
    }
    keys.push(formatLocalDateKey(cursor));
  }

  return keys;
}

function createEmptyAndroidState(): AndroidStepsStorageState {
  return {
    v: 1,
    days: {},
    lastCounter: null,
    lastDate: null,
  };
}

function isValidDateKey(key: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(key);
}

function pruneDays(days: Record<string, number>, now: Date): Record<string, number> {
  const cutoff = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - (MAX_STORED_DAYS - 1),
    0,
    0,
    0,
    0
  );
  const cutoffKey = formatLocalDateKey(cutoff);
  const pruned: Record<string, number> = {};

  for (const [key, value] of Object.entries(days)) {
    if (
      isValidDateKey(key) &&
      key >= cutoffKey &&
      typeof value === 'number' &&
      Number.isFinite(value) &&
      value >= 0
    ) {
      pruned[key] = Math.floor(value);
    }
  }

  return pruned;
}

function parseAndroidState(raw: string | null, now: Date): AndroidStepsStorageState {
  if (!raw) return createEmptyAndroidState();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return createEmptyAndroidState();
    }
    const record = parsed as Record<string, unknown>;
    const rawDays =
      record.days && typeof record.days === 'object' && !Array.isArray(record.days)
        ? (record.days as Record<string, number>)
        : {};
    const lastCounter =
      typeof record.lastCounter === 'number' &&
      Number.isFinite(record.lastCounter) &&
      record.lastCounter >= 0
        ? Math.floor(record.lastCounter)
        : null;
    const lastDate =
      typeof record.lastDate === 'string' && isValidDateKey(record.lastDate)
        ? record.lastDate
        : null;

    return {
      v: 1,
      days: pruneDays(rawDays, now),
      lastCounter,
      lastDate,
    };
  } catch {
    return createEmptyAndroidState();
  }
}

async function isSecureStoreAvailable(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return await SecureStore.isAvailableAsync();
  } catch {
    return false;
  }
}

export async function loadAndroidStepsState(now = new Date()): Promise<AndroidStepsStorageState> {
  let raw: string | null = null;

  if (Platform.OS === 'web') {
    try {
      raw = window.localStorage.getItem(ANDROID_STEPS_STORAGE_KEY);
    } catch {
      raw = null;
    }
  } else if (await isSecureStoreAvailable()) {
    try {
      raw = await SecureStore.getItemAsync(ANDROID_STEPS_STORAGE_KEY, SECURE_STORE_OPTIONS);
    } catch {
      raw = null;
    }
  }

  return parseAndroidState(raw, now);
}

export async function saveAndroidStepsState(
  state: AndroidStepsStorageState,
  now = new Date()
): Promise<void> {
  const payload: AndroidStepsStorageState = {
    v: 1,
    days: pruneDays(state.days, now),
    lastCounter: state.lastCounter,
    lastDate: state.lastDate,
  };
  const serialized = JSON.stringify(payload);

  if (Platform.OS === 'web') {
    try {
      window.localStorage.setItem(ANDROID_STEPS_STORAGE_KEY, serialized);
    } catch {
      // Ignore storage write failure.
    }
  } else if (await isSecureStoreAvailable()) {
    try {
      await SecureStore.setItemAsync(ANDROID_STEPS_STORAGE_KEY, serialized, SECURE_STORE_OPTIONS);
    } catch {
      // Ignore storage write failure.
    }
  }
}

/**
 * Pure reducer for a new Android `Pedometer.watchStepCount` observation.
 *
 * Rules:
 * - Add only positive deltas to the current day's total.
 * - On date change, start the new day from the current counter baseline (avoiding
 *   attributing overnight/background steps to the wrong day).
 * - If the counter decreases (device reboot or listener restart), rebase to the new
 *   counter without subtracting anything.
 */
export function applyAndroidStepObservation(
  prev: AndroidStepsStorageState,
  rawCounter: number,
  now = new Date()
): { next: AndroidStepsStorageState; addedSteps: number; changed: boolean } {
  if (!Number.isFinite(rawCounter) || rawCounter < 0) {
    return { next: prev, addedSteps: 0, changed: false };
  }

  const counter = Math.floor(rawCounter);
  const todayKey = formatLocalDateKey(now);
  const days = pruneDays(prev.days, now);

  if (prev.lastCounter === null || prev.lastDate === null) {
    if (days[todayKey] === undefined) {
      days[todayKey] = 0;
    }
    return {
      next: {
        v: 1,
        days,
        lastCounter: counter,
        lastDate: todayKey,
      },
      addedSteps: 0,
      changed: true,
    };
  }

  if (prev.lastDate !== todayKey) {
    // Date changed: start the new day from the current counter baseline.
    if (days[todayKey] === undefined) {
      days[todayKey] = 0;
    }
    return {
      next: {
        v: 1,
        days,
        lastCounter: counter,
        lastDate: todayKey,
      },
      addedSteps: 0,
      changed: true,
    };
  }

  // Same day
  if (counter > prev.lastCounter) {
    const delta = counter - prev.lastCounter;
    days[todayKey] = (days[todayKey] ?? 0) + delta;
    return {
      next: {
        v: 1,
        days,
        lastCounter: counter,
        lastDate: todayKey,
      },
      addedSteps: delta,
      changed: true,
    };
  }

  if (counter < prev.lastCounter) {
    // Device reboot or subscription restart: rebase without subtracting anything.
    return {
      next: {
        v: 1,
        days,
        lastCounter: counter,
        lastDate: todayKey,
      },
      addedSteps: 0,
      changed: true,
    };
  }

  return { next: prev, addedSteps: 0, changed: false };
}

/**
 * Computes today's steps and this week's total (Monday 00:00 local -> now)
 * from the persisted Android daily totals.
 */
export function computeStepCountsFromDays(
  days: Readonly<Record<string, number>>,
  now = new Date()
): StepCounts {
  const todayKey = formatLocalDateKey(now);
  const weekKeys = getCurrentWeekDateKeys(now);

  const today = Math.max(0, Math.floor(days[todayKey] ?? 0));
  let week = 0;
  for (const key of weekKeys) {
    week += Math.max(0, Math.floor(days[key] ?? 0));
  }

  return { today, week };
}

/**
 * Queries iOS CMPedometer per day from Monday 00:00 local time through `now`.
 * Defensively clamps every query start to the last 7 days (CMPedometer history limit).
 */
export async function fetchIosStepCounts(now = new Date()): Promise<StepCounts> {
  const monday = getLocalStartOfWeek(now);
  const todayStart = getLocalStartOfDay(now);
  const sevenDaysAgoMs = now.getTime() - IOS_HISTORY_WINDOW_MS;

  const queries: { isToday: boolean; start: Date; end: Date }[] = [];

  for (let offset = 0; offset < 7; offset += 1) {
    const dayStart = new Date(
      monday.getFullYear(),
      monday.getMonth(),
      monday.getDate() + offset,
      0,
      0,
      0,
      0
    );
    if (dayStart.getTime() > todayStart.getTime()) {
      break;
    }

    const isToday = dayStart.getTime() === todayStart.getTime();
    const dayEnd = isToday
      ? now
      : new Date(
          dayStart.getFullYear(),
          dayStart.getMonth(),
          dayStart.getDate() + 1,
          0,
          0,
          0,
          0
        );

    const clampedStartMs = Math.max(dayStart.getTime(), sevenDaysAgoMs);
    if (clampedStartMs >= dayEnd.getTime()) {
      continue;
    }

    queries.push({
      isToday,
      start: new Date(clampedStartMs),
      end: dayEnd,
    });
  }

  const results = await Promise.all(
    queries.map(async (q) => {
      try {
        const res = await Pedometer.getStepCountAsync(q.start, q.end);
        const steps =
          typeof res?.steps === 'number' && Number.isFinite(res.steps) && res.steps > 0
            ? Math.floor(res.steps)
            : 0;
        return { isToday: q.isToday, steps };
      } catch {
        return { isToday: q.isToday, steps: 0 };
      }
    })
  );

  let today = 0;
  let week = 0;
  for (const item of results) {
    week += item.steps;
    if (item.isToday) {
      today = item.steps;
    }
  }

  return { today, week };
}

/**
 * Shared singleton manager for Android foreground `watchStepCount` accumulation
 * and throttled persistence so that:
 * - Multiple screens/hooks see consistent live counts without duplicate subscriptions.
 * - Writes to SecureStore are batched (every 5s or 20 steps) and flushed on pause/stop.
 */
type StepsListener = (counts: StepCounts) => void;

class AndroidStepsTracker {
  private state: AndroidStepsStorageState | null = null;
  private hydratePromise: Promise<AndroidStepsStorageState> | null = null;
  private subscription: ReturnType<typeof Pedometer.watchStepCount> | null = null;
  private listeners = new Set<StepsListener>();
  private dirty = false;
  private pendingStepsSincePersist = 0;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  async hydrate(now = new Date()): Promise<StepCounts> {
    if (!this.state) {
      if (!this.hydratePromise) {
        this.hydratePromise = loadAndroidStepsState(now).then((loaded) => {
          this.state = loaded;
          this.hydratePromise = null;
          return loaded;
        });
      }
      await this.hydratePromise;
    }
    return this.getCounts(now);
  }

  getCounts(now = new Date()): StepCounts {
    if (!this.state) {
      return { today: 0, week: 0 };
    }
    return computeStepCountsFromDays(this.state.days, now);
  }

  subscribeCounts(listener: StepsListener): () => void {
    this.listeners.add(listener);
    if (this.state) {
      listener(this.getCounts());
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(now = new Date()): void {
    const counts = this.getCounts(now);
    this.listeners.forEach((listener) => {
      try {
        listener(counts);
      } catch {
        // Ignore subscriber errors.
      }
    });
  }

  async startWatching(): Promise<void> {
    if (Platform.OS !== 'android') return;
    await this.hydrate();
    if (this.subscription) return;

    try {
      this.subscription = Pedometer.watchStepCount((result) => {
        const now = new Date();
        const current = this.state ?? createEmptyAndroidState();
        const { next, addedSteps, changed } = applyAndroidStepObservation(
          current,
          result.steps,
          now
        );
        if (!changed) return;

        this.state = next;
        this.dirty = true;
        this.pendingStepsSincePersist += addedSteps;
        this.emit(now);
        this.schedulePersist();
      });
    } catch {
      this.subscription = null;
    }
  }

  stopWatching(): void {
    if (this.subscription) {
      try {
        this.subscription.remove();
      } catch {
        // Ignore cleanup errors.
      }
      this.subscription = null;
    }
    void this.flush();
  }

  resync(now = new Date()): StepCounts {
    const counts = this.getCounts(now);
    this.emit(now);
    return counts;
  }

  private schedulePersist(): void {
    if (this.pendingStepsSincePersist >= PERSIST_STEP_BATCH) {
      void this.flush();
      return;
    }
    if (this.persistTimer) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.flush();
    }, PERSIST_THROTTLE_MS);
  }

  async flush(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (!this.dirty || !this.state) return;
    this.dirty = false;
    this.pendingStepsSincePersist = 0;
    await saveAndroidStepsState(this.state, new Date());
  }
}

export const androidStepsTracker = new AndroidStepsTracker();
