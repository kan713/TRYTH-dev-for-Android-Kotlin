import { useFootprintPlayback } from './useFootprintPlayback';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { processTrackPoints } from '@/lib/footprint-track';
import {
  getPointsForRange,
  getVisitedCells,
  subscribeFootprintUpdates,
  type FootprintPoint,
  type VisitedCell,
} from '@/lib/footprints';
import type { MapSpot } from '@/types/map';

import {
  buildVisitedSpotItems,
  filterVisitedSpotItemsByPeriod,
  resolvePeriodRange,
  segments,
  type FootprintPeriod,
  type VisitedSpotItem,
} from './footprintOverlayModel';

export function useFootprintOverlay(spots: readonly MapSpot[], clearSpot: () => void) {
  const [footprintsVisible, setVisible] = useState(false);
  const [panelExpanded, setPanelExpanded] = useState(false);
  const [period, setPeriod] = useState<FootprintPeriod>({ kind: 'preset', preset: 'all' });
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [cells, setCells] = useState<VisitedCell[] | null>(null);
  const [result, setResult] = useState<{
    period: FootprintPeriod;
    now: Date;
    points: FootprintPoint[];
  } | null>(null);

  const dismiss = useCallback(() => setSelectedId(null), []);
  const toggle = useCallback(() => {
    dismiss();
    setVisible((visible) => !visible);
  }, [dismiss]);

  useEffect(() => {
    if (!footprintsVisible) return;
    const reload = () => setRefresh((value) => value + 1);
    return subscribeFootprintUpdates(reload);
  }, [footprintsVisible]);

  useEffect(() => {
    if (!footprintsVisible) return;
    const reload = () => setRefresh((value) => value + 1);
    const now = new Date();
    const timer = setTimeout(reload, new Date(now).setHours(24, 0, 0, 0) - now.getTime());
    return () => clearTimeout(timer);
  }, [footprintsVisible, refresh]);

  useEffect(() => {
    if (!footprintsVisible) {
      return;
    }
    let active = true;
    void getVisitedCells().then((rows) => {
      if (active) setCells(rows);
    });
    return () => { active = false; };
  }, [footprintsVisible, refresh]);

  useEffect(() => {
    if (!footprintsVisible) {
      return;
    }
    let active = true;
    const now = new Date();
    const { startTsMs, endTsMs } = resolvePeriodRange(period, now);
    void getPointsForRange(startTsMs, endTsMs).then((points) => {
      if (!active) return;
      const processed: FootprintPoint[] = [];
      for (const { start, end } of segments(points)) {
        for (const point of processTrackPoints(points.slice(start, end))) {
          processed.push(point);
        }
      }
      setResult({ points: processed, period, now });
    });
    return () => { active = false; };
  }, [footprintsVisible, period, refresh]);

  const onVisitedSpotPress = useCallback((item: VisitedSpotItem) => {
    clearSpot();
    setSelectedId(item.spot.spotId);
  }, [clearSpot]);

  const items = useMemo(() => cells && buildVisitedSpotItems(spots, cells), [spots, cells]);
  const overlay = useMemo(() => {
    if (!footprintsVisible || !items || result?.period !== period) return null;
    const visitedItems = filterVisitedSpotItemsByPeriod(items, period, result.now)
      .map((item) => item.spot.spotId === selectedId ? { ...item, isSelected: true } : item);
    return { points: result.points, visitedItems, onVisitedSpotPress };
  }, [footprintsVisible, items, result, period, selectedId, onVisitedSpotPress]);

  const playback = useFootprintPlayback(overlay, period);
  return {
    panelExpanded, setPanelExpanded,
    playback,
    footprintsVisible, toggle, dismiss, period, setPeriod,
    overlay: overlay && playback.marker ? { ...overlay, playback: playback.marker } : overlay,
    loading: !overlay,
    selected: overlay?.visitedItems.find((item) => item.isSelected),
  };
}
