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

--- The saved login, if it was issued by the address in the settings now.
-- A login is only ever sent back to the address that issued it: if the
-- address is changed (by mistake, or because someone talked the
-- photographer into it), the saved login is not handed to the new address,
-- and the photographer signs in there afresh. Logins saved before this
-- check carry no address and belong to the default site.
function Settings.loadLogin()
  local stored = LrPasswords.retrieve(LOGIN_KEY)
  if not stored or stored == "" then return nil end
  local login = Json.decode(stored)
  if type(login) ~= "table" then return nil end
  local issued = (type(login.site) == "string" and login.site ~= "") and login.site or DEFAULT_SITE
  if (issued:gsub("/+$", "")) ~= Settings.site() then return nil end
  return login
end

--- Keeps the login in Lightroom's password store, noting which address it came from.
function Settings.saveLogin(login)
  login.site = Settings.site()
  LrPasswords.store(LOGIN_KEY, Json.encode(login))
end

function Settings.forgetLogin()
  LrPasswords.store(LOGIN_KEY, "")
end

return Settings
