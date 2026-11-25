--[[ Talks to the companion: JSON requests with the photographer's login. ]]

local LrHttp = import "LrHttp"
local LrDate = import "LrDate"

local Json = require "Json"
local Settings = require "Settings"

local Api = {}

local function status(headers)
  return headers and tonumber(headers.status) or 0
end

local function decode(body, headers)
  local value = Json.decode(body or "")
  local code = status(headers)
  if code >= 200 and code < 300 then return value end
  local message = value and value.error and value.error.message
  return nil, message or ("The companion could not be reached (" .. tostring(code) .. ")."), code
end

local function jsonHeaders(token)
  local headers = { { field = "Content-Type", value = "application/json" } }
  if token then headers[#headers + 1] = { field = "Authorization", value = "Bearer " .. token } end
  return headers
end

--- A POST without a login, for signing in.
function Api.postOpen(path, body)
  local reply, headers = LrHttp.post(Settings.site() .. path, Json.encode(body), jsonHeaders(nil), "POST", 30)
  return decode(reply, headers)
end

local hostedFor = {}

--- True when the companion is the hosted version, which needs a login. Asked once per address.
function Api.isHosted()
  local site = Settings.site()
  if hostedFor[site] == nil then
    local reply, headers = LrHttp.get(site .. "/api/auth/me", nil, 15)
    local me = decode(reply, headers)
    if not me then return true end
    hostedFor[site] = me.hosted ~= false
  end
  return hostedFor[site]
end

--- A current access token, renewing the login when it is about to expire. Nil when signed out.
function Api.token()
  local login = Settings.loadLogin()
  if not login or not login.accessToken then return nil end
  local now = LrDate.timeToPosixDate(LrDate.currentTime())
  if (login.expiresAt or 0) - now > 120 then return login.accessToken end
  local renewed = Api.postOpen("/api/plugin/refresh", { refreshToken = login.refreshToken })
  if not renewed or not renewed.login then
    Settings.forgetLogin()
    return nil
  end
  Settings.saveLogin(renewed.login)
  return renewed.login.accessToken
end

local function signedIn()
  if not Api.isHosted() then return "" end
  local token = Api.token()
  if not token then return nil, "Sign in first: File > Plug-in Extras > Creative Companion > Sign in." end
  return token
end

function Api.get(path)
  local token, problem = signedIn()
  if not token then return nil, problem end
  local headers = token ~= "" and { { field = "Authorization", value = "Bearer " .. token } } or nil
  local reply, replyHeaders = LrHttp.get(Settings.site() .. path, headers, 30)
  return decode(reply, replyHeaders)
end

function Api.post(path, body)
  local token, problem = signedIn()
  if not token then return nil, problem end
  local reply, headers = LrHttp.post(Settings.site() .. path, Json.encode(body), jsonHeaders(token ~= "" and token or nil), "POST", 60)
  return decode(reply, headers)
end

--- Uploads a photo and its thumbnail, tagged with Lightroom's id so it is added once.
function Api.uploadPhoto(projectId, lrId, fileName, photoPath, thumbPath)
  local token, problem = signedIn()
  if not token then return nil, problem end
  local parts = {
    { name = "photo", fileName = fileName, filePath = photoPath, contentType = "image/jpeg" },
    { name = "lrId", value = lrId },
  }
  if thumbPath then
    parts[#parts + 1] = { name = "thumb", fileName = "thumb.jpg", filePath = thumbPath, contentType = "image/jpeg" }
  end
  local headers = token ~= "" and { { field = "Authorization", value = "Bearer " .. token } } or nil
  local reply, replyHeaders = LrHttp.postMultipart(Settings.site() .. "/api/projects/" .. projectId .. "/photos", parts, headers, 120)
  return decode(reply, replyHeaders)
end

return Api
