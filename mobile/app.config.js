// app.json holds the settings. A test build may also talk to a computer on the
// same Wi-Fi without HTTPS; builds for the stores may not. Android installs a new
// version over an old one only if its number is higher, so GitHub's builds count up.
module.exports = ({ config }) => {
  const build = Number(process.env.EXPO_PUBLIC_BUILD) || 0;
  const app = build ? { ...config, android: { ...config.android, versionCode: build } } : config;
  return process.env.CHALAK_TEST_BUILD
    ? { ...app, plugins: [...app.plugins, ['expo-build-properties', { android: { usesCleartextTraffic: true } }]] }
    : app;
};
