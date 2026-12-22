import { distanceMeters } from '../../lib/footprint-track';

const STAY_DISTANCE_M = 25;
const STAY_WEIGHT_M = 200;
const MAX_STAY_PLAYBACK_S = 3;

export interface PlaybackEvent {
  ts: number;
  lat: number;
  lng: number;
  segment: number;
  bearing: number | null;
}

interface Span {
  a: PlaybackEvent;
  b: PlaybackEvent;
  kind: 'move' | 'stay' | 'gap';
  distance: number;
  start: number;
  duration: number;
}

export function buildTimeline(events: readonly PlaybackEvent[], total: number) {
  const spans: Span[] = [];
  let movement = 0;
  let pauses = 0;
  for (let i = 1; i < events.length; i++) {
    const a = events[i - 1], b = events[i];
    const gap = a.segment !== b.segment;
    const distance = gap ? 0 : distanceMeters(a, b);
    const kind = gap ? 'gap' : distance < STAY_DISTANCE_M ? 'stay' : 'move';
    const previous = spans[spans.length - 1];
    if (kind === 'stay' && previous?.kind === 'stay') {
      previous.b = b;
      previous.distance = distanceMeters(previous.a, b);
      continue;
    }
    spans.push({ a, b, kind, distance, start: 0, duration: 0 });
    if (kind === 'move') movement += distance;
    else pauses++;
  }

  // Without movement, keep every original pair for real-time interpolation.
  if (!movement) return { events, spans: [] as Span[] };
  const weight = movement + pauses * STAY_WEIGHT_M;
  const pause = Math.min(MAX_STAY_PLAYBACK_S, total * STAY_WEIGHT_M / weight);
  const secondsPerMeter = (total - pauses * pause) / movement;
  let start = 0;
  for (const span of spans) {
    span.start = start;
    span.duration = span.kind === 'move' ? span.distance * secondsPerMeter : pause;
    start += span.duration;
  }
  return { events, spans };
}

function interpolate(a: PlaybackEvent, b = a, progress = 0) {
  const gap = a.segment !== b.segment;
  const ratio = gap ? 0 : progress;
  return {
    datetime: new Date(Math.round(a.ts + progress * (b.ts - a.ts))),
    coordinate: {
      lat: a.lat + ratio * (b.lat - a.lat),
      lng: a.lng + ratio * (b.lng - a.lng),
    },
    segment: a.segment,
    bearing: a.bearing,
    inGap: gap && progress > 0 && progress < 1,
  };
}

export function sampleTimeline(
  { events, spans }: ReturnType<typeof buildTimeline>,
  total: number,
  seconds: number
) {
  if (!events.length) return null;
  const first = events[0], last = events[events.length - 1];
  if (seconds <= 0 || events.length === 1) return interpolate(first);
  if (seconds >= total) return interpolate(last);

  // Search span starts in playback seconds, or event timestamps in linear mode.
  const position = spans.length ? seconds : first.ts + (seconds / total) * (last.ts - first.ts);
  let lo = 0, hi = spans.length || events.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const start = spans.length ? spans[mid].start : events[mid].ts;
    if (start <= position) lo = mid + 1;
    else hi = mid;
  }
  if (spans.length) {
    const span = spans[lo - 1];
    return interpolate(span.a, span.b, (position - span.start) / span.duration);
  }
  const a = events[lo - 1], b = events[lo];
  return b ? interpolate(a, b, (position - a.ts) / (b.ts - a.ts)) : interpolate(a);
}
