import { encodeGeohash, type FootprintPoint, type VisitedCell } from '@/lib/footprints';
import { getLocalStartOfDay } from '@/lib/steps';
import type { MapSpot } from '@/types/map';

export type FootprintPeriod =
  | { kind: 'preset'; preset: 'today' | 'week' | 'month' | 'all' }
  | { kind: 'custom'; startKey: string; endKey: string };

export interface VisitedSpotItem {
  spot: MapSpot;
  visitDate: Date | null;
  isSelected?: boolean;
}

export function localDate(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function resolvePeriodRange(period: FootprintPeriod, now: Date) {
  if (period.kind === 'custom') {
    const end = localDate(period.endKey);
    return { startTsMs: localDate(period.startKey).getTime(), endTsMs: end.setHours(23, 59, 59, 999) };
  }
  const start = getLocalStartOfDay(now);
  if (period.preset === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  if (period.preset === 'month') start.setDate(1);
  return { startTsMs: period.preset === 'all' ? 0 : start.getTime(), endTsMs: now.getTime() };
}

function parseVisitDate(raw?: string | null): Date | null {
  const match = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/.exec(raw?.trim() ?? '');
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

export function buildVisitedSpotItems(
  spots: readonly MapSpot[],
  visitedCells: readonly VisitedCell[]
): VisitedSpotItem[] {
  const dates = new Map(visitedCells.map(({ cell, firstDate }) => [cell, firstDate]));
  return spots.filter((spot) => spot.isAcquired).map((spot) => ({
    spot,
    visitDate: parseVisitDate(spot.earnedDate) ??
      parseVisitDate(dates.get(encodeGeohash(spot.latitude, spot.longitude, 7))),
  }));
}

export function filterVisitedSpotItemsByPeriod(
  items: readonly VisitedSpotItem[],
  period: FootprintPeriod,
  now = new Date()
): VisitedSpotItem[] {
  const { startTsMs, endTsMs } = resolvePeriodRange(period, now);
  return items.filter(({ visitDate }) => {
    if (!visitDate) return period.kind === 'preset' && period.preset === 'all';
    const ts = visitDate.getTime();
    return ts >= startTsMs && ts <= endTsMs;
  });
}

// Both geometry types use the same boundaries in the time-ordered query result.
export function* segments(points: readonly FootprintPoint[]) {
  let start = 0;
  let midnight = 0;
  for (let i = 0; i < points.length; i++) {
    const { ts } = points[i];
    if (i === 0 || ts >= midnight || ts - points[i - 1].ts > 20 * 60_000) {
      if (i > start) yield { start, end: i };
      start = i;
      midnight = new Date(ts).setHours(24, 0, 0, 0);
    }
  }
  if (start < points.length) yield { start, end: points.length };
}

export function buildTrajectoryGeoJson(
  points: readonly FootprintPoint[]
): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  for (const { start, end } of segments(points)) {
    if (end - start < 2) continue;
    const coordinates = points.slice(start, end).map(({ lng, lat }) => [lng, lat]);
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates }, properties: {} });
  }
  return { type: 'FeatureCollection', features };
}

export function buildSinglePointGeoJson(
  points: readonly FootprintPoint[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  const features: GeoJSON.Feature<GeoJSON.Point>[] = [];
  for (const { start, end } of segments(points)) {
    if (end - start !== 1) continue;
    const { lng, lat } = points[start];
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: {} });
  }
  return { type: 'FeatureCollection', features };
}

export function buildVisitedSpotsGeoJson(
  items: readonly VisitedSpotItem[]
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: items.map(({ spot, isSelected }) => ({
      type: 'Feature',
      id: spot.spotId,
      geometry: { type: 'Point', coordinates: [spot.longitude, spot.latitude] },
      properties: {
        spot_id: spot.spotId,
        name: spot.name,
        badge_icon_id: `badge_${spot.spotId}`,
        is_selected: !!isSelected,
      },
    })),
  };
}
