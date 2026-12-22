import { useTrackLineColor } from '@/components/map/FootprintOverlay';
import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  type ImageEntry,
  Images,
  Layer,
  type LngLatBounds,
  Map as MapLibreMap,
  type MapRef,
  type PressEventWithFeatures,
  RasterSource,
  TransformRequestManager,
  type ViewStateChangeEvent,
} from '@maplibre/maplibre-react-native';
import * as Location from 'expo-location';
import { useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useColorScheme,
  View,
} from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  BADGE_FALLBACK_ICON_ID,
  BADGE_PIN_BORDER_COLOR,
  BADGE_PIN_CIRCLE_RADIUS,
  BADGE_PIN_ICON_SCALE,
  BADGE_PIN_SELECTED_BORDER_COLOR,
  BADGE_PIN_SELECTED_CIRCLE_RADIUS,
  BADGE_PIN_SELECTED_ICON_SCALE,
  BASE_RASTER_MAP_STYLE,
  CAMERA_ANIMATION_DURATION_MS,
  DEFAULT_MAP_CENTER,
  INITIAL_USER_ZOOM,
  OSM_ATTRIBUTION,
  OSM_MAX_ZOOM,
  OSM_MIN_ZOOM,
  OSM_RASTER_TILE_URL,
  OSM_TILE_HOST_PATTERN,
  OSM_TILE_SIZE,
  OSM_USER_AGENT,
} from '@/constants/map';
import { Colors } from '@/constants/theme';
import { useMapSpots } from '@/hooks/use-map-spots';
import { type LanguageCode, useI18n } from '@/i18n';
import {
  decodeGeohashBounds,
  encodeGeohash,
  type FootprintPoint,
  type GeohashBounds,
  type DisplaySegment,
  getDisplayTraceForDate,
  getVisitedCells,
  hasAnyFootprintPoints,
  subscribeFootprintUpdates,
  type VisitedCell,
} from '@/lib/footprints';
import { formatLocalDateKey, getLocalStartOfDay } from '@/lib/steps';
import type { Coordinates, MapSpot } from '@/types/map';

const BADGE_FALLBACK_ASSET = require('@/assets/images/badge-fallback.png');
const BRAND_GREEN = Colors.light.primary;
const TRAJECTORY_FIT_MAX_ZOOM = 17;
const SINGLE_POINT_ZOOM = 16;

const FOG_FILL_COLOR = '#808080';
const FOG_FILL_OPACITY = 0.35;
const FOG_FEATHER_MID_OPACITY = 0.2;
const FOG_FEATHER_NEAR_OPACITY = 0.08;
const FOG_MAX_HOLES = 20000;
const FOG_MAX_FEATURES = 60000;
const FOG_VIEWPORT_MARGIN_RATIO = 0.5;
const FOG_VIEWPORT_DEBOUNCE_MS = 300;
const FOG_MIN_LAT = -85;
const FOG_MAX_LAT = 85;
const FOG_MIN_LNG = -180;
const FOG_MAX_LNG = 180;

// RFC 7946 counterclockwise exterior ring covering the Web Mercator world.
const WORLD_FOG_OUTER_RING: GeoJSON.Position[] = [
  [FOG_MIN_LNG, FOG_MIN_LAT],
  [FOG_MAX_LNG, FOG_MIN_LAT],
  [FOG_MAX_LNG, FOG_MAX_LAT],
  [FOG_MIN_LNG, FOG_MAX_LAT],
  [FOG_MIN_LNG, FOG_MIN_LAT],
];

interface DecodedCell {
  cell: string;
  bounds: GeohashBounds;
  centerLat: number;
  centerLng: number;
}

function isValidLngLatBounds(bounds: unknown): bounds is LngLatBounds {
  return (
    Array.isArray(bounds) &&
    bounds.length === 4 &&
    typeof bounds[0] === 'number' &&
    typeof bounds[1] === 'number' &&
    typeof bounds[2] === 'number' &&
    typeof bounds[3] === 'number' &&
    Number.isFinite(bounds[0]) &&
    Number.isFinite(bounds[1]) &&
    Number.isFinite(bounds[2]) &&
    Number.isFinite(bounds[3])
  );
}

/**
 * Converts a geohash cell's bounds to an RFC 7946 clockwise interior hole ring.
 */
function cellBoundsToHoleRing(bounds: GeohashBounds): GeoJSON.Position[] | null {
  const minLat = Math.max(FOG_MIN_LAT, Math.min(FOG_MAX_LAT, bounds.minLat));
  const maxLat = Math.max(FOG_MIN_LAT, Math.min(FOG_MAX_LAT, bounds.maxLat));
  const minLng = Math.max(FOG_MIN_LNG, Math.min(FOG_MAX_LNG, bounds.minLng));
  const maxLng = Math.max(FOG_MIN_LNG, Math.min(FOG_MAX_LNG, bounds.maxLng));

  if (maxLat <= minLat || maxLng <= minLng) return null;

  return [
    [minLng, minLat],
    [minLng, maxLat],
    [maxLng, maxLat],
    [maxLng, minLat],
    [minLng, minLat],
  ];
}

function buildFogGeoJson(
  decodedVisitedCells: readonly DecodedCell[],
  trajectoryPoints: readonly FootprintPoint[],
  viewportBounds: LngLatBounds | null,
  fallbackCenter: readonly [number, number]
): GeoJSON.FeatureCollection<GeoJSON.Polygon> {
  // 1. Always include cells containing points of the currently displayed day's trajectory.
  const trajectoryCellIds = new Set<string>();
  const trajectoryCells: DecodedCell[] = [];

  for (const pt of trajectoryPoints) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
    const cell = encodeGeohash(pt.lat, pt.lng, 7);
    if (trajectoryCellIds.has(cell)) continue;
    trajectoryCellIds.add(cell);

    const bounds = decodeGeohashBounds(cell);
    if (!bounds) continue;
    trajectoryCells.push({
      cell,
      bounds,
      centerLat: (bounds.minLat + bounds.maxLat) / 2,
      centerLng: (bounds.minLng + bounds.maxLng) / 2,
    });
  }

  // Compute viewport center and expanded viewport bounds (+50% margin on each side).
  let centerLng = fallbackCenter[0];
  let centerLat = fallbackCenter[1];
  let expSouth = FOG_MIN_LAT;
  let expNorth = FOG_MAX_LAT;
  let expWest = FOG_MIN_LNG;
  let expEast = FOG_MAX_LNG;
  let wrapsAntimeridian = false;

  if (viewportBounds) {
    const [west, south, east, north] = viewportBounds;
    const latSpan = Math.max(0.001, north - south);
    const latMargin = latSpan * FOG_VIEWPORT_MARGIN_RATIO;
    expSouth = Math.max(FOG_MIN_LAT, south - latMargin);
    expNorth = Math.min(FOG_MAX_LAT, north + latMargin);
    centerLat = (south + north) / 2;

    if (east >= west) {
      const lngSpan = Math.max(0.001, east - west);
      const lngMargin = lngSpan * FOG_VIEWPORT_MARGIN_RATIO;
      expWest = Math.max(FOG_MIN_LNG, west - lngMargin);
      expEast = Math.min(FOG_MAX_LNG, east + lngMargin);
      centerLng = (west + east) / 2;
    } else {
      wrapsAntimeridian = true;
      const lngSpan = Math.max(0.001, 360 - (west - east));
      const lngMargin = lngSpan * FOG_VIEWPORT_MARGIN_RATIO;
      expWest = Math.max(FOG_MIN_LNG, west - lngMargin);
      expEast = Math.min(FOG_MAX_LNG, east + lngMargin);
      const rawCenter = west + lngSpan / 2;
      centerLng = rawCenter > 180 ? rawCenter - 360 : rawCenter;
    }
  }

  const cosLat = Math.max(0.1, Math.cos((centerLat * Math.PI) / 180));
  const distSqToCenter = (item: DecodedCell): number => {
    const dLat = item.centerLat - centerLat;
    let dLng = item.centerLng - centerLng;
    if (dLng > 180) dLng -= 360;
    else if (dLng < -180) dLng += 360;
    const scaledDLng = dLng * cosLat;
    return dLat * dLat + scaledDLng * scaledDLng;
  };

  let selectedTrajectory = trajectoryCells;
  if (selectedTrajectory.length > FOG_MAX_HOLES) {
    selectedTrajectory = [...selectedTrajectory]
      .sort((a, b) => distSqToCenter(a) - distSqToCenter(b))
      .slice(0, FOG_MAX_HOLES);
  }

  const remainingBudget = FOG_MAX_HOLES - selectedTrajectory.length;
  let selectedVisited: DecodedCell[] = [];

  if (remainingBudget > 0 && decodedVisitedCells.length > 0) {
    const candidates: DecodedCell[] = [];
    for (const item of decodedVisitedCells) {
      if (trajectoryCellIds.has(item.cell)) continue;
      if (viewportBounds) {
        const b = item.bounds;
        if (b.maxLat < expSouth || b.minLat > expNorth) continue;
        if (wrapsAntimeridian) {
          const inWestBand = b.maxLng >= expWest;
          const inEastBand = b.minLng <= expEast;
          if (!inWestBand && !inEastBand) continue;
        } else if (b.maxLng < expWest || b.minLng > expEast) {
          continue;
        }
      }
      candidates.push(item);
    }

    if (candidates.length > remainingBudget) {
      candidates.sort((a, b) => distSqToCenter(a) - distSqToCenter(b));
      selectedVisited = candidates.slice(0, remainingBudget);
    } else {
      selectedVisited = candidates;
    }
  }

  const selected = [...selectedTrajectory, ...selectedVisited];
  const coordinates: GeoJSON.Position[][] = [WORLD_FOG_OUTER_RING];
  const result: GeoJSON.FeatureCollection<GeoJSON.Polygon> = {
    type: 'FeatureCollection',
    features: [{
      type: 'Feature',
      properties: { zone: 'far' },
      geometry: { type: 'Polygon', coordinates },
    }],
  };
  const first = selected[0]?.bounds;
  if (!first) return result;

  const spanLng = first.maxLng - first.minLng;
  const spanLat = first.maxLat - first.minLat;
  const key = (rect: GeohashBounds) => {
    const lng = (rect.minLng + rect.maxLng) / 2;
    const lat = (rect.minLat + rect.maxLat) / 2;
    return `${Math.round(lng / spanLng)}:${Math.round(lat / spanLat)}`;
  };

  type RectMap = Map<string, GeohashBounds>;
  const s0: RectMap = new Map();
  for (const { bounds } of selected) s0.set(key(bounds), bounds);

  function dilate(input: RectMap): RectMap | null {
    const output = new Map(input);
    for (const rect of input.values()) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (!dx && !dy) continue;
          const neighbor = {
            minLng: rect.minLng + dx * spanLng,
            maxLng: rect.maxLng + dx * spanLng,
            minLat: rect.minLat + dy * spanLat,
            maxLat: rect.maxLat + dy * spanLat,
          };
          output.set(key(neighbor), neighbor);
          // Holes plus all bands. The count can only grow during dilation.
          if (output.size + (output.size - s0.size) > FOG_MAX_FEATURES) return null;
        }
      }
    }
    return output;
  }

  const s1 = dilate(s0);
  const s2 = s1 && dilate(s1);
  const outer = s2 ?? s1 ?? s0;
  for (const [id, rect] of outer) {
    const ring = cellBoundsToHoleRing(rect);
    if (!ring) continue;
    coordinates.push(ring);
    if (s0.has(id)) continue;
    result.features.push({
      type: 'Feature',
      properties: { zone: s1?.has(id) ? 'near' : 'mid' },
      geometry: { type: 'Polygon', coordinates: [ring.slice().reverse()] },
    });
  }
  return result;
}

const JA_WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const;
const ZH_WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'] as const;
const KO_WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;
const EN_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const EN_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

interface ParsedDateParts {
  year: number;
  month: number;
  day: number;
}

interface VisitedSpotItem {
  spot: MapSpot;
  visitDate: ParsedDateParts | null;
}

function parseDateParts(raw: string | null | undefined): ParsedDateParts | null {
  if (!raw) return null;
  const match = /^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  return { year, month, day };
}

function formatDaySwitcherLabel(date: Date, lang: LanguageCode): string {
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const dow = date.getDay();

  if (lang === 'en') {
    return `${EN_MONTHS[month - 1]} ${day} (${EN_WEEKDAYS[dow]})`;
  }
  if (lang === 'zh-CN') {
    return `${month}月${day}日（周${ZH_WEEKDAYS[dow]}）`;
  }
  if (lang === 'ko') {
    return `${month}월 ${day}일 (${KO_WEEKDAYS[dow]})`;
  }
  return `${month}月${day}日（${JA_WEEKDAYS[dow]}）`;
}

function formatVisitDateParts(parts: ParsedDateParts, lang: LanguageCode): string {
  if (lang === 'en') {
    return `${EN_MONTHS[parts.month - 1]} ${parts.day}, ${parts.year}`;
  }
  if (lang === 'ko') {
    return `${parts.year}년 ${parts.month}월 ${parts.day}일`;
  }
  return `${parts.year}年${parts.month}月${parts.day}日`;
}

function computePointsBounds(
  points: readonly FootprintPoint[]
): [number, number, number, number] | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  let validCount = 0;

  for (const pt of points) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
    validCount += 1;
    if (pt.lng < west) west = pt.lng;
    if (pt.lng > east) east = pt.lng;
    if (pt.lat < south) south = pt.lat;
    if (pt.lat > north) north = pt.lat;
  }

  if (validCount === 0) return null;
  return [west, south, east, north];
}

/**
 * Dedicated Footprint Map screen (Phase 1 §2 slice 3a):
 * - Displays the selected day's on-device trajectory polyline (or single-point circle)
 *   with prev/next day switching.
 * - Displays visited-spot pins (checked-in spots from `useMapSpots`) distinctly from normal
 *   spot pins; tapping a pin shows a compact card with spot name and visit date.
 * - Works regardless of whether background recording is ON or OFF.
 */
export default function FootprintsMapScreen() {
  const isDark = useColorScheme() === 'dark';
  const insets = useSafeAreaInsets();
  // On iOS the native-stack header is translucent and this screen's content
  // extends underneath it, so the day switcher must start below the header
  // (status-bar inset + 44pt navigation bar + 8pt margin). On Android the
  // toolbar occupies layout space, so the base offset (12) stays correct.
  const topOverlayTop = Platform.OS === 'ios' ? insets.top + 52 : 12;
  const { lang, t } = useI18n();

  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const loadSeqRef = useRef(0);
  const initialFallbackAppliedRef = useRef(false);
  const lastFittedKeyRef = useRef<string | null>(null);
  const viewportDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selectedDate, setSelectedDate] = useState<Date>(() => getLocalStartOfDay(new Date()));
  const [segments, setSegments] = useState<DisplaySegment[]>([]);
  const points = useMemo(() => segments.flatMap((segment) => segment.points), [segments]);
  const [visitedCells, setVisitedCells] = useState<VisitedCell[]>([]);
  const [hasAnyPoints, setHasAnyPoints] = useState<boolean>(false);
  const [isLoadingDay, setIsLoadingDay] = useState<boolean>(true);
  const [isMapReady, setIsMapReady] = useState<boolean>(false);
  const [userLocation, setUserLocation] = useState<Coordinates | null>(null);
  const trackColor = useTrackLineColor(userLocation);
  const [selectedSpotId, setSelectedSpotId] = useState<number | null>(null);
  const [viewportBounds, setViewportBounds] = useState<LngLatBounds | null>(null);

  const { spots } = useMapSpots();
  const [missingBadgeKeys, setMissingBadgeKeys] = useState<Record<string, true>>({});
  const mapImages = useMemo<Record<string, ImageEntry>>(() => {
    const entries: Record<string, ImageEntry> = {
      [BADGE_FALLBACK_ICON_ID]: BADGE_FALLBACK_ASSET,
    };

    for (const spot of spots) {
      if (!spot.isAcquired) continue;
      const iconId = `badge_${spot.spotId}`;
      entries[iconId] = missingBadgeKeys[iconId] ? BADGE_FALLBACK_ASSET : spot.badgeImageUrl;
    }

    return entries;
  }, [spots, missingBadgeKeys]);

  const handleImageMissing = useCallback(
    (event: NativeSyntheticEvent<{ image: string }>) => {
      const missingKey = event.nativeEvent.image;
      if (!missingKey || !missingKey.startsWith('badge_')) {
        return;
      }
      setMissingBadgeKeys((prev) => {
        if (prev[missingKey]) return prev;
        return { ...prev, [missingKey]: true };
      });
    },
    []
  );

  const todayKey = formatLocalDateKey(getLocalStartOfDay(new Date()));
  const selectedDateKey = formatLocalDateKey(selectedDate);
  const isToday = selectedDateKey >= todayKey;

  // Register a compliant User-Agent header for OSM raster tile requests (matching Map2DView).
  useEffect(() => {
    TransformRequestManager.addHeader({
      id: 'kankore-osm-user-agent',
      match: OSM_TILE_HOST_PATTERN,
      name: 'User-Agent',
      value: OSM_USER_AGENT,
    });
  }, []);

  // Read current location passively (only if foreground permission is already granted)
  // so initial camera can center on the user when today has no points.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let cancelled = false;

    void (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted || cancelled) return;

        const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 300_000 });
        if (
          lastKnown &&
          Number.isFinite(lastKnown.coords.latitude) &&
          Number.isFinite(lastKnown.coords.longitude)
        ) {
          if (!cancelled) {
            setUserLocation({
              lat: lastKnown.coords.latitude,
              lng: lastKnown.coords.longitude,
            });
          }
          return;
        }

        const current = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        if (
          !cancelled &&
          Number.isFinite(current.coords.latitude) &&
          Number.isFinite(current.coords.longitude)
        ) {
          setUserLocation({
            lat: current.coords.latitude,
            lng: current.coords.longitude,
          });
        }
      } catch {
        // Ignore location errors; fallback camera uses DEFAULT_MAP_CENTER.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const loadDayData = useCallback(async (dateKey: string) => {
    const seq = ++loadSeqRef.current;
    setIsLoadingDay(true);
    try {
      const [dayPoints, cells, anyPoints] = await Promise.all([
        getDisplayTraceForDate(dateKey),
        getVisitedCells(),
        hasAnyFootprintPoints(),
      ]);
      if (loadSeqRef.current !== seq) return;
      setSegments(dayPoints.segments);
      setVisitedCells(cells);
      setHasAnyPoints(anyPoints);
    } finally {
      if (loadSeqRef.current === seq) {
        setIsLoadingDay(false);
      }
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadDayData(selectedDateKey);
    }, [loadDayData, selectedDateKey])
  );

  useEffect(() => {
    return () => {
      if (viewportDebounceTimerRef.current) {
        clearTimeout(viewportDebounceTimerRef.current);
        viewportDebounceTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    return subscribeFootprintUpdates(() => {
      void loadDayData(selectedDateKey);
    });
  }, [loadDayData, selectedDateKey]);

  const visitedCellsByCell = useMemo(() => {
    const map = new Map<string, VisitedCell>();
    for (const item of visitedCells) {
      map.set(item.cell, item);
    }
    return map;
  }, [visitedCells]);

  const decodedVisitedCells = useMemo<DecodedCell[]>(() => {
    const decoded: DecodedCell[] = [];
    for (const item of visitedCells) {
      const bounds = decodeGeohashBounds(item.cell);
      if (!bounds) continue;
      decoded.push({
        cell: item.cell,
        bounds,
        centerLat: (bounds.minLat + bounds.maxLat) / 2,
        centerLng: (bounds.minLng + bounds.maxLng) / 2,
      });
    }
    return decoded;
  }, [visitedCells]);

  const fogFallbackCenter = useMemo<readonly [number, number]>(
    () => (userLocation ? [userLocation.lng, userLocation.lat] : DEFAULT_MAP_CENTER),
    [userLocation]
  );

  const fogGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Polygon>>(
    () => buildFogGeoJson(decodedVisitedCells, points, viewportBounds, fogFallbackCenter),
    [decodedVisitedCells, points, viewportBounds, fogFallbackCenter]
  );

  // Checked-in / cleared spots from existing `useMapSpots` hook, with visit date resolved
  // from badge `earnedDate` first, falling back to local `visited_cells.firstDate` via geohash-7.
  const visitedSpots = useMemo<VisitedSpotItem[]>(() => {
    return spots
      .filter((spot) => spot.isAcquired)
      .map((spot) => {
        const badgeDate = parseDateParts(spot.earnedDate);
        if (badgeDate) {
          return { spot, visitDate: badgeDate };
        }
        const cell = encodeGeohash(spot.latitude, spot.longitude, 7);
        const cellRecord = visitedCellsByCell.get(cell);
        const fallbackDate = parseDateParts(cellRecord?.firstDate);
        return { spot, visitDate: fallbackDate };
      });
  }, [spots, visitedCellsByCell]);

  const visitedSpotsById = useMemo(() => {
    const map = new Map<number, VisitedSpotItem>();
    for (const item of visitedSpots) {
      map.set(item.spot.spotId, item);
    }
    return map;
  }, [visitedSpots]);

  const selectedVisitedSpot = useMemo<VisitedSpotItem | null>(() => {
    if (selectedSpotId === null) return null;
    return visitedSpotsById.get(selectedSpotId) ?? null;
  }, [selectedSpotId, visitedSpotsById]);

  // Fit camera to the selected day's trajectory when points exist;
  // on initial load with no points, center on user location if available (else DEFAULT_MAP_CENTER).
  useEffect(() => {
    if (!isMapReady || isLoadingDay) return;

    if (points.length === 1) {
      const fitKey = `${selectedDateKey}:1:${points[0].id}`;
      if (lastFittedKeyRef.current === fitKey) return;
      lastFittedKeyRef.current = fitKey;
      initialFallbackAppliedRef.current = true;

      cameraRef.current?.easeTo({
        center: [points[0].lng, points[0].lat],
        zoom: SINGLE_POINT_ZOOM,
        duration: CAMERA_ANIMATION_DURATION_MS,
      });
      return;
    }

    if (points.length >= 2) {
      const fitKey = `${selectedDateKey}:${points.length}:${points[0].id}:${points[points.length - 1].id}`;
      if (lastFittedKeyRef.current === fitKey) return;
      lastFittedKeyRef.current = fitKey;
      initialFallbackAppliedRef.current = true;

      const bounds = computePointsBounds(points);
      if (!bounds) return;

      const [west, south, east, north] = bounds;
      if (west === east && south === north) {
        cameraRef.current?.easeTo({
          center: [west, south],
          zoom: SINGLE_POINT_ZOOM,
          duration: CAMERA_ANIMATION_DURATION_MS,
        });
        return;
      }

      cameraRef.current?.fitBounds(bounds, {
        padding: { top: 96, right: 48, bottom: 120, left: 48 },
        duration: CAMERA_ANIMATION_DURATION_MS,
      });

      setTimeout(() => {
        void mapRef.current?.getZoom().then((zoom) => {
          if (Number.isFinite(zoom) && zoom > TRAJECTORY_FIT_MAX_ZOOM) {
            cameraRef.current?.zoomTo(TRAJECTORY_FIT_MAX_ZOOM, { duration: 180 });
          }
        });
      }, CAMERA_ANIMATION_DURATION_MS + 60);
      return;
    }

    // No points on the selected day: only apply initial user-location fallback once.
    if (!initialFallbackAppliedRef.current && userLocation) {
      initialFallbackAppliedRef.current = true;
      cameraRef.current?.easeTo({
        center: [userLocation.lng, userLocation.lat],
        zoom: INITIAL_USER_ZOOM,
        duration: CAMERA_ANIMATION_DURATION_MS,
      });
    }
  }, [isLoadingDay, isMapReady, points, selectedDateKey, userLocation]);

  const trajectoryLineGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    return {
      type: 'FeatureCollection',
      features: segments
        .filter((segment) => segment.points.length >= 2)
        .map(({ points, geometry }): GeoJSON.Feature<GeoJSON.LineString> => ({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: geometry ?? points.map((pt) => [pt.lng, pt.lat]),
          },
        })),
    };
  }, [segments]);

  const singlePointGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    return {
      type: 'FeatureCollection',
      features: segments
        .filter((segment) => segment.points.length === 1)
        .map(({ points }): GeoJSON.Feature<GeoJSON.Point> => ({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'Point',
            coordinates: [points[0].lng, points[0].lat],
          },
        })),
    };
  }, [segments]);

  const visitedSpotsGeoJson = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(() => {
    return {
      type: 'FeatureCollection',
      features: visitedSpots.map(({ spot }) => ({
        type: 'Feature',
        id: spot.spotId,
        geometry: {
          type: 'Point',
          coordinates: [spot.longitude, spot.latitude],
        },
        properties: {
          spot_id: spot.spotId,
          badge_icon_id: `badge_${spot.spotId}`,
          is_selected: selectedSpotId === spot.spotId,
        },
      })),
    };
  }, [visitedSpots, selectedSpotId]);

  const handlePrevDay = useCallback(() => {
    setSelectedDate((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() - 1));
  }, []);

  const handleNextDay = useCallback(() => {
    if (isToday) return;
    setSelectedDate((prev) => {
      const next = new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + 1);
      const nextKey = formatLocalDateKey(next);
      return nextKey > todayKey ? prev : next;
    });
  }, [isToday, todayKey]);

  const handleVisitedSpotPress = useCallback(
    (event: NativeSyntheticEvent<PressEventWithFeatures>) => {
      event.stopPropagation();
      const features = event.nativeEvent.features;
      if (!features || features.length === 0) return;

      const props = (features[0].properties ?? {}) as Record<string, unknown>;
      const spotId = Number(props.spot_id);
      if (Number.isFinite(spotId) && visitedSpotsById.has(spotId)) {
        setSelectedSpotId(spotId);
      }
    },
    [visitedSpotsById]
  );

  const handleMapPress = useCallback(() => {
    if (selectedSpotId !== null) {
      setSelectedSpotId(null);
    }
  }, [selectedSpotId]);

  const handleMapReady = useCallback(() => {
    setIsMapReady(true);
    void mapRef.current
      ?.getBounds()
      .then((bounds) => {
        if (isValidLngLatBounds(bounds)) {
          setViewportBounds((prev) => prev ?? bounds);
        }
      })
      .catch(() => {
        // Ignore if native map view is not ready yet; onRegionDidChange will populate bounds.
      });
  }, []);

  const handleRegionDidChange = useCallback(
    (event: NativeSyntheticEvent<ViewStateChangeEvent>) => {
      const bounds = event.nativeEvent.bounds;
      if (!isValidLngLatBounds(bounds)) return;

      if (viewportDebounceTimerRef.current) {
        clearTimeout(viewportDebounceTimerRef.current);
      }
      viewportDebounceTimerRef.current = setTimeout(() => {
        viewportDebounceTimerRef.current = null;
        setViewportBounds(bounds);
      }, FOG_VIEWPORT_DEBOUNCE_MS);
    },
    []
  );

  const palette = useMemo(
    () => ({
      surface: isDark ? 'rgba(30, 41, 59, 0.95)' : 'rgba(255, 255, 255, 0.96)',
      quietSurface: isDark ? 'rgba(30, 41, 59, 0.82)' : 'rgba(255, 255, 255, 0.84)',
      surfaceBorder: isDark ? '#334155' : '#E2E8F0',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#475569',
      textDisabled: isDark ? '#475569' : '#CBD5E1',
      closeBtnBg: isDark ? '#334155' : '#F1F5F9',
    }),
    [isDark]
  );

  const showNoDataAtAll = !isLoadingDay && !hasAnyPoints && visitedSpots.length === 0;
  const showNoPointsForDay = !isLoadingDay && !showNoDataAtAll && points.length === 0;

  return (
    <View style={styles.screen}>
      <MapLibreMap
        ref={mapRef}
        style={styles.map}
        mapStyle={BASE_RASTER_MAP_STYLE}
        touchRotate={false}
        touchPitch={false}
        compass={false}
        attribution
        attributionPosition={{ bottom: Math.max(8, insets.bottom), left: 8 }}
        logo={false}
        onPress={handleMapPress}
        onRegionDidChange={handleRegionDidChange}
        onDidFinishLoadingStyle={handleMapReady}
        onDidFinishLoadingMap={handleMapReady}
      >
        <Camera
          ref={cameraRef}
          initialViewState={{
            center: DEFAULT_MAP_CENTER,
            zoom: INITIAL_USER_ZOOM,
          }}
          minZoom={OSM_MIN_ZOOM}
          maxZoom={OSM_MAX_ZOOM}
        />

        {/* OSM 2D Raster tiles matching Map2DView */}
        <RasterSource
          id="footprint-osm-raster-source"
          tiles={[OSM_RASTER_TILE_URL]}
          tileSize={OSM_TILE_SIZE}
          minzoom={OSM_MIN_ZOOM}
          maxzoom={OSM_MAX_ZOOM}
          attribution={OSM_ATTRIBUTION}
        >
          <Layer id="footprint-osm-raster-layer" type="raster" />
        </RasterSource>

        {/* Fog layer: light monochrome veil that lifts over visited cells & active day trajectory */}
        <GeoJSONSource id="footprint-fog-source" data={fogGeoJson}>
          <Layer
            id="footprint-fog-fill"
            type="fill"
            filter={['==', ['get', 'zone'], 'far']}
            paint={{
              'fill-color': FOG_FILL_COLOR,
              'fill-opacity': FOG_FILL_OPACITY,
              'fill-antialias': false,
            }}
          />
          <Layer
            id="footprint-fog-fill-mid"
            type="fill"
            filter={['==', ['get', 'zone'], 'mid']}
            paint={{
              'fill-color': FOG_FILL_COLOR,
              'fill-opacity': FOG_FEATHER_MID_OPACITY,
              'fill-antialias': false,
            }}
          />
          <Layer
            id="footprint-fog-fill-near"
            type="fill"
            filter={['==', ['get', 'zone'], 'near']}
            paint={{
              'fill-color': FOG_FILL_COLOR,
              'fill-opacity': FOG_FEATHER_NEAR_OPACITY,
              'fill-antialias': false,
            }}
          />
        </GeoJSONSource>

        {/* Trajectory polyline (2+ points) */}
        <GeoJSONSource id="footprint-trajectory-source" data={trajectoryLineGeoJson}>
          <Layer
            id="footprint-trajectory-line"
            type="line"
            layout={{
              'line-cap': 'round',
              'line-join': 'round',
            }}
            paint={{
              'line-color': trackColor,
              'line-width': 4,
              'line-opacity': 0.92,
            }}
          />
        </GeoJSONSource>

        {/* Single-point marker (1 point for the day) */}
        <GeoJSONSource id="footprint-single-point-source" data={singlePointGeoJson}>
          <Layer
            id="footprint-single-point-circle"
            type="circle"
            paint={{
              'circle-radius': 7,
              'circle-color': trackColor,
              'circle-stroke-width': 2.5,
              'circle-stroke-color': '#FFFFFF',
            }}
          />
        </GeoJSONSource>

        <Images images={mapImages} onImageMissing={handleImageMissing} />
        <GeoJSONSource
          id="footprint-visited-spots-source"
          data={visitedSpotsGeoJson}
          onPress={handleVisitedSpotPress}
        >
          <Layer
            id="footprint-visited-spot-selected-halo"
            type="circle"
            filter={['==', ['get', 'is_selected'], true]}
            paint={{
              'circle-radius': 20,
              'circle-color': 'rgba(21, 128, 61, 0.25)',
            }}
          />
          <Layer
            id="footprint-visited-spot-circle"
            type="circle"
            paint={{
              'circle-radius': [
                'case', ['get', 'is_selected'], BADGE_PIN_SELECTED_CIRCLE_RADIUS, BADGE_PIN_CIRCLE_RADIUS,
              ],
              'circle-color': '#FFFFFF',
              'circle-stroke-width': 3,
              'circle-stroke-color': [
                'case', ['get', 'is_selected'], BADGE_PIN_SELECTED_BORDER_COLOR, BADGE_PIN_BORDER_COLOR,
              ],
            }}
          />
          <Layer
            id="footprint-visited-spot-badge"
            type="symbol"
            layout={{
              'icon-image': ['get', 'badge_icon_id'],
              'icon-anchor': 'center',
              'icon-size': [
                'case', ['get', 'is_selected'], BADGE_PIN_SELECTED_ICON_SCALE, BADGE_PIN_ICON_SCALE,
              ],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            }}
          />
        </GeoJSONSource>
      </MapLibreMap>

      {/* Top day switcher control */}
      <View style={[styles.topOverlay, { top: topOverlayTop }]} pointerEvents="box-none">
        <View
          style={[
            styles.daySwitcher,
            {
              backgroundColor: palette.surface,
              borderColor: palette.surfaceBorder,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('footprints.prevDayA11y')}
            onPress={handlePrevDay}
            hitSlop={8}
            style={({ pressed }) => [styles.dayChevronBtn, pressed && styles.pressed]}
          >
            <SymbolView
              name={{
                ios: 'chevron.left',
                android: 'chevron_left',
                web: 'chevron_left',
              }}
              tintColor={palette.textMain}
              size={18}
            />
          </Pressable>

          <Text style={[styles.dayLabel, { color: palette.textMain }]} numberOfLines={1}>
            {formatDaySwitcherLabel(selectedDate, lang)}
          </Text>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('footprints.nextDayA11y')}
            accessibilityState={{ disabled: isToday }}
            disabled={isToday}
            onPress={handleNextDay}
            hitSlop={8}
            style={({ pressed }) => [
              styles.dayChevronBtn,
              !isToday && pressed && styles.pressed,
            ]}
          >
            <SymbolView
              name={{
                ios: 'chevron.right',
                android: 'chevron_right',
                web: 'chevron_right',
              }}
              tintColor={isToday ? palette.textDisabled : palette.textMain}
              size={18}
            />
          </Pressable>
        </View>

        {showNoPointsForDay ? (
          <View
            style={[
              styles.mutedPill,
              {
                backgroundColor: palette.surface,
                borderColor: palette.surfaceBorder,
              },
            ]}
          >
            <Text style={[styles.mutedPillText, { color: palette.textSub }]}>
              {t('footprints.noPointsForDay')}
            </Text>
          </View>
        ) : null}

        {showNoDataAtAll ? (
          <View
            style={[
              styles.emptyStateCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.surfaceBorder,
              },
            ]}
          >
            <Text style={[styles.emptyStateText, { color: palette.textSub }]}>
              {t('footprints.emptyState')}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Quiet fog caption chip (hidden while a spot callout occupies the bottom area) */}
      {!selectedVisitedSpot ? (
        <View
          style={[
            styles.fogCaptionWrapper,
            { bottom: Math.max(12, insets.bottom + 4) },
          ]}
          pointerEvents="none"
        >
          <View
            style={[
              styles.fogCaptionChip,
              {
                backgroundColor: palette.quietSurface,
                borderColor: palette.surfaceBorder,
              },
            ]}
          >
            <Text style={[styles.fogCaptionText, { color: palette.textSub }]} numberOfLines={1}>
              {t('footprints.fogCaption')}
            </Text>
          </View>
        </View>
      ) : null}

      {/* Selected visited-spot callout card */}
      {selectedVisitedSpot ? (
        <Animated.View
          entering={FadeInDown.duration(180)}
          exiting={FadeOutDown.duration(150)}
          style={[
            styles.spotCalloutWrapper,
            { bottom: Math.max(24, insets.bottom + 16) },
          ]}
          pointerEvents="box-none"
        >
          <View
            style={[
              styles.spotCalloutCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.surfaceBorder,
              },
            ]}
          >
            <View style={styles.spotCalloutIconWrap}>
              <SymbolView
                name={{
                  ios: 'checkmark.circle.fill',
                  android: 'check_circle',
                  web: 'check_circle',
                }}
                tintColor={BRAND_GREEN}
                size={22}
              />
            </View>

            <View style={styles.spotCalloutBody}>
              <Text
                style={[styles.spotCalloutName, { color: palette.textMain }]}
                numberOfLines={2}
              >
                {selectedVisitedSpot.spot.name}
              </Text>
              {selectedVisitedSpot.visitDate ? (
                <Text style={[styles.spotCalloutDate, { color: palette.textSub }]}>
                  {t('footprints.visitDate', {
                    date: formatVisitDateParts(selectedVisitedSpot.visitDate, lang),
                  })}
                </Text>
              ) : null}
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('common.close')}
              onPress={() => setSelectedSpotId(null)}
              hitSlop={8}
              style={({ pressed }) => [
                styles.spotCalloutCloseBtn,
                { backgroundColor: palette.closeBtnBg },
                pressed && styles.pressed,
              ]}
            >
              <SymbolView
                name={{
                  ios: 'xmark',
                  android: 'close',
                  web: 'close',
                }}
                tintColor={palette.textSub}
                size={14}
              />
            </Pressable>
          </View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    position: 'relative',
  },
  map: {
    flex: 1,
  },
  topOverlay: {
    position: 'absolute',
    top: 12,
    left: 16,
    right: 16,
    alignItems: 'center',
    gap: 8,
  },
  daySwitcher: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minWidth: 224,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 9999,
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 4,
  },
  dayChevronBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayLabel: {
    fontSize: 15,
    fontWeight: '700',
    paddingHorizontal: 10,
    textAlign: 'center',
  },
  mutedPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 9999,
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  mutedPillText: {
    fontSize: 12,
    fontWeight: '500',
  },
  emptyStateCard: {
    maxWidth: 320,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  emptyStateText: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  spotCalloutWrapper: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
  },
  spotCalloutCard: {
    width: '100%',
    maxWidth: 440,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 6,
  },
  spotCalloutIconWrap: {
    flexShrink: 0,
  },
  spotCalloutBody: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  spotCalloutName: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  spotCalloutDate: {
    fontSize: 13,
    fontWeight: '500',
  },
  spotCalloutCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  pressed: {
    opacity: 0.72,
  },
  fogCaptionWrapper: {
    position: 'absolute',
    right: 12,
    alignItems: 'flex-end',
  },
  fogCaptionChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9999,
    borderWidth: 1,
  },
  fogCaptionText: {
    fontSize: 11,
    fontWeight: '500',
  },
});
