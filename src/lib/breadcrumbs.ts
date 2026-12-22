import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

import {
  appendBreadcrumb,
  type BreadcrumbEntry,
  parseBreadcrumbs,
  serializeBreadcrumbs,
} from './breadcrumb-buffer';

let entries: readonly BreadcrumbEntry[] = [];
const listeners = new Set<() => void>();
let dbPromise: Promise<SQLite.SQLiteDatabase> | undefined;
let hydration: Promise<void> | undefined;
let queue = Promise.resolve();
let persistQueued = false;

function emit() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Keep notifying other subscribers.
    }
  }
}

export function getBreadcrumbs(): readonly BreadcrumbEntry[] {
  return entries;
}

export function subscribeBreadcrumbs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recordBreadcrumb(name: string): void {
  try {
    const previous = entries;
    entries = appendBreadcrumb(entries, { at: Date.now(), name });
    if (entries === previous) return;
    emit();
    schedulePersist();
  } catch {
    // Logging must never interrupt the action.
  }
}

function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('kankore_breadcrumbs.db');
      await db.execAsync(
        'CREATE TABLE IF NOT EXISTS breadcrumb_store (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL);',
      );
      return db;
    })().catch((error) => {
      dbPromise = undefined;
      throw error;
    });
  }
  return dbPromise;
}

function schedulePersist(force = false) {
  if (Platform.OS === 'web' || (persistQueued && !force)) return;
  persistQueued = true;
  queue = queue.then(async () => {
    persistQueued = false;
    // The launch event is recorded before the previous session is read.
    await hydration;
    const db = await getDb();
    await db.runAsync(
      'INSERT INTO breadcrumb_store (id, payload) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET payload = excluded.payload',
      serializeBreadcrumbs(entries),
    );
  }).catch(() => {});
}

export async function flushBreadcrumbs(): Promise<void> {
  schedulePersist(true);
  let pending;
  do {
    pending = queue;
    await pending;
  } while (pending !== queue);
}

export async function hydrateBreadcrumbs(): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!hydration) {
    hydration = (async () => {
      const db = await getDb();
      const row = await db.getFirstAsync<{ payload: string }>(
        'SELECT payload FROM breadcrumb_store WHERE id = 1',
      );
      let merged = parseBreadcrumbs(row?.payload);
      for (const entry of entries) merged = appendBreadcrumb(merged, entry);
      entries = merged;
      emit();
    })().catch(() => {});
  }
  return hydration;
}
