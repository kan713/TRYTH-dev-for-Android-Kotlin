import { Platform, TurboModuleRegistry } from 'react-native';
import type { TurboModule } from 'react-native';

// Google TEST banner unit IDs. After AdMob registration, replace these here
// with production unit IDs from the AdMob console. The separate TEST app IDs
// live in the react-native-google-mobile-ads plugin entry in app.json.
export const BANNER_AD_UNIT_ID =
  Platform.OS === 'ios'
    ? 'ca-app-pub-3940256099942544/2934735716'
    : 'ca-app-pub-3940256099942544/6300978111';

type GoogleMobileAds = typeof import('react-native-google-mobile-ads');

let cachedSdk: GoogleMobileAds | null | undefined;

/**
 * Loads the AdMob SDK only when its native module is linked into the
 * running binary, and returns null otherwise.
 *
 * Binaries built before the AdMob SDK was added (e.g. Build 7 / 2.0.0)
 * can receive this JS through OTA updates while having no native module.
 * The SDK package calls TurboModuleRegistry.getEnforcing() while it is
 * being evaluated, so require()-ing it on such a binary breaks startup.
 * To stay completely inert there, probe with the non-enforcing
 * TurboModuleRegistry.get() first and require() the package only when
 * the native module is actually present. Any failure also resolves to
 * null, which AdBanner treats as "ads unavailable" and renders nothing
 * (the same end state as a failed ad load: no strip, no reserved space).
 */
export function loadGoogleMobileAds(): GoogleMobileAds | null {
  if (cachedSdk !== undefined) {
    return cachedSdk;
  }
  cachedSdk = null;
  if (Platform.OS === 'web') {
    return null;
  }
  try {
    if (!TurboModuleRegistry.get<TurboModule>('RNGoogleMobileAdsModule')) {
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- upstream develop code; intentional (see V272_README.md)
    cachedSdk = require('react-native-google-mobile-ads') as GoogleMobileAds;
  } catch {
    cachedSdk = null;
  }
  return cachedSdk;
}
