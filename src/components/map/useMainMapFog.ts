import { useEffect, useMemo, useState } from 'react';
import {
  decodeGeohashBounds,
  getVisitedCells,
  subscribeFootprintUpdates,
  type VisitedCell,
} from '@/lib/footprints';
import type { FogCell } from './fogGeometry';

export function useMainMapFog() {
  const [visitedCells, setVisitedCells] = useState<VisitedCell[]>([]);

  useEffect(() => {
    let generation = 0;
    const reload = async () => {
      const request = ++generation;
      try {
        const cells = await getVisitedCells();
        if (request === generation) setVisitedCells(cells);
      } catch {
        // Keep the last successful snapshot until the next footprint update.
      }
    };
    const unsubscribe = subscribeFootprintUpdates(reload);
    void reload();
    return () => {
      generation++;
      unsubscribe();
    };
  }, []);

  return useMemo<FogCell[]>(() => {
    const decoded: FogCell[] = [];
    for (const item of visitedCells) {
      const bounds = decodeGeohashBounds(item.cell);
      if (!bounds) continue;
      decoded.push({
        bounds,
        centerLat: (bounds.minLat + bounds.maxLat) / 2,
        centerLng: (bounds.minLng + bounds.maxLng) / 2,
      });
    }
    return decoded;
  }, [visitedCells]);
}
