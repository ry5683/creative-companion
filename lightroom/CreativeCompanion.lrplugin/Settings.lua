--[[ Where the companion is, and the login kept in Lightroom's password store. ]]

local LrPrefs = import "LrPrefs"
local LrPasswords = import "LrPasswords"

local Json = require "Json"

local Settings = {}

local DEFAULT_SITE = "https://creative-companion.app"
local LOGIN_KEY = "creative-companion-login"

function Settings.prefs()
  return LrPrefs.prefsForPlugin()
end

--- The companion's address, without a trailing slash.
function Settings.site()
  local site = Settings.prefs().site
  if type(site) ~= "string" or site == "" then site = DEFAULT_SITE end
  return (site:gsub("/+$", ""))
end

function Settings.loadLogin()
  local stored = LrPasswords.retrieve(LOGIN_KEY)
  if not stored or stored == "" then return nil end
  return Json.decode(stored)
end

function Settings.saveLogin(login)
  LrPasswords.store(LOGIN_KEY, Json.encode(login))
end

function Settings.forgetLogin()
  LrPasswords.store(LOGIN_KEY, "")
end

return Settings
