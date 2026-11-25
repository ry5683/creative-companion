--[[ Stops the running session. The loop sends its last update, then ends the session on the companion. ]]

local LrDialogs = import "LrDialogs"

local Settings = require "Settings"

local prefs = Settings.prefs()
if prefs.running then
  prefs.running = false
  LrDialogs.showBezel("Creative Companion: stopping the session…")
else
  LrDialogs.message("No session running", "Choose Start session to record one.", "info")
end
