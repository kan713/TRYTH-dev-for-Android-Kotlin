// Stub for bundle-replacement APKs (Drive APK has no expo-audio native
// module): sound effects are silent. Only used with MR_STUB_NATIVE=1.
function createAudioPlayer() {
  return {
    loop: false,
    volume: 1,
    playing: false,
    currentStatus: { error: null, isLoaded: true },
    play() {},
    pause() {},
    setPlaybackRate() {},
    seekTo() {
      return Promise.resolve();
    },
    addListener() {
      return { remove() {} };
    },
  };
}

function setAudioModeAsync() {
  return Promise.resolve();
}

module.exports = { createAudioPlayer, setAudioModeAsync };
