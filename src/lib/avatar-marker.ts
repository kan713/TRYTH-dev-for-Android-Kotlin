import {
  AVATAR_HEADING_DEADBAND_DEG,
  AVATAR_HEADING_SMOOTH_NEXT_WEIGHT,
  AVATAR_HEADING_SMOOTH_PREV_WEIGHT,
  AVATAR_SECTOR_CENTERS,
  AVATAR_SECTOR_HALF_SPAN_DEG,
  AVATAR_SECTOR_HYSTERESIS_DEG,
} from '@/constants/map';
import { AVATAR_DIRECTIONS, resolveAvatarAssetUrl } from '@/lib/avatar-api';
import type { AvatarCompositeLayer, AvatarDirection, AvatarStateLayers } from '@/types/avatar';
import type { Coordinates } from '@/types/map';

/**
 * Zoom-linked avatar marker scale matching Web `avatarScaleForZoom`
 * (`html/script/map/map.js`, lines 1797-1806).
 */
export function avatarScaleForZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  if (zoom <= 12) return 0.55;
  if (zoom <= 13) return 0.68;
  if (zoom <= 14) return 0.8;
  if (zoom <= 15) return 0.9;
  if (zoom <= 16) return 1;
  if (zoom <= 17) return 1.08;
  return 1.16;
}

/**
 * Normalizes any finite heading in degrees into `[0, 360)`.
 */
export function normalizeHeadingDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/**
 * Shortest angular distance between two headings in degrees (`[0, 180]`),
 * matching Web `shortestAngleDiffDeg` (`html/script/map/map.js`, lines 2137-2139).
 */
export function shortestAngleDiffDeg(a: number, b: number): number {
  const diff = ((((a - b) + 540) % 360) + 360) % 360 - 180;
  return Math.abs(diff);
}

/**
 * Forward geographic bearing in degrees clockwise from North (`[0, 360)`)
 * from `from` to `to`. Returns `null` if coordinates are identical or non-finite.
 */
export function calculateBearingDeg(from: Coordinates, to: Coordinates): number | null {
  if (
    !Number.isFinite(from.lat) ||
    !Number.isFinite(from.lng) ||
    !Number.isFinite(to.lat) ||
    !Number.isFinite(to.lng)
  ) {
    return null;
  }

  const lat1 = (from.lat * Math.PI) / 180;
  const lat2 = (to.lat * Math.PI) / 180;
  const dLng = ((to.lng - from.lng) * Math.PI) / 180;

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);

  if (Math.hypot(x, y) < 1e-12) {
    return null;
  }

  const rad = Math.atan2(y, x);
  return normalizeHeadingDeg((rad * 180) / Math.PI);
}

/**
 * Quantizes a compass/course heading (0° = North, clockwise) into one of the 4 avatar
 * facing directions (`back`, `right`, `front`, `left`) with `±10°` hysteresis around
 * the active sector center, matching Web `resolveAvatarSector`
 * (`html/script/map/map.js`, lines 1787-1793 & 2023-2038).
 */
export function resolveAvatarSector(
  headingDeg: number | null,
  currentSector: AvatarDirection | null
): AvatarDirection {
  if (headingDeg === null || !Number.isFinite(headingDeg)) {
    return 'front';
  }

  const normalized = normalizeHeadingDeg(headingDeg);
  if (currentSector !== null && Object.prototype.hasOwnProperty.call(AVATAR_SECTOR_CENTERS, currentSector)) {
    const center = AVATAR_SECTOR_CENTERS[currentSector];
    if (shortestAngleDiffDeg(normalized, center) <= AVATAR_SECTOR_HALF_SPAN_DEG + AVATAR_SECTOR_HYSTERESIS_DEG) {
      return currentSector;
    }
  }

  if (normalized >= 315 || normalized < 45) return 'back';
  if (normalized >= 45 && normalized < 135) return 'right';
  if (normalized >= 135 && normalized < 225) return 'front';
  return 'left';
}

/**
 * Resolves facing relative to the top of the screen. A camera bearing of 0
 * reproduces the original north-up sector selection exactly.
 */
export function resolveScreenAvatarSector(
  headingDeg: number | null,
  cameraBearingDeg: number,
  currentSector: AvatarDirection | null
): AvatarDirection {
  if (headingDeg === null || !Number.isFinite(headingDeg)) {
    return resolveAvatarSector(headingDeg, currentSector);
  }

  const bearing = Number.isFinite(cameraBearingDeg) ? cameraBearingDeg : 0;
  return resolveAvatarSector(normalizeHeadingDeg(headingDeg - bearing), currentSector);
}

export interface HeadingSmootherState {
  vecX: number | null;
  vecY: number | null;
  displayedHeadingDeg: number | null;
}

export function createHeadingSmootherState(): HeadingSmootherState {
  return {
    vecX: null,
    vecY: null,
    displayedHeadingDeg: null,
  };
}

/**
 * Updates the unit-vector exponential moving average (0.75 previous + 0.25 new) with
 * a 2° deadband matching Web `handleDeviceOrientation` (`html/script/map/map.js`, lines 2150-2175).
 * Returns the updated displayed heading (or `null` when filtered by the 2° deadband).
 */
export function stepHeadingSmoother(
  state: HeadingSmootherState,
  rawHeadingDeg: number
): number | null {
  if (!Number.isFinite(rawHeadingDeg)) {
    return null;
  }

  const normalized = normalizeHeadingDeg(rawHeadingDeg);
  const rad = (normalized * Math.PI) / 180;
  const nx = Math.sin(rad);
  const ny = Math.cos(rad);

  if (state.vecX === null || state.vecY === null) {
    state.vecX = nx;
    state.vecY = ny;
  } else {
    const wx = state.vecX * AVATAR_HEADING_SMOOTH_PREV_WEIGHT + nx * AVATAR_HEADING_SMOOTH_NEXT_WEIGHT;
    const wy = state.vecY * AVATAR_HEADING_SMOOTH_PREV_WEIGHT + ny * AVATAR_HEADING_SMOOTH_NEXT_WEIGHT;
    const norm = Math.hypot(wx, wy);
    if (norm > 1e-6) {
      state.vecX = wx / norm;
      state.vecY = wy / norm;
    } else {
      state.vecX = nx;
      state.vecY = ny;
    }
  }

  const smoothedDeg = normalizeHeadingDeg((Math.atan2(state.vecX, state.vecY) * 180) / Math.PI);
  if (
    state.displayedHeadingDeg !== null &&
    shortestAngleDiffDeg(smoothedDeg, state.displayedHeadingDeg) < AVATAR_HEADING_DEADBAND_DEG
  ) {
    return null;
  }

  state.displayedHeadingDeg = smoothedDeg;
  return smoothedDeg;
}

/**
 * Resolves ordered bottom-to-top compositing layer URIs for `direction` (falling back
 * to `layers.front` when the requested direction array is empty, matching `map.js:1922-1924`).
 */
export function resolveDirectionLayerUris(
  layers: AvatarStateLayers,
  direction: AvatarDirection
): AvatarCompositeLayer[] {
  const dirPaths =
    Array.isArray(layers[direction]) && layers[direction].length > 0
      ? layers[direction]
      : Array.isArray(layers.front)
        ? layers.front
        : [];

  const resolved: AvatarCompositeLayer[] = [];
  dirPaths.forEach((rawPath, index) => {
    const uri = resolveAvatarAssetUrl(rawPath);
    if (uri) {
      resolved.push({ key: `${direction}-${index}`, uri });
    }
  });
  return resolved;
}

/**
 * Collects every unique absolute layer URI across all 4 directions (`front`, `right`, `back`, `left`)
 * for upfront `expo-image` prefetching so direction switches have zero decode flicker.
 */
export function collectUniqueAvatarLayerUris(layers: AvatarStateLayers): string[] {
  const seen = new Set<string>();
  for (const dir of AVATAR_DIRECTIONS) {
    const paths = layers[dir];
    if (!Array.isArray(paths)) continue;
    for (const rawPath of paths) {
      const uri = resolveAvatarAssetUrl(rawPath);
      if (uri) {
        seen.add(uri);
      }
    }
  }
  return Array.from(seen);
}
