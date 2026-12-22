import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import { useEffect, useState } from 'react';
import { timeBlendAt, tintForBlend } from './brightnessModel';
import { buildFogGeoJson } from './fogGeometry';

// No visited cells leaves a single world polygon without holes.
const WORLD = buildFogGeoJson([], null, [0, 0]);

interface Props {
  suffix?: '' | '-3d';
  coords?: { lat: number; lng: number } | null;
  strength?: 'full' | 'reduced';
}

export function MainMapBrightness({ suffix = '', coords = null, strength = 'full' }: Props) {
  const [tint, setTint] = useState(() => tintForBlend(timeBlendAt(new Date(), coords), strength));
  useEffect(() => {
    const refresh = () => setTint(tintForBlend(timeBlendAt(new Date(), coords), strength));
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => clearInterval(timer);
  }, [coords, strength]);

  // Keep the layer in stack order even when fully transparent.
  return (
    <GeoJSONSource id={`main-brightness-source${suffix}`} data={WORLD}>
      <Layer
        id={`main-brightness-fill${suffix}`}
        type="fill"
        paint={{ 'fill-color': tint.color, 'fill-opacity': tint.opacity }}
      />
    </GeoJSONSource>
  );
}
