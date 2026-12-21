import { useCallback, useEffect, useState } from 'react';

import { BASE_STYLE_MODE, BUNDLED_CUSTOM_STYLE, resolveCustomStyle } from '@/constants/map';

export function useCustomMapStyle() {
  const [customStyle, setCustomStyle] = useState(
    BASE_STYLE_MODE === 'vector-custom' ? BUNDLED_CUSTOM_STYLE : null
  );

  useEffect(() => {
    if (BASE_STYLE_MODE !== 'vector-custom' || !process.env.EXPO_PUBLIC_MAP_STYLE_URL) return;
    let active = true;
    void resolveCustomStyle().then((style) => {
      // A late response must never undo a native style failure.
      if (active) setCustomStyle((current) => current && style);
    });
    return () => {
      active = false;
    };
  }, []);

  const fallback = useCallback(() => setCustomStyle(null), []);
  return { customStyle, fallback };
}
