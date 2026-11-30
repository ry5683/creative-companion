--[[
The running session. Once a second it notes which photo is selected (time
spent per photo); every ten seconds it sends what changed and uploads
copies of new picks and 4-star photos. It stops when "Stop session" is
chosen, or when Lightroom quits.
]]

local LrApplication = import "LrApplication"
local LrDialogs = import "LrDialogs"
local LrTasks = import "LrTasks"

local Api = require "Api"
local Collect = require "Collect"
local Json = require "Json"
local Settings = require "Settings"

local Session = {}

local SEND_EVERY = 10
--- The companion keeps up to this many photos per shoot.
local MAX_UPLOADS = 12

--- True while a session loop is alive (it beats every second).
function Session.isRunning()
  local prefs = Settings.prefs()
  return prefs.running == true and (os.time() - (prefs.heartbeat or 0)) < 30
end

function Session.run(projectId, sessionId)
  local prefs = Settings.prefs()
  prefs.running = true
  prefs.projectId = projectId
  prefs.sessionId = sessionId
  local catalog = LrApplication.activeCatalog()
  local seconds, changed, sent, seenIds = {}, {}, {}, {}
  local seen, uploads, full, tick = 0, 0, false, 0
  --- The photo selected right now, so "That's Priya" in the companion names it.
  local currentId = ""

  local function send()
    local photos = {}
    for _, photo in pairs(changed) do
      photos[#photos + 1] = Collect.describe(photo, seconds[Collect.id(photo)])
    end
    if #photos == 0 then photos = Json.emptyArray() end
    local ok, problem = Api.post("/api/projects/" .. projectId .. "/lightroom",
      { action = "update", sessionId = sessionId, seen = seen, photos = photos, current = currentId })
    if not ok then return problem end
    -- Copies of new picks and 4-star photos, until the shoot is full.
    for id, photo in pairs(changed) do
      if not full and not sent[id] and uploads < MAX_UPLOADS and Collect.worthSending(photo) then
        local uploaded, failure = require("Upload").send(projectId, photo)
        if uploaded then
          sent[id] = true
          uploads = uploads + 1
        elseif failure and failure:find("up to") then
          full = true
        end
      end
    end
    changed = {}
  end

  while prefs.running and prefs.sessionId == sessionId do
    prefs.heartbeat = os.time()
    local target = catalog:getTargetPhoto()
    currentId = target and Collect.id(target) or ""
    if target then
      local id = Collect.id(target)
      seconds[id] = (seconds[id] or 0) + 1
      if not seenIds[id] then
        seenIds[id] = true
        seen = seen + 1
      end
      changed[id] = target
    end
    -- Ratings and flags set on a few selected photos at once.
    local selected = catalog:getTargetPhotos()
    if #selected <= 20 then
      for _, photo in ipairs(selected) do changed[Collect.id(photo)] = photo end
    end
    tick = tick + 1
    if tick % SEND_EVERY == 0 then
      local problem = send()
      if problem and problem:find("ended") then break end
    end
    LrTasks.sleep(1)
  end

  send()
  Api.post("/api/projects/" .. projectId .. "/lightroom", { action = "stop", sessionId = sessionId })
  if prefs.sessionId == sessionId then
    prefs.running = false
    prefs.sessionId = nil
  end
  LrDialogs.showBezel("Creative Companion: session stopped")
end

return Session
