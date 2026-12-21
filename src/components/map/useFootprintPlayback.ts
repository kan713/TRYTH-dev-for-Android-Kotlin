import { useCallback, useEffect, useMemo, useState } from 'react';

import { calculateBearingDeg } from '@/lib/avatar-marker';
import type { Coordinates } from '@/types/map';

import type { FootprintOverlayData } from './FootprintOverlay';
import { segments, type FootprintPeriod } from './footprintOverlayModel';

export const durations = [30, 60, 180, 600] as const;
type Duration = typeof durations[number];
type Status = 'idle' | 'playing' | 'paused' | 'ended';
type Event = Coordinates & { ts: number; segment: number; bearing: number | null };

function timeline(data: FootprintOverlayData | null) {
  if (!data) return [];
  const events: Event[] = [];
  if (data.points.length) {
    for (const { start, end } of segments(data.points)) {
      for (let i = start; i < end; i++) {
        events.push({ ...data.points[i], segment: start, bearing: null });
      }
    }
  } else {
    const pins = data.visitedItems.flatMap(({ spot, visitDate }) =>
      visitDate ? [{ spot, ts: new Date(visitDate).setHours(12, 0, 0, 0) }] : []
    );
    pins.sort((a, b) => a.ts - b.ts || a.spot.spotId - b.spot.spotId);
    for (const { spot, ts } of pins) {
      events.push({ ts, lat: spot.latitude, lng: spot.longitude, segment: 0, bearing: null });
    }
  }
  let bearing: number | null = null;
  for (let i = 0; i < events.length; i++) {
    const a = events[i], b = events[i + 1];
    if (b && a.segment === b.segment && b.ts > a.ts) {
      bearing = calculateBearingDeg(a, b) ?? bearing;
    }
    a.bearing = bearing;
  }
  return events;
}

function sample(events: Event[], fraction: number) {
  if (!events.length) return null;
  const start = events[0].ts;
  const ts = start + fraction * (events[events.length - 1].ts - start);
  // Upper bound consumes simultaneous pins in spot ID order.
  let lo = 0, hi = events.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (events[mid].ts <= ts) lo = mid + 1;
    else hi = mid;
  }
  const a = events[fraction === 0 ? 0 : lo - 1], b = events[lo];
  const continuous = b && b.segment === a.segment;
  const ratio = continuous ? (ts - a.ts) / (b.ts - a.ts) : 0;
  return {
    datetime: new Date(ts),
    inGap: !!b && !continuous && ts > a.ts,
    coordinate: {
      lat: continuous ? a.lat + ratio * (b.lat - a.lat) : a.lat,
      lng: continuous ? a.lng + ratio * (b.lng - a.lng) : a.lng,
    },
    segment: a.segment,
    bearing: a.bearing,
  };
}

export function useFootprintPlayback(data: FootprintOverlayData | null, period: FootprintPeriod) {
  const events = useMemo(() => timeline(data), [data]);
  const available = events.length > 0;
  const mode: 'trajectory' | 'pin' = data?.points.length ? 'trajectory' : 'pin';
  const [duration, setDuration] = useState<Duration>(60);
  const [following, setFollowing] = useState(true);
  const [status, setStatus] = useState<Status>('idle');
  const [fraction, setFraction] = useState(0);
  const [anchor, setAnchor] = useState({ time: 0, fraction: 0 });

  useEffect(() => {
    // Period/availability change resets playback to its initial state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStatus('idle');
    setFraction(0);
    setFollowing(true);
    setDuration(60);
  }, [period, available]);

  useEffect(() => {
    if (status !== 'playing' || !available) return;
    let frame: number;
    let last = anchor.time;
    function tick() {
      const now = performance.now();
      const next = anchor.fraction + (now - anchor.time) / (duration * 1000);
      if (next >= 1) {
        setFraction(1);
        setStatus('ended');
        return;
      }
      if (now - last >= 100) {
        last = now;
        setFraction(next);
      }
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [anchor, duration, status, available]);

  const seekToFraction = useCallback((value: number) => {
    const next = Math.max(0, Math.min(1, value));
    setFraction(next);
    setAnchor({ time: performance.now(), fraction: next });
    setStatus(old => next === 1 ? 'ended' : old === 'playing' ? old : 'paused');
  }, []);
  const stopFollowing = useCallback(() => setFollowing(false), []);
  const position = useMemo(() => sample(events, fraction), [events, fraction]);
  return {
    available, mode, status, fraction, duration, following, setFollowing, stopFollowing,
    datetime: position?.datetime, coordinate: position?.coordinate,
    bearing: position?.bearing, inGap: position?.inGap ?? false,
    marker: status !== 'idle' && position ? { ...position, following, stopFollowing } : undefined,
    seekToFraction,
    play() {
      if (!available) return;
      if (status === 'ended') setFollowing(true);
      seekToFraction(status === 'ended' ? 0 : fraction);
      setStatus('playing');
    },
    pause: () => setStatus('paused'),
    setDuration(seconds: Duration) {
      setAnchor({ time: performance.now(), fraction });
      setDuration(seconds);
    },
  };
}
