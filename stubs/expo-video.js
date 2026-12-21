// Stub for bundle-replacement APKs built on the Drive APK, which has no
// expo-video native module. The player reports status "error" immediately,
// so GachaVideoModal finishes at once and the gacha result is shown directly
// (no presentation video). Only used when MR_STUB_EXPO_VIDEO=1 (see
// metro.config.js); normal Gradle/EAS builds use the real expo-video.
const React = require('react');
const { View } = require('react-native');

function createStubPlayer() {
  return {
    status: 'error',
    playing: false,
    loop: false,
    muted: false,
    audioMixingMode: 'auto',
    allowsExternalPlayback: false,
    staysActiveInBackground: false,
    showNowPlayingNotification: false,
    play() {},
    pause() {},
    addListener() {
      return { remove() {} };
    },
  };
}

function useVideoPlayer() {
  return React.useMemo(() => createStubPlayer(), []);
}

function VideoView(props) {
  return React.createElement(View, { style: props.style });
}

module.exports = { useVideoPlayer, VideoView };
