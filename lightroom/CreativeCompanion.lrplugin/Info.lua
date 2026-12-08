--[[
Creative Companion for Lightroom Classic.

Records an editing session only after "Start session", and sends the
companion what the photographer did (ratings, picks, labels, keywords,
captions, a short edit summary, time per photo) and small JPEG copies of
picks and 4-star photos. Never RAW files; location data is removed from
the copies. See https://creative-companion.app/privacy
]]

return {
  LrSdkVersion = 10.0,
  LrSdkMinimumVersion = 10.0,
  LrToolkitIdentifier = "app.creative-companion.lightroom",
  LrPluginName = "Creative Companion",
  LrPluginInfoUrl = "https://creative-companion.app/privacy",
  LrPluginInfoProvider = "PluginInfo.lua",
  LrExportMenuItems = {
    { title = "Sign in…", file = "SignIn.lua" },
    { title = "Start session…", file = "StartSession.lua" },
    { title = "Stop session", file = "StopSession.lua" },
    { title = "Sign out", file = "SignOut.lua" },
  },
  LrLibraryMenuItems = {
    { title = "Start Creative Companion session…", file = "StartSession.lua" },
    { title = "Stop Creative Companion session", file = "StopSession.lua" },
  },
  VERSION = { major = 1, minor = 1, revision = 0, build = 1 },
}
