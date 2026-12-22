import { useCallback, useEffect, useMemo, useState } from 'react';

import { BASE_STYLE_MODE, BUNDLED_CUSTOM_STYLE, resolveCustomStyle } from '@/constants/map';

import { timeBlendAt } from './brightnessModel';
import { gradeStyleColors } from './timePalette';

function quantizedBlend(lat?: number | null, lng?: number | null) {
  const coords = lat == null || lng == null ? null : { lat, lng };
  const { warmth, darkness } = timeBlendAt(new Date(), coords);
  return { warmth: Math.round(warmth * 8) / 8, darkness: Math.round(darkness * 8) / 8 };
}

export function useCustomMapStyle(coords?: { lat: number; lng: number } | null) {
  const lat = coords && Math.round(coords.lat * 100) / 100;
  const lng = coords && Math.round(coords.lng * 100) / 100;
  const [{ warmth, darkness }, setBlend] = useState(() => quantizedBlend(lat, lng));
  useEffect(() => {
    const refresh = () => setBlend(quantizedBlend(lat, lng));
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => clearInterval(timer);
  }, [lat, lng]);

  const [baseStyle, setBaseStyle] = useState(
    BASE_STYLE_MODE === 'vector-custom' ? BUNDLED_CUSTOM_STYLE : null
  );

  useEffect(() => {
    if (BASE_STYLE_MODE !== 'vector-custom' || !process.env.EXPO_PUBLIC_MAP_STYLE_URL) return;
    let active = true;
    void resolveCustomStyle().then((style) => {
      // A late response must never undo a native style failure.
      if (active) setBaseStyle((current) => current && style);
    });
    return () => {
      active = false;
    };
  }, []);

  const customStyle = useMemo(() => (
    baseStyle == null ? null : gradeStyleColors(baseStyle, { warmth, darkness })
  ), [baseStyle, warmth, darkness]);

  const fallback = useCallback(() => setBaseStyle(null), []);
  return { customStyle, fallback };
}
