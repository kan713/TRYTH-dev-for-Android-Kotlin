import { Marker } from '@maplibre/maplibre-react-native';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { memo, type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import {
  AVATAR_FEET_BOTTOM_INSET_PX,
  AVATAR_GROUND_ORIGIN_Y_RATIO,
  AVATAR_ICON_HEIGHT,
  AVATAR_ICON_WIDTH,
  AVATAR_SHADOW_HEIGHT,
  AVATAR_SHADOW_WIDTH,
  AVATAR_TILT_PERSPECTIVE,
  AVATAR_TILT_ROTATE_X_DEG,
  AVATAR_WALK_BOB_CYCLE_MS,
  AVATAR_WALK_BOB_TRANSLATE_Y,
  AVATAR_WALK_SHADOW_MIN_OPACITY,
  AVATAR_WALK_SHADOW_MIN_SCALE,
  AVATAR_ZOOM_TRANSITION_MS,
} from '@/constants/map';
import { useAvatarState } from '@/hooks/use-avatar';
import { useAvatarMotion } from '@/hooks/use-avatar-motion';
import {
  avatarScaleForZoom,
  normalizeHeadingDeg,
  collectUniqueAvatarLayerUris,
  resolveDirectionLayerUris,
} from '@/lib/avatar-marker';
import { useAuthStore } from '@/stores/auth-store';
import type { Coordinates, MapRenderMode } from '@/types/map';

/**
 * Transparent outer padding around the 64.5x86 avatar icon box so zoom scaling up to 1.16x,
 * walk bobbing (-3px), perspective tilt, and the 38x11 ellipse ground shadow never clip
 * against native Marker bounds on Android or iOS.
 */
const MARKER_PAD_X = 8;
const MARKER_PAD_TOP = 18;
const MARKER_PAD_BOTTOM = 6;

const MARKER_BOX_WIDTH = AVATAR_ICON_WIDTH + MARKER_PAD_X * 2;
const MARKER_BOX_HEIGHT = AVATAR_ICON_HEIGHT + MARKER_PAD_TOP + MARKER_PAD_BOTTOM;

/**
 * Feet anchor Y offset from the outer container's bottom edge:
 * 5px (86 - 81 from Web `AVATAR_ICON_ANCHOR = [32, 81]` / 3D `offset: [0, 5]`) + 6px bottom pad = 11px.
 * With `anchor="bottom"` and `offset={[0, 11]}`, the feet contact point (50%, 94.4% of the 64.5x86 icon)
 * lands directly on `lngLat`.
 */
const MARKER_FEET_OFFSET: [number, number] = [0, AVATAR_FEET_BOTTOM_INSET_PX + MARKER_PAD_BOTTOM];

/**
 * Offset from the 64.5x86 frame center (43px) down to the feet pivot (94.4% = 81.184px),
 * used to anchor zoom scaling cleanly at the feet contact point across iOS, Android, and Web.
 */
const AVATAR_PIVOT_DY = AVATAR_ICON_HEIGHT * AVATAR_GROUND_ORIGIN_Y_RATIO - AVATAR_ICON_HEIGHT / 2;

/**
 * True-ellipse ground shadow rendered as concentric circles inside a 38x38 box squashed by
 * `scaleY = 11 / 38` (RN `borderRadius` on non-square boxes clamps to a stadium/pill rather than an ellipse).
 * Center sits at `(32.25, 81.184)` = `(50%, 94.4%)` matching Web `.user-avatar-shadow` (style.css:454-464).
 */
const SHADOW_ASPECT_Y = AVATAR_SHADOW_HEIGHT / AVATAR_SHADOW_WIDTH;
const SHADOW_LEFT = AVATAR_ICON_WIDTH / 2 - AVATAR_SHADOW_WIDTH / 2;
const SHADOW_TOP = AVATAR_ICON_HEIGHT * AVATAR_GROUND_ORIGIN_Y_RATIO - AVATAR_SHADOW_WIDTH / 2;

const WALK_BOB_HALF_CYCLE_MS = AVATAR_WALK_BOB_CYCLE_MS / 2;
const WALK_SHADOW_SCALE_DELTA = 1 - AVATAR_WALK_SHADOW_MIN_SCALE;
const WALK_SHADOW_OPACITY_DELTA = 1 - AVATAR_WALK_SHADOW_MIN_OPACITY;

interface MarkerLayerImageProps {
  uri: string;
  zIndex: number;
  isBase: boolean;
  onBaseError: (uri: string) => void;
}

const MarkerLayerImage = memo(function MarkerLayerImage({
  uri,
  zIndex,
  isBase,
  onBaseError,
}: MarkerLayerImageProps) {
  const [failedUri, setFailedUri] = useState<string | null>(null);

  if (failedUri === uri) {
    return null;
  }

  return (
    <Image
      source={{ uri }}
      contentFit="contain"
      contentPosition="center"
      cachePolicy="memory-disk"
      transition={0}
      onError={() => {
        if (isBase) {
          onBaseError(uri);
        } else {
          setFailedUri(uri);
        }
      }}
      style={[styles.layerImage, { zIndex }]}
      pointerEvents="none"
    />
  );
});

export interface UserAvatarMarkerHandle {
  /** Updates zoom-linked avatar scaling on the Reanimated UI thread without re-rendering the map. */
  setZoom: (zoom: number) => void;
  setCameraBearing: (bearingDeg: number) => void;
}

export interface UserAvatarMarkerProps {
  ref?: Ref<UserAvatarMarkerHandle>;
  /** Marker ID prefix (`'user-location'` for 2D, `'user-location-3d'` for 3D). */
  idPrefix: string;
  userLocation: Coordinates;
  /** Optional GPS movement course (`location.coords.heading`) used when compass is unavailable. */
  movementCourseDeg?: number | null;
  /** Map zoom level at the moment the marker mounts (subsequent changes arrive via `ref.setZoom`). */
  initialZoom: number;
  initialCameraBearingDeg?: number;
  mode: MapRenderMode;
}

/**
 * Grounded composite current-location avatar marker shared by both 2D (`Map2DView`) and
 * 3D (`Map3DView`), reproducing Web `html/script/map/map.js` (lines 1779-2176, 4066-4155)
 * and `html/css/map/style.css` (lines 433-531):
 * - Reuses shared TanStack Query `['avatar', 'state']` (no duplicate fetching)
 * - Stacks the 4-direction layers in exact server order (`base_<dir>` -> bottoms -> shoes -> tops -> hair -> hat -> accessory)
 * - Feet-anchored placement (`64.5x86`, feet at `[32, 81]` / `94.4%` via `anchor="bottom"` + offset)
 * - Soft concentric elliptical ground shadow under feet (`38x11`)
 * - Zoom-linked scaling (`0.55`–`1.16`) animated smoothly on the Reanimated UI thread
 * - Grounding perspective tilt (`perspective(480) rotateX(14deg)` around `50% 94.4%`) in 2D and pitched 3D
 * - 4-direction facing relative to camera bearing from compass / movement course with 10° hysteresis & 450ms walk bobbing on Reanimated UI thread
 * - Graceful fallback to the simple blue-dot marker when avatar state is loading, guest, errored, or base image fails
 */
export const UserAvatarMarker = memo(function UserAvatarMarker({
  ref,
  idPrefix,
  userLocation,
  movementCourseDeg = null,
  initialZoom,
  initialCameraBearingDeg = 0,
  mode,
}: UserAvatarMarkerProps) {
  const authStatus = useAuthStore((state) => state.status);
  const { data: avatarState, isError: isAvatarError } = useAvatarState(authStatus === 'signedIn');

  const [isScreenFocused, setIsScreenFocused] = useState<boolean>(true);
  const [failedBaseUri, setFailedBaseUri] = useState<string | null>(null);

  const initialScale = avatarScaleForZoom(initialZoom);
  const zoomScaleSV = useSharedValue<number>(initialScale);
  const lastZoomScaleRef = useRef<number>(initialScale);

  useFocusEffect(
    useCallback(() => {
      setIsScreenFocused(true);
      return () => {
        setIsScreenFocused(false);
      };
    }, [])
  );

  const hasValidAvatarState = Boolean(avatarState && avatarState.loggedIn && !isAvatarError);

  // Prefetch all 4 direction layer URIs once avatar state changes so sector turns do not flicker.
  const prefetchSignature = useMemo(() => {
    if (!hasValidAvatarState || !avatarState) {
      return '';
    }
    return collectUniqueAvatarLayerUris(avatarState.layers).join('\n');
  }, [avatarState, hasValidAvatarState]);

  useEffect(() => {
    if (!prefetchSignature) return;
    const uris = prefetchSignature.split('\n').filter(Boolean);
    if (uris.length > 0) {
      void Image.prefetch(uris, 'memory-disk').catch(() => {
        // Non-fatal: individual expo-image layers still load on demand.
      });
    }
  }, [prefetchSignature]);

  const cameraBearingRef = useRef<number>(normalizeHeadingDeg(initialCameraBearingDeg));
  const { direction, isWalking, notifyCameraBearingChanged } = useAvatarMotion({
    cameraBearingDegRef: cameraBearingRef,
    userLocation,
    movementCourseDeg,
    active: isScreenFocused && hasValidAvatarState,
  });

  useImperativeHandle(
    ref,
    () => ({
      setCameraBearing: (bearingDeg: number) => {
        if (!Number.isFinite(bearingDeg)) return;
        const normalized = normalizeHeadingDeg(bearingDeg);
        if (normalized === cameraBearingRef.current) return;
        cameraBearingRef.current = normalized;
        notifyCameraBearingChanged();
      },
      setZoom: (zoom: number) => {
        const nextScale = avatarScaleForZoom(zoom);
        if (lastZoomScaleRef.current === nextScale) {
          return;
        }
        lastZoomScaleRef.current = nextScale;
        zoomScaleSV.set(
          withTiming(nextScale, {
            duration: AVATAR_ZOOM_TRANSITION_MS,
            easing: Easing.inOut(Easing.ease),
          })
        );
      },
    }),
    [notifyCameraBearingChanged, zoomScaleSV]
  );

  const directionLayers = useMemo(() => {
    if (!hasValidAvatarState || !avatarState) {
      return [];
    }
    return resolveDirectionLayerUris(avatarState.layers, direction);
  }, [avatarState, direction, hasValidAvatarState]);

  const activeBaseUri = directionLayers[0]?.uri ?? null;
  const isBaseFailed = activeBaseUri !== null && failedBaseUri === activeBaseUri;
  const showCompositeAvatar = hasValidAvatarState && directionLayers.length > 0 && !isBaseFailed;

  const handleBaseError = useCallback((uri: string) => {
    setFailedBaseUri(uri);
  }, []);

  // Reanimated UI-thread walk bobbing (0 = ground contact, 1 = peak of 450ms ease-in-out cycle).
  const walkPhase = useSharedValue(0);

  useEffect(() => {
    if (showCompositeAvatar && isWalking) {
      walkPhase.set(
        withRepeat(
          withTiming(1, {
            duration: WALK_BOB_HALF_CYCLE_MS,
            easing: Easing.inOut(Easing.ease),
          }),
          -1,
          true
        )
      );
      return;
    }

    cancelAnimation(walkPhase);
    walkPhase.set(
      withTiming(0, {
        duration: 120,
        easing: Easing.out(Easing.ease),
      })
    );
  }, [isWalking, showCompositeAvatar, walkPhase]);

  const zoomScaleAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: AVATAR_PIVOT_DY },
      { scale: zoomScaleSV.get() },
      { translateY: -AVATAR_PIVOT_DY },
    ],
  }));

  const shadowAnimatedStyle = useAnimatedStyle(() => {
    const phase = walkPhase.get();
    const s = 1 - WALK_SHADOW_SCALE_DELTA * phase;
    return {
      opacity: 1 - WALK_SHADOW_OPACITY_DELTA * phase,
      transform: [{ scaleX: s }, { scaleY: SHADOW_ASPECT_Y * s }],
    };
  });

  const walkBobAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: AVATAR_WALK_BOB_TRANSLATE_Y * walkPhase.get() }],
  }));

  if (!showCompositeAvatar) {
    return (
      <Marker
        key={`${idPrefix}-dot`}
        id={`${idPrefix}-dot`}
        lngLat={[userLocation.lng, userLocation.lat]}
        anchor="center"
      >
        <View style={styles.userLocationOuter} pointerEvents="none">
          <View style={styles.userLocationInner} />
        </View>
      </Marker>
    );
  }

  return (
    <Marker
      key={`${idPrefix}-avatar-${mode}`}
      id={`${idPrefix}-avatar-${mode}`}
      lngLat={[userLocation.lng, userLocation.lat]}
      anchor="bottom"
      offset={MARKER_FEET_OFFSET}
    >
      <View style={styles.markerOuterBox} pointerEvents="none" collapsable={false}>
        <View style={styles.avatarFrame} pointerEvents="none">
          <Animated.View style={[styles.zoomScaleLayer, zoomScaleAnimatedStyle]} pointerEvents="none">
            {/* Soft elliptical ground shadow centered at (50%, 94.4%) matching .user-avatar-shadow */}
            <Animated.View style={[styles.shadowAnchor, shadowAnimatedStyle]} pointerEvents="none">
              <View style={styles.shadowRingOuter} />
              <View style={styles.shadowRingMid} />
              <View style={styles.shadowRingInner} />
              <View style={styles.shadowRingCore} />
            </Animated.View>

            {/* Perspective grounding tilt matching .user-avatar-tilt (perspective 480, rotateX 14deg) */}
            <View style={styles.tiltLayer} pointerEvents="none">
              <Animated.View style={[styles.walkBobLayer, walkBobAnimatedStyle]} pointerEvents="none">
                {directionLayers.map((layer, index) => (
                  <MarkerLayerImage
                    key={`${layer.key}:${layer.uri}`}
                    uri={layer.uri}
                    zIndex={index}
                    isBase={index === 0}
                    onBaseError={handleBaseError}
                  />
                ))}
              </Animated.View>
            </View>
          </Animated.View>
        </View>
      </View>
    </Marker>
  );
});

const styles = StyleSheet.create({
  // Fallback simple blue-dot marker (identical to slice 1b / 3a & Web .user-location-dot)
  userLocationOuter: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(37, 99, 235, 0.24)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  userLocationInner: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#2563EB',
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
  },
  // Grounded composite avatar marker
  markerOuterBox: {
    width: MARKER_BOX_WIDTH,
    height: MARKER_BOX_HEIGHT,
    position: 'relative',
    backgroundColor: 'transparent',
    overflow: 'visible',
  },
  avatarFrame: {
    position: 'absolute',
    left: MARKER_PAD_X,
    top: MARKER_PAD_TOP,
    width: AVATAR_ICON_WIDTH,
    height: AVATAR_ICON_HEIGHT,
    overflow: 'visible',
  },
  zoomScaleLayer: {
    width: AVATAR_ICON_WIDTH,
    height: AVATAR_ICON_HEIGHT,
    position: 'relative',
    overflow: 'visible',
  },
  shadowAnchor: {
    position: 'absolute',
    left: SHADOW_LEFT,
    top: SHADOW_TOP,
    width: AVATAR_SHADOW_WIDTH,
    height: AVATAR_SHADOW_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 0,
  },
  shadowRingOuter: {
    position: 'absolute',
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(15, 23, 42, 0.07)',
  },
  shadowRingMid: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(15, 23, 42, 0.09)',
  },
  shadowRingInner: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(15, 23, 42, 0.12)',
  },
  shadowRingCore: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(15, 23, 42, 0.16)',
  },
  tiltLayer: {
    width: AVATAR_ICON_WIDTH,
    height: AVATAR_ICON_HEIGHT,
    transformOrigin: ['50%', '94.4%', 0],
    transform: [
      { perspective: AVATAR_TILT_PERSPECTIVE },
      { rotateX: `${AVATAR_TILT_ROTATE_X_DEG}deg` },
    ],
    zIndex: 1,
    overflow: 'visible',
  },
  walkBobLayer: {
    width: AVATAR_ICON_WIDTH,
    height: AVATAR_ICON_HEIGHT,
    position: 'relative',
  },
  layerImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
});
