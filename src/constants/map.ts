import type { StyleSpecification } from '@maplibre/maplibre-react-native';
import liberty from '../assets/map-styles/kankore-liberty.json';

export const MAIN_FOG_FILL_COLOR = '#808080';
export const MAIN_FOG_FILL_OPACITY = 0.35;
export const MAIN_FOG_FEATHER_MID_OPACITY = 0.2;
export const MAIN_FOG_FEATHER_NEAR_OPACITY = 0.08;
// First transportation layer in bundled kankore-liberty. Insert fog below it via beforeId
// so roads, buildings and labels stay readable. Only use when the active style contains it.
export const MAIN_FOG_BELOW_LAYER_ID = 'tunnel_motorway_link_casing';

export const BRIGHTNESS_DAY_COLOR = '#ffffff';
export const BRIGHTNESS_EVENING_COLOR = '#ff9a3c';
export const BRIGHTNESS_EVENING_OPACITY = 0.16;
export const BRIGHTNESS_NIGHT_COLOR = '#0b1026';
export const BRIGHTNESS_NIGHT_OPACITY = 0.26;
export const BRIGHTNESS_EVENING_OPACITY_REDUCED = 0.08;
export const BRIGHTNESS_NIGHT_OPACITY_REDUCED = 0.14;

/**
 * Map configuration and parity constants.
 *
 * All numeric thresholds are copied directly from the Web source of truth:
 * - html/script/map/map.js
 * - html/api/lib/geo.php
 * - html/api/spots.php
 * - html/api/lib/spot_master.php
 */

/** OSM raster tile template matching Web Leaflet L.tileLayer (map.js:250). */
export const OSM_RASTER_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
export const OSM_TILE_SIZE = 256;
export const OSM_MIN_ZOOM = 0;
export const OSM_MAX_ZOOM = 19;
export const OSM_ATTRIBUTION = '© OpenStreetMap 貢献者';
export const OSM_USER_AGENT = 'Kankore/1.0 (https://map-riddle.zyuuuukak1n.dev)';
export const OSM_TILE_HOST_PATTERN = 'tile\\.openstreetmap\\.org';

/**
 * Free OpenFreeMap glyphs endpoint used by MapLibre symbol layers (e.g. cluster counts).
 * Same free provider already used by Kankore's 3D map style.
 */
export const MAP_GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

/** Default initial center: Kobe Sannomiya [lng, lat] (map.js:240: [34.7025, 135.1955]). */
export const DEFAULT_MAP_CENTER: [number, number] = [135.1955, 34.7025];

/** Initial view zoom when user location is resolved (map.js:2234). */
export const INITIAL_USER_ZOOM = 15;

/** Max zoom when fitting all spots as initial fallback (map.js:2235). */
export const INITIAL_FALLBACK_MAX_ZOOM = 8;

/** Max milliseconds to wait for initial GPS fix before falling back to all-spots view (map.js:2236). */
export const INITIAL_GEO_WAIT_MS = 3000;

/** Zoom applied when the user taps the locate/recenter button (map.js:2368). */
export const LOCATE_CENTER_ZOOM = 18;

/** Zoom applied when focusing on a specific spot (map.js:1264, 3271, 3484). */
export const SPOT_FOCUS_ZOOM = 17;

/** Zoom for the facility detail modal's in-app map preview (matches Web embed `z=16`, kankoupage.html:650). */
export const FACILITY_PREVIEW_MAP_ZOOM = 16;

/** Zoom delta per tap on the +/- zoom controls. */
export const ZOOM_CONTROL_STEP = 1;

/** Map camera animation duration in milliseconds. */
export const CAMERA_ANIMATION_DURATION_MS = 350;

/** Padding (pt) used for fitBounds (map.js:2266: padding: [40, 40]). */
export const FIT_BOUNDS_PADDING = {
  top: 40,
  right: 40,
  bottom: 40,
  left: 40,
} as const;

/** Clustering radius in pixels (map.js:1632: maxClusterRadius: 60). */
export const CLUSTER_RADIUS = 60;

/** Zoom at which clustering is disabled (map.js:1633: disableClusteringAtZoom: 16). */
export const CLUSTER_DISABLE_AT_ZOOM = 16;

/**
 * MapLibre GeoJSONSource `clusterMaxZoom` is inclusive (max zoom AT WHICH points cluster),
 * so setting `CLUSTER_DISABLE_AT_ZOOM - 1` (= 15) disables clustering at zoom >= 16.
 */
export const CLUSTER_MAX_ZOOM = CLUSTER_DISABLE_AT_ZOOM - 1;

/** Default check-in challenge radius in meters (map.js:260, spots.checkin_radius_m). */
export const DEFAULT_CHECKIN_RADIUS_M = 50;

/** Expanded check-in radius when range_ticket is active (map.js:287, items master). */
export const EXPANDED_CHECKIN_RADIUS_M = 200;

/** Earth radius in meters used by server/Web Haversine distance (html/api/lib/geo.php:5). */
export const EARTH_RADIUS_M = 6371000;

/** Max pin-match distance in meters (map.js:2608: PIN_MATCH_MAX_DISTANCE_M = 150). */
export const PIN_MATCH_MAX_DISTANCE_M = 150;

/**
 * Map search panel parity constants matching Web `html/script/map/map.js`:
 * - External Nominatim fallback (map.js:2607, 2708-2716)
 * - Area filter default, nearby list cap, and search/area fitBounds framing (map.js:1291, 2997-3001, 3053-3058, 3231)
 */
export const EXTERNAL_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
export const EXTERNAL_SEARCH_VIEWBOX = '135.02,34.88,135.35,34.60';
export const EXTERNAL_SEARCH_LIMIT = 15;
export const AREA_FILTER_ALL = 'all';
export const NEARBY_LIST_MAX_ITEMS = 10;
export const SEARCH_FIT_MAX_ZOOM = 16;
export const SEARCH_FIT_PADDING = 50;
export const MAP_HUD_HEIGHT = 32;

/** Location watch interval / distance matching Web geolocation options (map.js:2413-2415). */
export const LOCATION_WATCH_TIME_INTERVAL_MS = 3000;
export const LOCATION_WATCH_DISTANCE_INTERVAL_M = 3;
export const LOCATION_GET_TIMEOUT_MS = 10000;

/** Number of polygon vertices used to draw the 50m user range circle GeoJSON. */
export const RANGE_CIRCLE_SEGMENTS = 64;

/** Pin & badge rendering dimensions matching Web map.js (lines 1354, 1371, 1517-1520). */
export const DEFAULT_PIN_ICON_ID = 'pin-default';
export const BADGE_FALLBACK_ICON_ID = 'badge-fallback';
export const DEFAULT_PIN_ICON_SIZE = 1;
export const SELECTED_PIN_ICON_SIZE = 2;

/**
 * Badge images in html/assets/badges/spot_<id>.png are 512x512 transparent
 * full-bleed circles: the artwork fills the whole canvas and the area outside
 * the circle is alpha-transparent (converted by tools/make_badge_circular.py;
 * a few legacy badges are still opaque squares pending regeneration).
 * Remote URL images in MapLibre RN load at scale 1, so icon-size = targetDp / 512.
 */
export const BADGE_SOURCE_PX = 512;
export const BADGE_PIN_CIRCLE_RADIUS = 20;
export const BADGE_PIN_SELECTED_CIRCLE_RADIUS = 32;
export const BADGE_PIN_ICON_SCALE = 36 / BADGE_SOURCE_PX;
export const BADGE_PIN_SELECTED_ICON_SCALE = 58 / BADGE_SOURCE_PX;
export const BADGE_PIN_BORDER_COLOR = '#10B981';
export const BADGE_PIN_SELECTED_BORDER_COLOR = '#EF4444';

/** User range circle styling matching Web map.js:2332-2339. */
export const USER_RANGE_CIRCLE_STROKE_COLOR = '#3B82F6';
export const USER_RANGE_CIRCLE_STROKE_OPACITY = 0.55;
export const USER_RANGE_CIRCLE_FILL_COLOR = '#60A5FA';
export const USER_RANGE_CIRCLE_FILL_OPACITY = 0.1;

/**
 * 3D map configuration matching Web `html/script/map/map.js` (`initMap3DToggle`, lines 3762-4606).
 *
 * Uses the free OpenFreeMap `liberty` vector style (spec §1.5 cost principle — no keyed services).
 */
export const OPENFREEMAP_LIBERTY_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
export const OPENFREEMAP_VECTOR_SOURCE_ID = 'openmaptiles';
export const OPENFREEMAP_BUILDING_SOURCE_LAYER = 'building';
/** First symbol layer in OpenFreeMap `liberty` style (matches `style.layers.find(l => l.type === 'symbol')`, map.js:3923-3925). */
export const OPENFREEMAP_FIRST_SYMBOL_LAYER_ID = 'road_one_way_arrow';

/** Custom 3D building extrusion layer matching map.js:3932-3970 (buildings appear at zoom >= 14). */
export const MAP_3D_BUILDINGS_LAYER_ID = 'custom-3d-buildings';
export const MAP_3D_BUILDINGS_MIN_ZOOM = 14;
export const MAP_3D_BUILDINGS_COLOR = '#B8C3D1';
export const MAP_3D_BUILDINGS_OPACITY = 0.85;

/** Default 3D camera framing matching map.js:3903-3905 & 4590 (pitch: 55, bearing: -20 -> 340° normalized for iOS/Android). */
export const MAP_3D_DEFAULT_PITCH = 55;
export const MAP_3D_DEFAULT_BEARING = 340;
export const MAP_3D_MIN_ZOOM = OSM_MIN_ZOOM;
export const MAP_3D_MAX_ZOOM = OSM_MAX_ZOOM;
export const MAP_3D_BACKGROUND_COLOR = '#DBEAFE';
/** Safety timeout (ms) before unlocking the 3D toggle if style load event is delayed on slow networks. */
export const MAP_3D_STYLE_LOAD_TIMEOUT_MS = 8000;

/** 3D 50m user range circle styling matching map.js:4176-4191. */
export const MAP_3D_USER_RANGE_FILL_COLOR = '#3B82F6';
export const MAP_3D_USER_RANGE_FILL_OPACITY = 0.08;
export const MAP_3D_USER_RANGE_LINE_COLOR = '#2563EB';
export const MAP_3D_USER_RANGE_LINE_OPACITY = 0.6;

/**
 * Current-location composite avatar marker & grounding constants matching
 * Web `html/script/map/map.js` (lines 1779-1806, 2150-2175, 4144-4148) and
 * `html/css/map/style.css` (lines 433-531).
 */
export const AVATAR_CANVAS_WIDTH = 864;
export const AVATAR_CANVAS_HEIGHT = 1152;
export const AVATAR_ICON_WIDTH = 64.5;
export const AVATAR_ICON_HEIGHT = 86;
/** Feet contact anchor inside the 64.5x86 avatar icon box (map.js:1783: [32, 81]). */
export const AVATAR_ICON_ANCHOR_X = 32;
export const AVATAR_ICON_ANCHOR_Y = 81;
/** Distance from bottom of the 64.5x86 avatar box to the feet contact point (86 - 81 = 5px, map.js:4147). */
export const AVATAR_FEET_BOTTOM_INSET_PX = AVATAR_ICON_HEIGHT - AVATAR_ICON_ANCHOR_Y;
/** Vertical transform-origin percentage matching `.user-avatar-scale` / `.user-avatar-tilt` / `.user-avatar-shadow` (style.css:450,457,470). */
export const AVATAR_GROUND_ORIGIN_Y_RATIO = 0.944;

/** Ground ellipse shadow dimensions matching `.user-avatar-shadow` (style.css:454-464). */
export const AVATAR_SHADOW_WIDTH = 38;
export const AVATAR_SHADOW_HEIGHT = 11;

/** Grounding perspective tilt matching `.user-avatar-tilt` (style.css:466-471). */
export const AVATAR_TILT_PERSPECTIVE = 480;
export const AVATAR_TILT_ROTATE_X_DEG = 14;

/** Zoom-scale transition duration matching `.user-avatar-scale` (style.css:451: 0.25s ease). */
export const AVATAR_ZOOM_TRANSITION_MS = 250;

/**
 * 4-direction facing sector centers (degrees clockwise from North) and hysteresis matching
 * `AVATAR_SECTOR_CENTERS` & `AVATAR_SECTOR_HYSTERESIS_DEG` (map.js:1787-1793, 2023-2038).
 */
export const AVATAR_SECTOR_CENTERS = {
  back: 0,
  right: 90,
  front: 180,
  left: 270,
} as const;
export const AVATAR_SECTOR_HALF_SPAN_DEG = 45;
export const AVATAR_SECTOR_HYSTERESIS_DEG = 10;

/** Heading low-pass vector smoothing & deadband matching `handleDeviceOrientation` (map.js:2158-2173). */
export const AVATAR_HEADING_SMOOTH_PREV_WEIGHT = 0.75;
export const AVATAR_HEADING_SMOOTH_NEXT_WEIGHT = 0.25;
export const AVATAR_HEADING_DEADBAND_DEG = 2;

/** Walk trigger distance & stop delay matching `map.js:1794-1795, 2009-2021, 2355-2360`. */
export const AVATAR_WALK_DISTANCE_M = 3;
export const AVATAR_WALK_STOP_DELAY_MS = 2500;

/** Walk bobbing keyframes matching `@keyframes avatar-walk-bob` & `@keyframes avatar-shadow-bob` (style.css:481-507). */
export const AVATAR_WALK_BOB_CYCLE_MS = 450;
export const AVATAR_WALK_BOB_TRANSLATE_Y = -3;
export const AVATAR_WALK_SHADOW_MIN_SCALE = 0.85;
export const AVATAR_WALK_SHADOW_MIN_OPACITY = 0.75;

/**
 * Route search & route line parity constants matching Web `html/script/map/map.js`:
 * - Free OpenStreetMap.de OSRM routing endpoints (`ROUTE_PROFILES`, lines 401-414)
 * - Route line casing & main stroke style (lines 661-664, 4244-4257)
 * - Auto-refresh on movement thresholds (line 852: 50m / 20s)
 * - Route fitBounds padding & 3D maxZoom (lines 817, 4299)
 */
export const OSRM_ROUTE_PROFILE_URLS = {
  foot: 'https://routing.openstreetmap.de/routed-foot/route/v1/driving',
  bike: 'https://routing.openstreetmap.de/routed-bike/route/v1/driving',
  car: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
} as const;

export const ROUTE_PROFILE_ORDER = ['foot', 'bike', 'car'] as const;

export const ROUTE_LINE_CASING_COLOR = '#FFFFFF';
export const ROUTE_LINE_CASING_WIDTH = 9;
export const ROUTE_LINE_CASING_OPACITY = 0.9;
export const ROUTE_LINE_MAIN_COLOR = '#2563EB';
export const ROUTE_LINE_MAIN_WIDTH = 5;
export const ROUTE_LINE_MAIN_OPACITY = 0.95;

export const ROUTE_REFRESH_MIN_DISTANCE_M = 50;
export const ROUTE_REFRESH_MIN_INTERVAL_MS = 20_000;

export const ROUTE_FIT_PADDING_2D = {
  top: 100,
  right: 40,
  bottom: 190,
  left: 40,
} as const;

export const ROUTE_FIT_PADDING_3D = {
  top: 100,
  right: 50,
  bottom: 190,
  left: 50,
} as const;

export const ROUTE_FIT_MAX_ZOOM_3D = 17;

/**
 * Minimal empty MapLibre style specification with OSM background color and OpenFreeMap glyphs.
 * Raster tiles are mounted via <RasterSource> + <Layer type="raster" /> inside <Map>.
 */
export const BASE_RASTER_MAP_STYLE: StyleSpecification = {
  version: 8,
  glyphs: MAP_GLYPHS_URL,
  sources: {},
  layers: [
    {
      id: 'map-background',
      type: 'background',
      paint: {
        'background-color': '#F2EFE9',
      },
    },
  ],
};

export type BaseStyleMode = 'raster-osm' | 'vector-custom';
// OM-3 (2026-12-22): Custom vector is the default for staging and production publishes in 2D and 3D.
// To roll back all clients to OSM raster, publish with EXPO_PUBLIC_BASE_STYLE_MODE=raster-osm.
// No app release or DB change is needed.
// Style load failures still fall back to raster in 2D and plain liberty in 3D.
export const BASE_STYLE_MODE: BaseStyleMode =
  process.env.EXPO_PUBLIC_BASE_STYLE_MODE === 'raster-osm' ? 'raster-osm' : 'vector-custom';
export const BUNDLED_CUSTOM_STYLE = liberty as unknown as StyleSpecification;
export const VECTOR_ATTRIBUTION = '© OpenMapTiles © OpenStreetMap contributors';

export async function resolveCustomStyle(): Promise<StyleSpecification> {
  const url = process.env.EXPO_PUBLIC_MAP_STYLE_URL;
  if (BASE_STYLE_MODE !== 'vector-custom' || !url) return BUNDLED_CUSTOM_STYLE;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (response.status !== 200) return BUNDLED_CUSTOM_STYLE;
    const style = await response.json();
    // Both maps share the style, including the source required by 3D buildings.
    if (
      style?.version !== 8 ||
      !Array.isArray(style.layers) ||
      !style.layers.length ||
      style.sources?.[OPENFREEMAP_VECTOR_SOURCE_ID]?.type !== 'vector'
    ) {
      return BUNDLED_CUSTOM_STYLE;
    }
    return style;
  } catch {
    return BUNDLED_CUSTOM_STYLE;
  } finally {
    clearTimeout(timeout);
  }
}

/** Main maps, bottom to top. Fog (OM-1c) and brightness (OM-1d) are empty slots. */
export const MAIN_MAP_SLOTS = [
  'base', 'fog', 'brightness', 'range', 'route', 'spots', 'avatar',
] as const;

/** OM-1b toggle group above the main stack when enabled. */
export const FOOTPRINT_TOGGLE_SLOTS = ['trajectory', 'single-point', 'visited-spots'] as const;

/** Independent footprints screen, bottom to top. */
export const FOOTPRINTS_SCREEN_SLOTS = ['base', 'fog', ...FOOTPRINT_TOGGLE_SLOTS] as const;
