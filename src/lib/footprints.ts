import * as Location from 'expo-location';
import * as SQLite from 'expo-sqlite';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { Colors } from '@/constants/theme';
import { calculateDistanceMeters } from '@/lib/geo';
import { formatLocalDateKey } from '@/lib/steps';

export const FOOTPRINT_RECORDING_TASK = 'kankore-footprint-recording';

const DB_NAME = 'kankore_footprints.db';
const META_RECORDING_ENABLED_KEY = 'recording_enabled';
const RAW_POINTS_RETENTION_DAYS = 90;
const RAW_POINTS_RETENTION_MS = RAW_POINTS_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const MAX_ACCEPTED_ACCURACY_M = 50;
const MAX_IMPLIED_SPEED_MPS = 55;
const DEFAULT_GEOHASH_PRECISION = 7;

const GEOHASH_BASE32 = '0123456789bcdefghjkmnpqrstuvwxyz';
const GEOHASH_DECODE_MAP: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  for (let i = 0; i < GEOHASH_BASE32.length; i += 1) {
    map[GEOHASH_BASE32[i]] = i;
  }
  return map;
})();

export interface GeohashBounds {
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
}

export interface FootprintPoint {
  id: number;
  ts: number;
  lat: number;
  lng: number;
  accuracy: number | null;
}

export interface VisitedCell {
  cell: string;
  firstDate: string;
  lastDate: string;
}

interface IncomingPoint {
  ts: number;
  lat: number;
  lng: number;
  accuracy: number | null;
}

interface LocationTaskPayload {
  locations?: Location.LocationObject[];
  location?: Location.LocationObject;
}

type FootprintListener = () => void;

const updateListeners = new Set<FootprintListener>();
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function emitFootprintUpdate(): void {
  updateListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore subscriber errors.
    }
  });
}

export function subscribeFootprintUpdates(listener: FootprintListener): () => void {
  updateListeners.add(listener);
  return () => {
    updateListeners.delete(listener);
  };
}

/**
 * Encodes WGS84 (lat, lng) into a standard base32 geohash of the given precision.
 * Precision 7 corresponds to roughly a 153m x 153m cell.
 */
export function encodeGeohash(
  lat: number,
  lng: number,
  precision: number = DEFAULT_GEOHASH_PRECISION
): string {
  const clampedLat = Math.max(-90, Math.min(90, lat));
  const clampedLng = Math.max(-180, Math.min(180, lng));
  const targetLen = Math.max(1, Math.floor(precision));

  let latMin = -90;
  let latMax = 90;
  let lngMin = -180;
  let lngMax = 180;
  let isEven = true;
  let bit = 0;
  let ch = 0;
  let hash = '';

  while (hash.length < targetLen) {
    if (isEven) {
      const mid = (lngMin + lngMax) / 2;
      if (clampedLng >= mid) {
        ch |= 1 << (4 - bit);
        lngMin = mid;
      } else {
        lngMax = mid;
      }
    } else {
      const mid = (latMin + latMax) / 2;
      if (clampedLat >= mid) {
        ch |= 1 << (4 - bit);
        latMin = mid;
      } else {
        latMax = mid;
      }
    }

    isEven = !isEven;
    if (bit < 4) {
      bit += 1;
    } else {
      hash += GEOHASH_BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }

  return hash;
}

/**
 * Decodes a standard base32 geohash string into its WGS84 bounding box.
 * Returns null if the input is empty or contains invalid geohash characters.
 */
export function decodeGeohashBounds(cell: string): GeohashBounds | null {
  if (typeof cell !== 'string') return null;
  const normalized = cell.trim().toLowerCase();
  if (normalized.length === 0) return null;

  let minLat = -90;
  let maxLat = 90;
  let minLng = -180;
  let maxLng = 180;
  let isEven = true;

  for (let i = 0; i < normalized.length; i += 1) {
    const val = GEOHASH_DECODE_MAP[normalized[i]];
    if (val === undefined) return null;

    for (let mask = 16; mask > 0; mask >>= 1) {
      if (isEven) {
        const mid = (minLng + maxLng) / 2;
        if ((val & mask) !== 0) {
          minLng = mid;
        } else {
          maxLng = mid;
        }
      } else {
        const mid = (minLat + maxLat) / 2;
        if ((val & mask) !== 0) {
          minLat = mid;
        } else {
          maxLat = mid;
        }
      }
      isEven = !isEven;
    }
  }

  return { minLat, minLng, maxLat, maxLng };
}

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS points (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          ts INTEGER NOT NULL,
          lat REAL NOT NULL,
          lng REAL NOT NULL,
          accuracy REAL
        );
        CREATE INDEX IF NOT EXISTS idx_points_ts ON points (ts);
        CREATE TABLE IF NOT EXISTS matched_traces (
          seg_start_id INTEGER PRIMARY KEY,
          seg_end_id INTEGER NOT NULL,
          geometry TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS match_attempts (
          seg_start_id INTEGER PRIMARY KEY,
          attempts INTEGER NOT NULL,
          last_attempt_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS daily_aggregates (
          date TEXT PRIMARY KEY,
          distance_m REAL NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS visited_cells (
          cell TEXT PRIMARY KEY,
          first_date TEXT NOT NULL,
          last_date TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS meta (
          key TEXT PRIMARY KEY,
          value TEXT
        );
      `);
      return db;
    })().catch((error) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

function enqueueWrite<T>(work: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(work, work);
  writeQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function getLocalDayBoundsMs(dateKey: string): { startMs: number; endMs: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const start = new Date(year, month, day, 0, 0, 0, 0);
  const end = new Date(year, month, day + 1, 0, 0, 0, 0);
  return { startMs: start.getTime(), endMs: end.getTime() };
}

function isAcceptableAccuracy(accuracy: number | null): boolean {
  return (
    accuracy !== null &&
    Number.isFinite(accuracy) &&
    accuracy >= 0 &&
    accuracy <= MAX_ACCEPTED_ACCURACY_M
  );
}

function extractIncomingPoints(data: unknown): IncomingPoint[] {
  if (!data || typeof data !== 'object') return [];

  const payload = data as LocationTaskPayload & Partial<Location.LocationObject>;
  let rawLocations: Location.LocationObject[] = [];

  if (Array.isArray(payload.locations)) {
    rawLocations = payload.locations;
  } else if (payload.location && typeof payload.location === 'object') {
    rawLocations = [payload.location];
  } else if (payload.coords && typeof payload.coords === 'object') {
    rawLocations = [payload as Location.LocationObject];
  }

  const parsed: IncomingPoint[] = [];
  for (const loc of rawLocations) {
    if (!loc || typeof loc !== 'object' || !loc.coords) continue;
    const { latitude, longitude, accuracy } = loc.coords;
    if (
      typeof latitude !== 'number' ||
      !Number.isFinite(latitude) ||
      typeof longitude !== 'number' ||
      !Number.isFinite(longitude)
    ) {
      continue;
    }
    const ts =
      typeof loc.timestamp === 'number' && Number.isFinite(loc.timestamp) && loc.timestamp > 0
        ? Math.floor(loc.timestamp)
        : Date.now();
    const normalizedAccuracy =
      typeof accuracy === 'number' && Number.isFinite(accuracy) ? accuracy : null;

    parsed.push({
      ts,
      lat: latitude,
      lng: longitude,
      accuracy: normalizedAccuracy,
    });
  }

  parsed.sort((a, b) => a.ts - b.ts);
  return parsed;
}

async function upsertVisitedCellWithDb(
  db: SQLite.SQLiteDatabase,
  cell: string,
  dateKey: string
): Promise<void> {
  await db.runAsync(
    `INSERT INTO visited_cells (cell, first_date, last_date)
     VALUES (?, ?, ?)
     ON CONFLICT(cell) DO UPDATE SET
       first_date = CASE
         WHEN excluded.first_date < visited_cells.first_date THEN excluded.first_date
         ELSE visited_cells.first_date
       END,
       last_date = CASE
         WHEN excluded.last_date > visited_cells.last_date THEN excluded.last_date
         ELSE visited_cells.last_date
       END`,
    cell,
    dateKey,
    dateKey
  );
}

async function processLocationBatch(points: IncomingPoint[]): Promise<void> {
  if (Platform.OS === 'web' || points.length === 0) return;

  await enqueueWrite(async () => {
    const db = await getDb();
    const cutoffMs = Date.now() - RAW_POINTS_RETENTION_MS;

    await db.withTransactionAsync(async () => {
      for (const point of points) {
        const dateKey = formatLocalDateKey(new Date(point.ts));
        const dayBounds = getLocalDayBoundsMs(dateKey);

        let prev: { ts: number; lat: number; lng: number; accuracy: number | null } | null = null;
        if (dayBounds) {
          prev = await db.getFirstAsync<{
            ts: number;
            lat: number;
            lng: number;
            accuracy: number | null;
          }>(
            `SELECT ts, lat, lng, accuracy
             FROM points
             WHERE ts >= ? AND ts <= ?
             ORDER BY ts DESC, id DESC
             LIMIT 1`,
            dayBounds.startMs,
            point.ts
          );
        }

        await db.runAsync(
          `INSERT INTO points (ts, lat, lng, accuracy) VALUES (?, ?, ?, ?)`,
          point.ts,
          point.lat,
          point.lng,
          point.accuracy
        );

        if (
          prev &&
          isAcceptableAccuracy(prev.accuracy) &&
          isAcceptableAccuracy(point.accuracy)
        ) {
          const dtSec = (point.ts - prev.ts) / 1000;
          if (dtSec > 0) {
            const distM = calculateDistanceMeters(prev.lat, prev.lng, point.lat, point.lng);
            if (Number.isFinite(distM) && distM > 0 && distM / dtSec <= MAX_IMPLIED_SPEED_MPS) {
              await db.runAsync(
                `INSERT INTO daily_aggregates (date, distance_m)
                 VALUES (?, ?)
                 ON CONFLICT(date) DO UPDATE SET
                   distance_m = daily_aggregates.distance_m + excluded.distance_m`,
                dateKey,
                distM
              );
            }
          }
        }

        const cell = encodeGeohash(point.lat, point.lng, DEFAULT_GEOHASH_PRECISION);
        await upsertVisitedCellWithDb(db, cell, dateKey);
      }

      // Prune raw points older than 90 days once per batch.
      await prunePoints(db, cutoffMs);
    });
  });

  emitFootprintUpdate();
}

// Register the background location task at module scope so headless OS launches find it.
if (Platform.OS !== 'web') {
  try {
    if (!TaskManager.isTaskDefined(FOOTPRINT_RECORDING_TASK)) {
      TaskManager.defineTask(FOOTPRINT_RECORDING_TASK, async ({ data, error }) => {
        try {
          if (error) {
            console.warn('[footprints] location task error:', error.message ?? error);
            return;
          }
          const points = extractIncomingPoints(data);
          if (points.length === 0) return;
          await processLocationBatch(points);
        } catch (err) {
          console.warn('[footprints] failed to process location batch:', err);
        }
      });
    }
  } catch (err) {
    console.warn('[footprints] failed to define background task:', err);
  }
}

export async function isFootprintEnabled(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM meta WHERE key = ?`,
      META_RECORDING_ENABLED_KEY
    );
    return row?.value === '1';
  } catch {
    return false;
  }
}

export async function setFootprintEnabled(enabled: boolean): Promise<void> {
  if (Platform.OS === 'web') return;
  await enqueueWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      META_RECORDING_ENABLED_KEY,
      enabled ? '1' : '0'
    );
  });
  emitFootprintUpdate();
}

export async function isFootprintRecordingActive(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    return await Location.hasStartedLocationUpdatesAsync(FOOTPRINT_RECORDING_TASK);
  } catch {
    return false;
  }
}

export async function startFootprintRecording(): Promise<void> {
  if (Platform.OS === 'web') return;

  const alreadyStarted = await isFootprintRecordingActive();
  if (!alreadyStarted) {
    await Location.startLocationUpdatesAsync(FOOTPRINT_RECORDING_TASK, {
      accuracy: Location.Accuracy.Balanced,
      distanceInterval: 50,
      deferredUpdatesInterval: 60000,
      pausesUpdatesAutomatically: true,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: '観コレ',
        notificationBody: '足跡を記録しています',
        notificationColor: Colors.light.primary,
      },
    });
  }

  await setFootprintEnabled(true);
}

export async function stopFootprintRecording(): Promise<void> {
  if (Platform.OS === 'web') return;

  try {
    const started = await isFootprintRecordingActive();
    if (started) {
      await Location.stopLocationUpdatesAsync(FOOTPRINT_RECORDING_TASK);
    }
  } catch (err) {
    console.warn('[footprints] stopLocationUpdatesAsync error:', err);
  }

  await setFootprintEnabled(false);
  // Load lazily because matching uses the storage helpers in this module.
  void import('@/lib/footprint-match')
    .then(({ syncFootprintMatches }) => syncFootprintMatches())
    .catch((err) => console.warn('[footprints] loading matcher:', err));
}

export async function getDailyDistance(dateKey: string): Promise<number> {
  if (Platform.OS === 'web') return 0;
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ distance_m: number }>(
      `SELECT distance_m FROM daily_aggregates WHERE date = ?`,
      dateKey
    );
    const val = row?.distance_m;
    return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : 0;
  } catch {
    return 0;
  }
}

export async function getTodayDistanceMeters(now = new Date()): Promise<number> {
  return getDailyDistance(formatLocalDateKey(now));
}

export async function getAllDailyAggregates(): Promise<{ date: string; distanceM: number }[]> {
  if (Platform.OS === 'web') return [];
  try {
    const db = await getDb();
    return await db.getAllAsync<{ date: string; distanceM: number }>(
      `SELECT date, distance_m AS distanceM FROM daily_aggregates ORDER BY date ASC`
    );
  } catch {
    return [];
  }
}

export interface FootprintSyncState {
  daily: Record<string, number>;
  cells: Record<string, { firstDate: string; lastDate: string }>;
}

export async function getFootprintSyncState(): Promise<FootprintSyncState> {
  const empty = { daily: {}, cells: {} };
  if (Platform.OS === 'web') return empty;
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM meta WHERE key = 'upload_sync_state'`
    );
    if (!row) return empty;
    const state: FootprintSyncState = JSON.parse(row.value);
    if (
      !state?.daily || typeof state.daily !== 'object' || Array.isArray(state.daily) ||
      !state.cells || typeof state.cells !== 'object' || Array.isArray(state.cells) ||
      !Object.values(state.daily).every(Number.isFinite) ||
      !Object.values(state.cells).every(
        (c) => typeof c?.firstDate === 'string' && typeof c.lastDate === 'string'
      )
    ) return empty;
    return state;
  } catch {
    return empty;
  }
}

export async function saveFootprintSyncState(state: FootprintSyncState): Promise<void> {
  if (Platform.OS === 'web') return;
  await enqueueWrite(async () => {
    const db = await getDb();
    await db.runAsync(
      `INSERT INTO meta (key, value) VALUES ('upload_sync_state', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      JSON.stringify(state)
    );
  });
}

export async function getVisitedCells(): Promise<VisitedCell[]> {
  if (Platform.OS === 'web') return [];
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{
      cell: string;
      first_date: string;
      last_date: string;
    }>(`SELECT cell, first_date, last_date FROM visited_cells ORDER BY last_date DESC, cell ASC`);
    return rows.map((row) => ({
      cell: row.cell,
      firstDate: row.first_date,
      lastDate: row.last_date,
    }));
  } catch {
    return [];
  }
}

export async function hasAnyFootprintPoints(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const db = await getDb();
    const row = await db.getFirstAsync<{ one: number }>(`SELECT 1 AS one FROM points LIMIT 1`);
    return Boolean(row);
  } catch {
    return false;
  }
}

export async function getPointsForDate(dateKey: string): Promise<FootprintPoint[]> {
  if (Platform.OS === 'web') return [];
  const bounds = getLocalDayBoundsMs(dateKey);
  if (!bounds) return [];
  try {
    const db = await getDb();
    const rows = await db.getAllAsync<{
      id: number;
      ts: number;
      lat: number;
      lng: number;
      accuracy: number | null;
    }>(
      `SELECT id, ts, lat, lng, accuracy
       FROM points
       WHERE ts >= ? AND ts < ?
       ORDER BY ts ASC, id ASC`,
      bounds.startMs,
      bounds.endMs
    );
    return rows;
  } catch {
    return [];
  }
}

export async function getPointsForRange(
  startTsMs: number,
  endTsMs: number
): Promise<FootprintPoint[]> {
  if (Platform.OS === 'web') return [];
  try {
    const db = await getDb();
    return await db.getAllAsync<FootprintPoint>(
      `SELECT id, ts, lat, lng, accuracy
       FROM points
       WHERE ts >= ? AND ts <= ?
       ORDER BY ts ASC, id ASC`,
      startTsMs,
      endTsMs
    );
  } catch {
    return [];
  }
}

export async function recordVisitedCell(
  lat: number,
  lng: number,
  dateKey: string = formatLocalDateKey(new Date())
): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const cell = encodeGeohash(lat, lng, DEFAULT_GEOHASH_PRECISION);
  await enqueueWrite(async () => {
    const db = await getDb();
    await upsertVisitedCellWithDb(db, cell, dateKey);
  });
  emitFootprintUpdate();
}

export type DisplaySegment = {
  points: FootprintPoint[];
  geometry: [number, number][] | null;
};

function splitSegments(points: FootprintPoint[]): FootprintPoint[][] {
  const segments: FootprintPoint[][] = [];
  let previousDay = '';
  for (const [index, point] of points.entries()) {
    const day = formatLocalDateKey(new Date(point.ts));
    if (!index || day !== previousDay || point.ts - points[index - 1].ts > 300_000) {
      segments.push([]);
    }
    segments[segments.length - 1].push(point);
    previousDay = day;
  }
  return segments;
}

// Shared by the footprint display, future OM-1b map and timelapse playback.
// A null geometry means draw the raw points for this run.
export async function getDisplayTraceForDate(dateKey: string): Promise<{ segments: DisplaySegment[] }> {
  const segments: DisplaySegment[] = splitSegments(await getPointsForDate(dateKey))
    .map((points) => ({ points, geometry: null }));
  if (!segments.length) return { segments };
  try {
    const db = await getDb();
    const bounds = getLocalDayBoundsMs(dateKey)!;
    const rows = await db.getAllAsync<{ seg_start_id: number; seg_end_id: number; geometry: string }>(
      `SELECT m.* FROM points p JOIN matched_traces m ON m.seg_start_id = p.id
       WHERE p.ts >= ? AND p.ts < ?`, bounds.startMs, bounds.endMs
    );
    const traces = new Map(rows.map((row) => [row.seg_start_id, row]));
    for (const segment of segments) {
      const { points } = segment;
      const trace = traces.get(points[0].id);
      if (trace?.seg_end_id === points[points.length - 1].id) {
        segment.geometry = JSON.parse(trace.geometry);
      }
    }
  } catch (err) {
    console.warn('[footprints] reading matched traces:', err);
  }
  return { segments };
}

export async function isFootprintDeleting(): Promise<boolean> {
  const db = await getDb();
  return !!(await db.getFirstAsync("SELECT 1 FROM meta WHERE key = 'footprint_deleting' AND value = '1'"));
}

export async function getPendingMatchSegments(): Promise<FootprintPoint[][]> {
  const db = await getDb();
  const points = await db.getAllAsync<FootprintPoint>('SELECT * FROM points ORDER BY ts, id');
  const matched = await db.getAllAsync<{ seg_start_id: number; seg_end_id: number }>(
    'SELECT seg_start_id, seg_end_id FROM matched_traces'
  );
  const capped = await db.getAllAsync<{ seg_start_id: number }>(
    'SELECT seg_start_id FROM match_attempts WHERE attempts >= 3'
  );
  const ends = new Map(matched.map((row) => [row.seg_start_id, row.seg_end_id]));
  const skipped = new Set(capped.map((row) => row.seg_start_id));
  // A recording can grow after a sync. Only reuse a match with the same end.
  return splitSegments(points).filter((run) =>
    run.length >= 2 && !skipped.has(run[0].id) && ends.get(run[0].id) !== run[run.length - 1].id
  ).slice(0, 10);
}

export async function matchPointsExist(segments: FootprintPoint[][]): Promise<boolean> {
  const db = await getDb();
  for (const points of segments) {
    // IDs may arrive out of timestamp order. Check exact IDs in bounded batches.
    for (let i = 0; i < points.length; i += 500) {
      const ids = points.slice(i, i + 500).map((point) => point.id);
      const row = await db.getFirstAsync<{ n: number }>(
        `SELECT COUNT(*) AS n FROM points WHERE id IN (${ids.map(() => '?').join(',')})`, ids
      );
      if (row?.n !== ids.length) return false;
    }
  }
  return true;
}

export async function saveMatchResults(
  segments: FootprintPoint[][],
  geometries: DisplaySegment['geometry'][]
): Promise<void> {
  await enqueueWrite(async () => {
    const db = await getDb();
    // A delete or prune may have completed while the request was in flight.
    if (await isFootprintDeleting() || !(await matchPointsExist(segments))) return;
    await db.withTransactionAsync(async () => {
      for (const [index, points] of segments.entries()) {
        const start = points[0].id;
        const geometry = geometries[index];
        if (geometry) {
          await db.runAsync(
            `INSERT OR REPLACE INTO matched_traces (seg_start_id, seg_end_id, geometry, created_at)
             VALUES (?, ?, ?, ?)`, start, points[points.length - 1].id, JSON.stringify(geometry), Date.now()
          );
        } else {
          await db.runAsync(
            `INSERT INTO match_attempts (seg_start_id, attempts, last_attempt_at) VALUES (?, 1, ?)
             ON CONFLICT(seg_start_id) DO UPDATE SET attempts = attempts + 1,
               last_attempt_at = excluded.last_attempt_at`, start, Date.now()
          );
        }
      }
    });
    if (geometries.some(Boolean)) emitFootprintUpdate();
  });
}

export async function deleteAllFootprintData(): Promise<void> {
  if (Platform.OS === 'web') return;
  const db = await getDb();
  await enqueueWrite(() =>
    db.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES ('footprint_deleting', '1')")
  );
  try {
    await stopFootprintRecording();
    await enqueueWrite(() =>
      db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM points');
        await db.runAsync('DELETE FROM matched_traces');
        await db.runAsync('DELETE FROM match_attempts');
        await db.runAsync('DELETE FROM daily_aggregates');
        await db.runAsync('DELETE FROM visited_cells');
        await db.runAsync("DELETE FROM meta WHERE key = 'upload_sync_state'");
      })
    );
  } finally {
    await enqueueWrite(() => db.runAsync("DELETE FROM meta WHERE key = 'footprint_deleting'"));
  }
  emitFootprintUpdate();
}

async function prunePoints(db: SQLite.SQLiteDatabase, cutoffMs: number): Promise<void> {
  const { changes } = await db.runAsync('DELETE FROM points WHERE ts < ?', cutoffMs);
  if (!changes) return;
  // Retention follows raw timestamps, even if a trace was matched recently.
  // Removing a segment's first point also invalidates a partially expired trace.
  await db.runAsync(`DELETE FROM matched_traces
    WHERE NOT EXISTS (SELECT 1 FROM points WHERE id = seg_start_id)
       OR NOT EXISTS (SELECT 1 FROM points WHERE id = seg_end_id)`);
  await db.runAsync(`DELETE FROM match_attempts
    WHERE NOT EXISTS (SELECT 1 FROM points WHERE id = seg_start_id)`);
}

export async function pruneOldFootprintPoints(nowMs = Date.now()): Promise<void> {
  if (Platform.OS === 'web') return;
  const cutoffMs = nowMs - RAW_POINTS_RETENTION_MS;
  await enqueueWrite(async () => {
    const db = await getDb();
    await db.withTransactionAsync(() => prunePoints(db, cutoffMs));
  });
}

/**
 * Called on app start (when signed in): prunes expired raw points and resumes
 * background location recording if the user left it enabled and permissions allow.
 */
export async function resumeFootprintRecordingIfEnabled(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await pruneOldFootprintPoints();
    const enabled = await isFootprintEnabled();
    if (!enabled) return;

    const fgPerm = await Location.getForegroundPermissionsAsync();
    if (!fgPerm.granted) return;

    const active = await isFootprintRecordingActive();
    if (!active) {
      await startFootprintRecording();
    }
  } catch (err) {
    console.warn('[footprints] resumeFootprintRecordingIfEnabled error:', err);
  }
}
