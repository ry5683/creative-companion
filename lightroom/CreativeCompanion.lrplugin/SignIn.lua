--[[ File > Plug-in Extras > Sign in.

Two ways in, from the same box:
  - a connect code from the app (Settings > Export from > Connect), for
    someone already signed in there: no email at all;
  - an email address, which gets the same emailed code as the website.
]]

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
    local answer = ask(context, "Sign in to Creative Companion",
      "Enter the code from Creative Companion, or your email address:", "answer",
      "Get a code in the app: Settings > Export from > Connect. No code? Enter your email and we'll send one.")
    if not answer or answer == "" then return end

    if not answer:find("@", 1, true) then
      local reply, failure = Api.postOpen("/api/plugin/redeem", { code = answer, app = "lightroom" })
      if not reply or not reply.login then
        LrDialogs.message("Could not connect", failure or "Try again.", "critical")
        return
      end
      Settings.saveLogin(reply.login)
      LrDialogs.message("Connected", "Creative Companion is connected as " .. (reply.login.email or "you") .. ".", "info")
      return
    end

    local email = answer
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
