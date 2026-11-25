--[[ File > Plug-in Extras > Sign out: ends this login on the server and forgets it here. ]]

local LrDialogs = import "LrDialogs"
local LrHttp = import "LrHttp"
local LrTasks = import "LrTasks"

local Json = require "Json"
local Settings = require "Settings"

LrTasks.startAsyncTask(function()
  local prefs = Settings.prefs()
  prefs.running = false
  local login = Settings.loadLogin()
  if login and login.accessToken then
    pcall(function()
      LrHttp.post(Settings.site() .. "/api/plugin/sign-out", Json.encode({ refreshToken = login.refreshToken }), {
        { field = "Content-Type", value = "application/json" },
        { field = "Authorization", value = "Bearer " .. login.accessToken },
      }, "POST", 15)
    end)
  end
  Settings.forgetLogin()
  LrDialogs.message("Signed out", "Creative Companion is no longer connected in this Lightroom.", "info")
end)
