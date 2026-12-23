// app.json holds the settings. A test build may also talk to a computer on the
// same Wi-Fi without HTTPS; builds for the stores may not.
module.exports = ({ config }) =>
  process.env.CHALAK_TEST_BUILD
    ? { ...config, plugins: [...config.plugins, ['expo-build-properties', { android: { usesCleartextTraffic: true } }]] }
    : config;
