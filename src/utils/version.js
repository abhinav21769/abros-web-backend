const { version } = require("../../package.json");

// Render sets RENDER_GIT_COMMIT on every deploy, so the commit always says
// exactly what is running even when nobody bumped the package version.
const getVersionInfo = () => ({
  version,
  commit: (process.env.RENDER_GIT_COMMIT || "").slice(0, 7) || "local",
});

module.exports = { getVersionInfo };
