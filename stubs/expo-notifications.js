// Stub for bundle-replacement APKs (Drive APK has no expo-notifications
// native module): push registration reports denied/unavailable and no
// notification listeners fire. In-app announcements still work via API.
// Only used with MR_STUB_NATIVE=1.
const denied = { granted: false, status: 'denied', canAskAgain: false, expires: 'never' };

module.exports = {
  AndroidImportance: { MIN: 1, LOW: 2, DEFAULT: 3, HIGH: 4, MAX: 5 },
  async getExpoPushTokenAsync() {
    throw new Error('expo-notifications unavailable in this binary');
  },
  async getPermissionsAsync() {
    return denied;
  },
  async requestPermissionsAsync() {
    return denied;
  },
  async setNotificationChannelAsync() {
    return null;
  },
  setNotificationHandler() {},
  addNotificationResponseReceivedListener() {
    return { remove() {} };
  },
  addNotificationReceivedListener() {
    return { remove() {} };
  },
};
