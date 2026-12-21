import { Image } from 'expo-image';
import { memo, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { AvatarCompositeLayer } from '@/types/avatar';

interface LayerImageProps {
  uri: string;
  zIndex: number;
  tintColor?: string;
}

const LayerImage = memo(function LayerImage({ uri, zIndex, tintColor }: LayerImageProps) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return null;
  }

  return (
    <Image
      source={{ uri }}
      contentFit="contain"
      contentPosition="center"
      cachePolicy="memory-disk"
      transition={0}
      tintColor={tintColor}
      onError={() => setFailed(true)}
      style={[styles.layerImage, { zIndex }]}
      pointerEvents="none"
    />
  );
});

export interface AvatarCompositeViewProps {
  /**
   * Ordered bottom-to-top compositing layers (e.g. `base_front.png` -> `bottoms` -> `shoes`
   * -> `tops` -> `hair` -> `hat` -> `accessory`).
   */
  layers: readonly AvatarCompositeLayer[];
  /**
   * When true, renders the composite as a dark 35%-opacity silhouette matching Web CSS
   * `.avatar-card-img.is-locked-img { filter: brightness(0); opacity: 0.35; }`.
   */
  locked?: boolean;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Pixel-faithful layered avatar renderer using `expo-image`.
 * Every avatar base and part PNG shares the exact 864x1152 (3:4) canvas, so stacking
 * absolute-fill `contentFit="contain"` images inside the same frame aligns all slots
 * identically to Web `.avatar-layer-stack` / `.avatar-layer-img`.
 */
export const AvatarCompositeView = memo(function AvatarCompositeView({
  layers,
  locked = false,
  accessibilityLabel,
  style,
}: AvatarCompositeViewProps) {
  return (
    <View
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? 'image' : undefined}
      accessibilityLabel={accessibilityLabel}
      needsOffscreenAlphaCompositing={locked}
      shouldRasterizeIOS={locked}
      style={[styles.stack, locked && styles.lockedStack, style]}
    >
      {layers.map((layer, index) => (
        <LayerImage
          key={`${layer.key}:${layer.uri}`}
          uri={layer.uri}
          zIndex={index}
          tintColor={locked ? '#000000' : undefined}
        />
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  stack: {
    position: 'relative',
    width: '100%',
    height: '100%',
  },
  lockedStack: {
    opacity: 0.35,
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
