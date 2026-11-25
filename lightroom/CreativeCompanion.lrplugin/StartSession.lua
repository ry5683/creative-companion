--[[ Starts a session on a wedding: an existing one, or a new one named after the folder or collection. ]]

local LrApplication = import "LrApplication"
local LrBinding = import "LrBinding"
local LrDialogs = import "LrDialogs"
local LrFunctionContext = import "LrFunctionContext"
local LrTasks = import "LrTasks"
local LrView = import "LrView"

local Api = require "Api"
local Session = require "Session"

local function sourceName()
  local ok, name = pcall(function()
    local source = LrApplication.activeCatalog():getActiveSources()[1]
    return source and source.getName and source:getName() or ""
  end)
  return ok and name or ""
end

LrTasks.startAsyncTask(function()
  if Session.isRunning() then
    LrDialogs.message("A session is already running", "Choose Stop session first.", "info")
    return
  end
  local list, problem = Api.get("/api/projects")
  if not list then
    LrDialogs.message("Could not reach Creative Companion", problem, "critical")
    return
  end

  local chosen, newName
  LrFunctionContext.callWithContext("Creative Companion start", function(context)
    local f = LrView.osFactory()
    local props = LrBinding.makePropertyTable(context)
    local items = { { title = "A new wedding", value = "new" } }
    for _, project in ipairs(list.projects or {}) do items[#items + 1] = { title = project.name, value = project.id } end
    props.choice = "new"
    props.name = sourceName()
    local result = LrDialogs.presentModalDialog({
      title = "Start a Creative Companion session",
      contents = f:column({
        bind_to_object = props,
        spacing = f:control_spacing(),
        f:static_text({ title = "Which wedding are you editing?" }),
        f:popup_menu({ value = LrView.bind("choice"), items = items }),
        f:row({
          f:static_text({ title = "New wedding name:" }),
          f:edit_field({
            value = LrView.bind("name"),
            width_in_chars = 28,
            enabled = LrView.bind({ key = "choice", transform = function(v) return v == "new" end }),
          }),
        }),
        f:static_text({
          title = "While the session runs, the companion receives your ratings, picks, labels, keywords, captions and a short "
            .. "summary of edits, plus small copies of picks and 4-star photos (no RAW files, no location data).",
          width_in_chars = 50,
          height_in_lines = 3,
        }),
      }),
      actionVerb = "Start session",
    })
    if result ~= "ok" then return end
    chosen, newName = props.choice, props.name
  end)
  if not chosen then return end

  local projectId = chosen
  if chosen == "new" then
    local name = (newName or ""):gsub("^%s+", ""):gsub("%s+$", "")
    if name == "" then name = "Wedding from Lightroom" end
    local created, failure = Api.post("/api/projects", { name = name })
    if not created then
      LrDialogs.message("Could not create the wedding", failure, "critical")
      return
    end
    projectId = created.project.id
  end
  local started, failure = Api.post("/api/projects/" .. projectId .. "/lightroom", { action = "start" })
  if not started then
    LrDialogs.message("Could not start the session", failure, "critical")
    return
  end
  LrDialogs.showBezel("Creative Companion: session started")
  Session.run(projectId, started.session.id)
end)
