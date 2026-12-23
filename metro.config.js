const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Bundle-replacement APKs (Drive APK base) lack several native modules
// added in newer develop (expo-video / expo-audio / expo-sqlite /
// expo-task-manager / expo-sensors / expo-linear-gradient /
// expo-notifications / react-native-google-mobile-ads), so alias them
// to stubs only when explicitly requested. Normal Gradle/EAS builds are
// unaffected. See V271_README.md for the stub list and behavior.
if (
  process.env.MR_STUB_NATIVE === '1' ||
  process.env.MR_STUB_EXPO_VIDEO === '1' ||
  process.env.MR_STUB_ADMOB === '1'
) {
  const allStubs = {
    'expo-video': 'stubs/expo-video.js',
    'expo-audio': 'stubs/expo-audio.js',
    'expo-sqlite': 'stubs/expo-sqlite.js',
    'expo-task-manager': 'stubs/expo-task-manager.js',
    'expo-sensors': 'stubs/expo-sensors.js',
    'expo-linear-gradient': 'stubs/expo-linear-gradient.js',
    'expo-notifications': 'stubs/expo-notifications.js',
    'react-native-google-mobile-ads': 'stubs/react-native-google-mobile-ads.js',
  };
  // EAS APK base (v2.7.3) ships the expo native modules, so only
  // AdMob (absent from that APK) needs stubbing there.
  const stubs =
    process.env.MR_STUB_ADMOB === '1' && process.env.MR_STUB_NATIVE !== '1'
      ? { 'react-native-google-mobile-ads': allStubs['react-native-google-mobile-ads'] }
      : allStubs;
  const originalResolveRequest = config.resolver.resolveRequest;
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (Object.prototype.hasOwnProperty.call(stubs, moduleName)) {
      return { type: 'sourceFile', filePath: path.resolve(__dirname, stubs[moduleName]) };
    }
    if (originalResolveRequest) {
      return originalResolveRequest(context, moduleName, platform);
    }
    return context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = config;
