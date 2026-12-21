// Stub for bundle-replacement APKs (Drive APK has no expo-linear-gradient
// native module): renders a plain View with the first gradient color.
// Only used with MR_STUB_NATIVE=1.
const React = require('react');
const { View } = require('react-native');

function LinearGradient(props) {
  const { colors, style, children, ...rest } = props;
  const backgroundColor = Array.isArray(colors) && colors.length > 0 ? colors[0] : undefined;
  return React.createElement(View, { ...rest, style: [{ backgroundColor }, style] }, children);
}

module.exports = { LinearGradient };
