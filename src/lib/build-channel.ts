import * as Updates from 'expo-updates';

/**
 * The EAS Update channel name assigned to App Store / Google Play store builds.
 * Matches the `production` build profile channel in `eas.json`.
 */
export const STORE_BUILD_CHANNEL = 'production';

/**
 * Returns the `expo-updates` channel of the installed native build, or `null`
 * in development / Expo Go / web / unconfigured environments.
 */
export function getBuildChannel(): string | null {
  const channel = Updates.channel;
  return typeof channel === 'string' && channel.length > 0 ? channel : null;
}

/**
 * Returns `true` when the running app is a store build, defined as the
 * installed native build having `expo-updates` channel `'production'`.
 *
 * Returns `false` for preview/staging channel builds and local development
 * builds (where `Updates.channel` is `'staging'`, `null`, or empty), so
 * admin/internal entry points remain available outside store builds.
 */
export function isStoreBuild(): boolean {
  return getBuildChannel() === STORE_BUILD_CHANNEL;
}
