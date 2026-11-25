--[[ File > Plug-in Extras > Sign in: the same emailed code as the website, entered here. ]]

local LrBinding = import "LrBinding"
local LrDialogs = import "LrDialogs"
local LrFunctionContext = import "LrFunctionContext"
local LrTasks = import "LrTasks"
local LrView = import "LrView"

local Api = require "Api"
local Settings = require "Settings"

local function ask(context, title, label, key, hint)
  local f = LrView.osFactory()
  local props = LrBinding.makePropertyTable(context)
  props[key] = ""
  local result = LrDialogs.presentModalDialog({
    title = title,
    contents = f:column({
      bind_to_object = props,
      spacing = f:control_spacing(),
      f:static_text({ title = label }),
      f:edit_field({ value = LrView.bind(key), width_in_chars = 32, immediate = true }),
      hint and f:static_text({ title = hint, text_color = LrView.kDisabledColor }) or nil,
    }),
    actionVerb = "Continue",
  })
  if result ~= "ok" then return nil end
  return (props[key] or ""):gsub("^%s+", ""):gsub("%s+$", "")
end

LrTasks.startAsyncTask(function()
  LrFunctionContext.callWithContext("Creative Companion sign in", function(context)
    if not Api.isHosted() then
      LrDialogs.message("No sign-in needed", "The companion at " .. Settings.site() .. " runs on this computer and needs no account.", "info")
      return
    end
    local email = ask(context, "Sign in to Creative Companion", "Your email address (the one you were invited with):", "email")
    if not email or email == "" then return end
    local sent, problem = Api.postOpen("/api/auth/sign-in", { email = email })
    if not sent then
      LrDialogs.message("Could not send the email", problem, "critical")
      return
    end
    local code = ask(context, "Enter the code", "We emailed a sign-in code to " .. email .. ". Enter it here:", "code",
      "It is in the same email as the sign-in link.")
    if not code or code == "" then return end
    local reply, failure = Api.postOpen("/api/plugin/verify", { email = email, code = code })
    if not reply or not reply.login then
      LrDialogs.message("Could not sign in", failure or "Try again.", "critical")
      return
    end
    Settings.saveLogin(reply.login)
    LrDialogs.message("Signed in", "Creative Companion is connected as " .. (reply.login.email or email) .. ".", "info")
  end)
end)
