import { useEffect, useState } from 'react';
import { Platform, StyleSheet, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';
import { BANNER_AD_UNIT_ID, loadGoogleMobileAds } from '@/lib/ads';

type GoogleMobileAds = NonNullable<ReturnType<typeof loadGoogleMobileAds>>;

let initialization: Promise<unknown> | undefined;
const requestOptions = { requestNonPersonalizedAdsOnly: true };

export function AdBanner() {
  if (Platform.OS === 'web') return null;
  // On binaries without the AdMob native module (e.g. Build 7 receiving
  // this JS via OTA), loadGoogleMobileAds() returns null and the banner
  // renders nothing instead of touching the SDK and crashing at startup.
  const ads = loadGoogleMobileAds();
  if (!ads) return null;
  return <NativeAdBanner ads={ads} />;
}

function NativeAdBanner({ ads }: { ads: GoogleMobileAds }) {
  const { default: mobileAds, BannerAd, BannerAdSize } = ads;
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme === 'dark' ? 'dark' : 'light'];
  const { bottom } = useSafeAreaInsets();
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    initialization ??= Promise.resolve().then(() => mobileAds().initialize());
    initialization.then(
      () => {
        if (active) setReady(true);
      },
      (error) => console.warn('AdMob initialization failed', error),
    );
    return () => {
      active = false;
    };
  }, [mobileAds]);

  if (!ready) return null;

  // Keep the native ad mounted to receive load events without reserving space.
  return (
    <View
      style={[
        styles.strip,
        loaded ? { backgroundColor: colors.background, paddingBottom: bottom } : styles.hidden,
      ]}>
      <BannerAd
        unitId={BANNER_AD_UNIT_ID}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        requestOptions={requestOptions}
        onAdLoaded={() => setLoaded(true)}
        onAdFailedToLoad={() => setLoaded(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { alignItems: 'center' },
  hidden: { height: 0, overflow: 'hidden' },
});
