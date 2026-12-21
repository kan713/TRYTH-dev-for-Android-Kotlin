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

  return {
    ...config,
    version,
  };
};
