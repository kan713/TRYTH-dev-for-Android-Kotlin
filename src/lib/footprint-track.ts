export interface TrackPoint {
  lat: number;
  lng: number;
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

// Haversine distance on a sphere of radius 6,371,000 meters.
export function distanceMeters(a: TrackPoint, b: TrackPoint): number {
  const sinDLat = Math.sin(degToRad(b.lat - a.lat) / 2);
  const sinDLng = Math.sin(degToRad(b.lng - a.lng) / 2);
  const h = sinDLat * sinDLat + Math.cos(degToRad(a.lat)) * Math.cos(degToRad(b.lat)) * sinDLng * sinDLng;
  return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Skip out-and-back detours longer than twice the direct distance.
// Repeat because a removal can expose a spike earlier in the track.
export function removeSpikePoints<T extends TrackPoint>(points: readonly T[]): T[] {
  if (points.length < 3) return points.slice();
  let current = points;
  while (true) {
    const kept = [current[0]];
    for (let i = 1; i < current.length - 1; i++) {
      const a = kept[kept.length - 1];
      const b = current[i];
      const c = current[i + 1];
      if (distanceMeters(a, c) < (distanceMeters(a, b) + distanceMeters(b, c)) / 2) continue;
      kept.push(b);
    }
    kept.push(current[current.length - 1]);
    if (kept.length === current.length) return kept;
    current = kept;
  }
}

// Keep endpoints fixed and weight each interior point twice as much as either input neighbor.
export function smoothTrackPoints<T extends TrackPoint>(points: readonly T[]): T[] {
  if (points.length < 3) return points.slice();
  return points.map((b, i) => {
    if (i === 0 || i === points.length - 1) return b;
    const a = points[i - 1];
    const c = points[i + 1];
    return {
      ...b,
      lat: 0.25 * a.lat + 0.5 * b.lat + 0.25 * c.lat,
      lng: 0.25 * a.lng + 0.5 * b.lng + 0.25 * c.lng,
    };
  });
}

export function processTrackPoints<T extends TrackPoint>(points: readonly T[]): T[] {
  return smoothTrackPoints(removeSpikePoints(points));
}
