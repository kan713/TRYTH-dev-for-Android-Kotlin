// Stub for bundle-replacement APKs (Drive APK has no AdMob native module).
// src/lib/ads.ts already probes TurboModuleRegistry and never requires this
// package when the native module is absent; this stub only lets Metro
// resolve the require() at bundle time. Only used with MR_STUB_NATIVE=1.
module.exports = {
  default: () => ({ initialize: async () => [] }),
  BannerAd: () => null,
  BannerAdSize: { ANCHORED_ADAPTIVE_BANNER: 'ANCHORED_ADAPTIVE_BANNER' },
  TestIds: { BANNER: 'test-banner' },
};
