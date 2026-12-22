import {
  BRIGHTNESS_DAY_COLOR,
  BRIGHTNESS_EVENING_COLOR,
  BRIGHTNESS_EVENING_OPACITY,
  BRIGHTNESS_EVENING_OPACITY_REDUCED,
  BRIGHTNESS_NIGHT_COLOR,
  BRIGHTNESS_NIGHT_OPACITY,
  BRIGHTNESS_NIGHT_OPACITY_REDUCED,
} from '../../constants/map';

import { sunTimes } from './sunTimes';

export interface TimeBlend {
  warmth: number;
  darkness: number;
}

function ramp(value: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (value - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

export function timeBlendAt(date: Date, coords: { lat: number; lng: number } | null): TimeBlend {
  const sun = coords && sunTimes(date, coords.lat, coords.lng);
  if (sun) {
    const dawn = (date.getTime() - sun.sunrise.getTime()) / 60_000;
    const dusk = (date.getTime() - sun.sunset.getTime()) / 60_000;
    return {
      warmth: dusk > 70 ? 0 : ramp(dusk, -30, 10),
      darkness: Math.max(1 - ramp(dawn, -30, 30), ramp(dusk, 40, 70)),
    };
  }

  const minute = date.getHours() * 60 + date.getMinutes()
    + date.getSeconds() / 60 + date.getMilliseconds() / 60_000;
  return {
    warmth: minute > 1170 ? 0 : ramp(minute, 990, 1050),
    darkness: 1 - ramp(minute, 330, 390) + ramp(minute, 1110, 1170),
  };
}

function mixRgb(from: string, to: string, t: number) {
  const channels = [1, 3, 5].map((offset) => {
    const a = parseInt(from.slice(offset, offset + 2), 16);
    const b = parseInt(to.slice(offset, offset + 2), 16);
    return Math.round(a + (b - a) * t).toString(16).padStart(2, '0');
  });
  return '#' + channels.join('');
}

export function tintForBlend({ warmth, darkness }: TimeBlend, strength: 'full' | 'reduced') {
  if (!warmth && !darkness) return { color: BRIGHTNESS_DAY_COLOR, opacity: 0 };

  const evening = strength === 'full' ? BRIGHTNESS_EVENING_OPACITY : BRIGHTNESS_EVENING_OPACITY_REDUCED;
  const night = strength === 'full' ? BRIGHTNESS_NIGHT_OPACITY : BRIGHTNESS_NIGHT_OPACITY_REDUCED;
  return {
    color: mixRgb(BRIGHTNESS_EVENING_COLOR, BRIGHTNESS_NIGHT_COLOR, darkness),
    opacity: evening * warmth * (1 - darkness) + night * darkness,
  };
}

export function brightnessAt(date: Date) {
  return tintForBlend(timeBlendAt(date, null), 'full');
}
