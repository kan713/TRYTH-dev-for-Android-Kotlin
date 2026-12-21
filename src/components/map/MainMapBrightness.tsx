import { GeoJSONSource, Layer } from '@maplibre/maplibre-react-native';
import { useEffect, useState } from 'react';
import { brightnessAt } from './brightnessModel';
import { buildFogGeoJson } from './fogGeometry';

// No visited cells leaves a single world polygon without holes.
const WORLD = buildFogGeoJson([], null, [0, 0]);

export function MainMapBrightness({ suffix = '' }: { suffix?: '' | '-3d' }) {
  const [tint, setTint] = useState(() => brightnessAt(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setTint(brightnessAt(new Date())), 60_000);
    return () => clearInterval(timer);
  }, []);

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
