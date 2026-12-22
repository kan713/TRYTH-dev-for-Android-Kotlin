const fs = require('fs');
const path = require('path');

const VERSION_PATTERN = /^\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

/**
 * Read the Web version string from html/version.json.
 * Returns undefined if the file is missing, unreadable, or invalid so Expo/EAS
 * commands safely fall back to the static version in app.json.
 *
 * @param {string} versionFilePath
 * @returns {string | undefined}
 */
function readWebVersion(versionFilePath) {
  try {
    const raw = fs.readFileSync(versionFilePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && typeof parsed.version === 'string') {
      const trimmed = parsed.version.trim();
      if (trimmed.length > 0 && VERSION_PATTERN.test(trimmed)) {
        return trimmed;
      }
    }
  } catch {
    // Missing or unreadable html/version.json (e.g. standalone app/ checkout):
    // fall back to the static version in app.json without throwing.
  }
  return undefined;
}

/**
 * @param {import('expo/config').ConfigContext} context
 * @returns {import('expo/config').ExpoConfig}
 */
function compareVersions(a, b) {
  const pa = String(a).split(/[-+]/)[0].split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(/[-+]/)[0].split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

module.exports = ({ config }) => {
  const versionFilePath = path.resolve(__dirname, '..', 'html', 'version.json');
  const linkedVersion = readWebVersion(versionFilePath);
  // v2.5.0: never let the Web version (html/version.json, currently 2.0.0)
  // downgrade the app version declared in app.json.
  const version =
    linkedVersion && compareVersions(linkedVersion, config.version) > 0
      ? linkedVersion
      : config.version;

  // Store builds (App Store / Google Play / TestFlight external) must never
  // download code after review (App Store Guideline 2.5.2), and the operating
  // policy is "no silent updates; app updates ship through the weekly store
  // release". The EAS `production` profile therefore sets
  // KANKORE_DISABLE_UPDATES=1, which resolves `updates.enabled` to false:
  // the expo-updates config plugin then writes EXUpdatesEnabled=false into
  // Expo.plist (and ENABLED=false into AndroidManifest.xml), so the binary
  // only ever runs the JS bundle embedded at build time.
  // The update URL is intentionally kept so the rest of the updates
  // configuration (including the build channel that `isStoreBuild()` relies
  // on) is embedded exactly as in existing builds; with enabled=false the
  // native module never fetches anything.
  // Staging (preview) and development builds leave the variable unset and
  // keep OTA enabled.
  const updatesDisabled = process.env.KANKORE_DISABLE_UPDATES === '1';
  const updates = updatesDisabled
    ? { ...config.updates, enabled: false }
    : config.updates;

  return {
    ...config,
    version,
    updates,
  };
};
