import {
  BRIGHTNESS_DAY_COLOR,
  BRIGHTNESS_EVENING_COLOR,
  BRIGHTNESS_EVENING_OPACITY,
  BRIGHTNESS_NIGHT_COLOR,
  BRIGHTNESS_NIGHT_OPACITY,
} from '../../constants/map';

const day = { color: BRIGHTNESS_DAY_COLOR, opacity: 0 };
const evening = { color: BRIGHTNESS_EVENING_COLOR, opacity: BRIGHTNESS_EVENING_OPACITY };
const night = { color: BRIGHTNESS_NIGHT_COLOR, opacity: BRIGHTNESS_NIGHT_OPACITY };

const stops = [
  { minute: 5 * 60 + 30, tint: night },
  { minute: 6 * 60 + 30, tint: day },
  { minute: 16 * 60 + 30, tint: day },
  { minute: 17 * 60 + 30, tint: evening },
  { minute: 18 * 60 + 30, tint: evening },
  { minute: 19 * 60 + 30, tint: night },
];

function mixRgb(from: string, to: string, t: number) {
  const channels = [1, 3, 5].map((offset) => {
    const a = parseInt(from.slice(offset, offset + 2), 16);
    const b = parseInt(to.slice(offset, offset + 2), 16);
    return Math.round(a + (b - a) * t).toString(16).padStart(2, '0');
  });
  return '#' + channels.join('');
}

export function brightnessAt(date: Date) {
  const minute = date.getHours() * 60 + date.getMinutes()
    + date.getSeconds() / 60 + date.getMilliseconds() / 60_000;
  const end = stops.findIndex((stop) => minute < stop.minute);
  if (end <= 0) return night;

  const from = stops[end - 1];
  const to = stops[end];
  if (from.tint === to.tint) return from.tint;

  const progress = (minute - from.minute) / (to.minute - from.minute);
  // Smoothstep gives each ramp a flat slope where it meets a plateau.
  const t = progress * progress * (3 - 2 * progress);
  return {
    color: mixRgb(from.tint.color, to.tint.color, t),
    opacity: from.tint.opacity + (to.tint.opacity - from.tint.opacity) * t,
  };
}
