// Stub for bundle-replacement APKs (Drive APK has no expo-task-manager
// native module): background location tasks never run.
// Only used with MR_STUB_NATIVE=1.
const defined = new Set();

function isTaskDefined(name) {
  return defined.has(name);
}

function defineTask(name) {
  defined.add(name);
}

module.exports = { isTaskDefined, defineTask };
