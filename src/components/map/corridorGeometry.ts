import type { LngLatBounds } from '@maplibre/maplibre-react-native';
import type { FogCell } from './fogGeometry';

export const CORRIDOR_RADIUS_M = 40;
const FOG_MAX_HOLES = 20000;
const FOG_MAX_FEATURES = 60000;
const MAX_GRID_CELLS = 400000;
const WORLD_RING: GeoJSON.Position[] = [
  [-180, -85],
  [180, -85],
  [180, 85],
  [-180, 85],
  [-180, -85],
];

type Point = readonly [number, number];
type Piece = readonly [Point, Point];
type CellMap = Map<string, Point>;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function distanceSq(x: number, y: number, [[ax, ay], [bx, by]]: Piece) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq ? clamp(((x - ax) * dx + (y - ay) * dy) / lengthSq, 0, 1) : 0;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
}

function dilate(input: CellMap, visitedCount: number): CellMap | null {
  const output = new Map(input);
  for (const [i, j] of input.values()) {
    for (let x = i - 1; x <= i + 1; x++) {
      for (let y = j - 1; y <= j + 1; y++) {
        output.set(`${x}:${y}`, [x, y]);
        // Count the world feature, all holes and the two feather bands.
        if (1 + output.size + (output.size - visitedCount) > FOG_MAX_FEATURES) return null;
      }
    }
  }
  return output;
}

export function buildCorridorFogGeoJson(
  segments: readonly (readonly (readonly [number, number])[])[],
  legacyCells: readonly FogCell[],
  viewportBounds: LngLatBounds | null,
  _fallbackCenter: readonly [number, number]
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  const coordinates: GeoJSON.Position[][] = [WORLD_RING];
  const result: GeoJSON.FeatureCollection<GeoJSON.Polygon> = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { zone: 'far' },
      geometry: { type: 'Polygon', coordinates },
    }],
  };
  if (!Array.isArray(viewportBounds) || viewportBounds.length !== 4 ||
      !Number.isFinite(viewportBounds[0]) || !Number.isFinite(viewportBounds[1]) ||
      !Number.isFinite(viewportBounds[2]) || !Number.isFinite(viewportBounds[3])) return result;

  const [west, south, east, north] = viewportBounds;
  const wrapsAntimeridian = west > east;
  const lngSpan = Math.max(0.001, wrapsAntimeridian ? 360 - (west - east) : east - west);
  const latMargin = Math.max(0.001, north - south) * 0.5;
  const expSouth = Math.max(-85, south - latMargin);
  const expNorth = Math.min(85, north + latMargin);
  const expWestRaw = west - lngSpan * 0.5;
  const expWest = Math.max(-180, expWestRaw);
  const expEast = Math.min(180, east + lngSpan * 0.5);
  const centerLat = (south + north) / 2;
  const metersPerDegLat = 110540;
  const metersPerDegLng = 111320 * Math.max(0.1, Math.cos((centerLat * Math.PI) / 180));
  const widthM = lngSpan * 2 * metersPerDegLng;
  const heightM = (expNorth - expSouth) * metersPerDegLat;
  if (heightM <= 0) return result;

  const toX = (lng: number) => {
    const offset = lng - expWestRaw;
    return (offset - 360 * Math.floor(offset / 360)) * metersPerDegLng;
  };
  const toY = (lat: number) => (lat - expSouth) * metersPerDegLat;
  let stepM = clamp(Math.min(widthM, heightM) / 110, 15, 60);
  let cols = Math.ceil(widthM / stepM);
  let rows = Math.ceil(heightM / stepM);
  if (cols * rows > MAX_GRID_CELLS) {
    stepM *= Math.sqrt((cols * rows) / MAX_GRID_CELLS);
    cols = Math.ceil(widthM / stepM);
    rows = Math.ceil(heightM / stepM);
  }

  // Include cells touching either boundary of a closed rectangle.
  function forEachCell(
    left: number, bottom: number, right: number, top: number,
    visit: (i: number, j: number) => void
  ) {
    const i0 = Math.max(0, Math.ceil(left / stepM) - 1);
    const i1 = Math.min(cols - 1, Math.floor(right / stepM));
    const j0 = Math.max(0, Math.ceil(bottom / stepM) - 1);
    const j1 = Math.min(rows - 1, Math.floor(top / stepM));
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) visit(i, j);
    }
  }

  const margin = CORRIDOR_RADIUS_M + stepM;
  const radius = CORRIDOR_RADIUS_M + stepM * 0.75;
  const pieces: Piece[] = [];
  const buckets = new Map<string, number[]>();
  for (const segment of segments) {
    let left = Infinity;
    let bottom = Infinity;
    let right = -Infinity;
    let top = -Infinity;
    const points = segment.map(([lng, lat]): Point => {
      const x = toX(lng);
      const y = toY(lat);
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
      return [x, y];
    });
    if (right < -margin || left > widthM + margin || top < -margin || bottom > heightM + margin) {
      continue;
    }

    // A lone fix is a zero-length piece.
    for (let k = points.length === 1 ? 0 : 1; k < points.length; k++) {
      const a = points[k - 1] ?? points[k];
      const b = points[k];
      const index = pieces.push([a, b]) - 1;
      forEachCell(
        Math.min(a[0], b[0]) - radius, Math.min(a[1], b[1]) - radius,
        Math.max(a[0], b[0]) + radius, Math.max(a[1], b[1]) + radius,
        (i, j) => {
          const key = `${i}:${j}`;
          const bucket = buckets.get(key);
          if (bucket) bucket.push(index);
          else buckets.set(key, [index]);
        }
      );
    }
  }

  let s0: CellMap = new Map();
  for (const { bounds: b } of legacyCells) {
    if (b.maxLat < expSouth || b.minLat > expNorth) continue;
    if (wrapsAntimeridian) {
      if (b.maxLng < expWest && b.minLng > expEast) continue;
    } else if (b.maxLng < expWest || b.minLng > expEast) {
      continue;
    }

    const left = toX(b.minLng);
    let right = toX(b.maxLng);
    const worldWidth = 360 * metersPerDegLng;
    if (right < left) right += worldWidth;
    const mark = (i: number, j: number) => s0.set(`${i}:${j}`, [i, j]);
    forEachCell(left, toY(b.minLat), right, toY(b.maxLat), mark);
    // A legacy rectangle straddling the origin also covers the first columns.
    if (right >= worldWidth) {
      forEachCell(left - worldWidth, toY(b.minLat), right - worldWidth, toY(b.maxLat), mark);
    }
  }

  // Empty buckets cannot contain a piece within the corridor radius.
  for (const [key, bucket] of buckets) {
    if (s0.has(key)) continue;
    const [i, j] = key.split(':').map(Number);
    const cx = (i + 0.5) * stepM;
    const cy = (j + 0.5) * stepM;
    for (const index of bucket) {
      if (distanceSq(cx, cy, pieces[index]) <= radius * radius) {
        s0.set(key, [i, j]);
        break;
      }
    }
  }

  if (s0.size > FOG_MAX_HOLES) {
    const distSqToCenter = ([i, j]: Point) =>
      ((i + 0.5) * stepM - widthM / 2) ** 2 + ((j + 0.5) * stepM - heightM / 2) ** 2;
    const candidates = Array.from(s0);
    candidates.sort((a, b) => distSqToCenter(a[1]) - distSqToCenter(b[1]));
    s0 = new Map(candidates.slice(0, FOG_MAX_HOLES));
  }

  const longitude = (i: number) => {
    const lng = expWestRaw + (i * stepM) / metersPerDegLng;
    if (lng > 180) return lng - 360 * Math.ceil((lng - 180) / 360);
    if (lng < -180) return lng + 360 * Math.ceil((-180 - lng) / 360);
    return lng;
  };
  const latitude = (j: number) => clamp(expSouth + (j * stepM) / metersPerDegLat, -85, 85);
  const s1 = dilate(s0, s0.size);
  const s2 = s1 && dilate(s1, s0.size);
  const outer = s2 ?? s1 ?? s0;
  for (const [key, [i, j]] of outer) {
    const minLng = longitude(i);
    const maxLng = longitude(i + 1);
    const minLat = latitude(j);
    const maxLat = latitude(j + 1);
    if (maxLng <= minLng || maxLat <= minLat) continue;
    const ring = [
      [minLng, minLat],
      [minLng, maxLat],
      [maxLng, maxLat],
      [maxLng, minLat],
      [minLng, minLat],
    ];
    coordinates.push(ring);
    if (s0.has(key)) continue;
    result.features.push({
      type: 'Feature',
      properties: { zone: s1?.has(key) ? 'near' : 'mid' },
      geometry: { type: 'Polygon', coordinates: [ring.slice().reverse()] },
    });
  }
  return result;
}
