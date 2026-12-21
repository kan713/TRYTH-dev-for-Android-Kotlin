import { Platform } from 'react-native';

import { apiFetchRaw } from '@/lib/api';
import {
  getAllDailyAggregates,
  getFootprintSyncState,
  getVisitedCells,
  saveFootprintSyncState,
} from '@/lib/footprints';
import { getCachedSessionToken } from '@/lib/session';

export async function syncFootprintAggregates(): Promise<void> {
  try {
    if (Platform.OS === 'web' || !getCachedSessionToken()) return;

    const [daily, cells, state] = await Promise.all([
      getAllDailyAggregates(),
      getVisitedCells(),
      getFootprintSyncState(),
    ]);
    const changedDays = daily.filter(({ date, distanceM }) => state.daily[date] !== distanceM);
    const changedCells = cells.filter(({ cell, firstDate, lastDate }) => {
      const saved = state.cells[cell];
      return saved?.firstDate !== firstDate || saved.lastDate !== lastDate;
    });

    for (let i = 0; i * 400 < changedDays.length || i * 5000 < changedCells.length; i++) {
      const days = changedDays.slice(i * 400, (i + 1) * 400);
      const visits = changedCells.slice(i * 5000, (i + 1) * 5000);
      const response = await apiFetchRaw<{ status: string }>('/api/footprint_aggregates.php', {
        method: 'POST',
        json: {
          daily: days.map(({ date, distanceM }) => ({ date, distance_m: distanceM })),
          cells: visits.map(({ cell, firstDate, lastDate }) => ({
            cell,
            first_date: firstDate,
            last_date: lastDate,
          })),
        },
      });
      if (!response.ok || response.data?.status !== 'ok') {
        console.warn('[footprints] aggregate upload failed:', response.status);
        return;
      }

      for (const { date, distanceM } of days) state.daily[date] = distanceM;
      for (const { cell, firstDate, lastDate } of visits) {
        state.cells[cell] = { firstDate, lastDate };
      }
      await saveFootprintSyncState(state);
    }
  } catch (err) {
    console.warn('[footprints] syncFootprintAggregates error:', err);
  }
}
