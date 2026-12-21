// Stub for bundle-replacement APKs (Drive APK has no expo-sensors native
// module): pedometer reports unavailable, step counts stay at zero.
// Only used with MR_STUB_NATIVE=1.
const denied = { granted: false, status: 'denied', canAskAgain: false, expires: 'never' };

const Pedometer = {
  async isAvailableAsync() {
    return false;
  },
  async getPermissionsAsync() {
    return denied;
  },
  async requestPermissionsAsync() {
    return denied;
  },
  async getStepCountAsync() {
    return { steps: 0 };
  },
  watchStepCount() {
    return { remove() {} };
  },
};

module.exports = { Pedometer };
